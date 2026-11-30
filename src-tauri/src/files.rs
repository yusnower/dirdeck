use crate::error::{AppError, AppResult};
use crate::git::display_path;
use crate::models::FilePreview;
use std::io::Read;
use std::path::Path;

pub const MAX_PREVIEW_BYTES: u64 = 512 * 1024;

pub fn read_preview(path: &Path) -> AppResult<FilePreview> {
    if !path.is_file() {
        return Err(AppError::invalid_argument(
            "The selected path is not a file",
        ));
    }
    let metadata = std::fs::metadata(path).map_err(AppError::from)?;
    let truncated = metadata.len() > MAX_PREVIEW_BYTES;
    let mut file = std::fs::File::open(path).map_err(AppError::from)?;
    let mut bytes = Vec::new();
    file.by_ref()
        .take(MAX_PREVIEW_BYTES)
        .read_to_end(&mut bytes)
        .map_err(AppError::from)?;

    if bytes.contains(&0) {
        return Ok(FilePreview {
            path: display_path(path),
            content: String::new(),
            size_bytes: metadata.len(),
            truncated,
            binary: true,
        });
    }

    let content = match String::from_utf8(bytes) {
        Ok(text) => text,
        Err(error) if truncated => {
            // A byte limit can split a multi-byte character at the end.
            String::from_utf8_lossy(&error.into_bytes()).into_owned()
        }
        Err(_) => {
            return Ok(FilePreview {
                path: display_path(path),
                content: String::new(),
                size_bytes: metadata.len(),
                truncated,
                binary: true,
            })
        }
    };

    Ok(FilePreview {
        path: display_path(path),
        content,
        size_bytes: metadata.len(),
        truncated,
        binary: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn reads_text_preview() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("hello.ts");
        fs::write(&file, "const answer = 42;\n").unwrap();
        let preview = read_preview(&file).unwrap();
        assert_eq!(preview.content, "const answer = 42;\n");
        assert!(!preview.binary);
        assert!(!preview.truncated);
        assert_eq!(preview.size_bytes, 19);
    }

    #[test]
    fn detects_binary_files() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("image.bin");
        fs::write(&file, [0u8, 1, 2, 3]).unwrap();
        let preview = read_preview(&file).unwrap();
        assert!(preview.binary);
        assert!(preview.content.is_empty());
    }
}
