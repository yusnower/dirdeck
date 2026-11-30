//! Image detection and preview data.
//!
//! The text preview reads a file as UTF-8, which is useless for a picture.
//! This module recognises the common image formats by extension and hands the
//! bytes to the webview as base64, so the frontend can show them with a
//! plain `<img>`.
//!
//! No image decoding happens here on purpose: the browser already knows how
//! to render these formats, and a decoding library would be a heavy
//! dependency for a preview that the OS can display anyway.

use crate::error::{AppError, AppResult};
use crate::git::display_path;
use crate::models::ImagePreview;
use base64::Engine;
use std::path::Path;

/// Largest image that is inlined into the preview.
///
/// Beyond this the file is reported as too large and the user is offered the
/// system application instead. Inlining a very large picture would move tens
/// of megabytes through the IPC bridge for no benefit.
pub const MAX_IMAGE_BYTES: u64 = 8 * 1024 * 1024;

/// The MIME type of a supported image, derived from its extension.
pub fn image_mime(path: &Path) -> Option<&'static str> {
    let extension = path.extension()?.to_string_lossy().to_lowercase();
    Some(match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        "heic" | "heif" => "image/heic",
        "tif" | "tiff" => "image/tiff",
        "svg" => "image/svg+xml",
        _ => return None,
    })
}

/// Read an image for inline display.
pub fn read_image(path: &Path) -> AppResult<ImagePreview> {
    let mime_type = image_mime(path)
        .ok_or_else(|| AppError::invalid_argument("That file is not a supported image"))?;
    if !path.is_file() {
        return Err(AppError::invalid_argument(
            "The selected path is not a file",
        ));
    }
    let metadata = std::fs::metadata(path).map_err(AppError::from)?;
    if metadata.len() > MAX_IMAGE_BYTES {
        return Ok(ImagePreview {
            path: display_path(path),
            mime_type: mime_type.to_string(),
            data: String::new(),
            size_bytes: metadata.len(),
            too_large: true,
        });
    }
    let bytes = std::fs::read(path).map_err(AppError::from)?;
    let data = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(ImagePreview {
        path: display_path(path),
        mime_type: mime_type.to_string(),
        data,
        size_bytes: metadata.len(),
        too_large: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn recognises_the_common_image_formats() {
        let cases = [
            ("a.png", "image/png"),
            ("a.PNG", "image/png"),
            ("a.jpg", "image/jpeg"),
            ("a.jpeg", "image/jpeg"),
            ("a.gif", "image/gif"),
            ("a.webp", "image/webp"),
            ("a.bmp", "image/bmp"),
            ("a.ico", "image/x-icon"),
            ("a.avif", "image/avif"),
            ("a.heic", "image/heic"),
            ("a.tiff", "image/tiff"),
            ("a.svg", "image/svg+xml"),
        ];
        for (name, mime) in cases {
            assert_eq!(image_mime(Path::new(name)), Some(mime), "{name}");
            assert!(image_mime(Path::new(name)).is_some());
        }
    }

    #[test]
    fn rejects_everything_else() {
        for name in ["a.ts", "a.txt", "noextension", "a.png.txt", ""] {
            assert_eq!(image_mime(Path::new(name)), None, "{name}");
            assert!(image_mime(Path::new(name)).is_none());
        }
    }

    #[test]
    fn encodes_an_image_for_inline_display() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("pixel.png");
        // A one pixel PNG.
        let bytes: &[u8] = &[
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48,
            0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00,
            0x00, 0x1F, 0x15, 0xC4, 0x89,
        ];
        fs::write(&file, bytes).unwrap();

        let preview = read_image(&file).unwrap();

        assert_eq!(preview.mime_type, "image/png");
        assert!(!preview.too_large);
        assert_eq!(preview.size_bytes, bytes.len() as u64);
        // Base64 of 33 bytes is 44 characters.
        assert_eq!(preview.data.len(), 44);
    }

    #[test]
    fn refuses_a_file_that_is_not_an_image() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("notes.txt");
        fs::write(&file, "hello").unwrap();

        let error = read_image(&file).unwrap_err();
        assert_eq!(error.code, "invalid_argument");
    }

    #[test]
    fn reports_an_oversized_image_instead_of_reading_it() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("huge.png");
        // Sparse file, so the test does not actually write 8 MB.
        let file_handle = fs::File::create(&file).unwrap();
        file_handle
            .set_len(MAX_IMAGE_BYTES + 1)
            .expect("sparse file");

        let preview = read_image(&file).unwrap();

        assert!(preview.too_large);
        assert!(preview.data.is_empty());
        assert_eq!(preview.size_bytes, MAX_IMAGE_BYTES + 1);
    }
}
