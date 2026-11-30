//! PDF detection and preview data.
//!
//! PDF rendering happens in the webview, but the file still has to be read
//! through the same path authorization and size policy as every other
//! preview. The bytes are handed over as base64 so the frontend can turn them
//! into a `Uint8Array` for PDF.js.
//!
//! The magic header is checked here as well. The extension decides which
//! viewer the frontend opens, but a file called `manual.pdf` that is really
//! something else should fail with a clear message instead of reaching the
//! PDF parser.

use crate::error::{AppError, AppResult};
use crate::git::display_path;
use crate::models::PdfPreview;
use base64::Engine;
use std::io::Read;
use std::path::Path;

/// Largest PDF that is inlined into the preview.
///
/// Base64 adds a third on top of the file size, and PDF.js keeps the decoded
/// document in memory, so this cap is deliberately lower than "whatever the
/// disk can hold". Bigger documents are offered to the system application.
pub const MAX_PDF_BYTES: u64 = 32 * 1024 * 1024;

/// The PDF header may appear within the first 1024 bytes (some producers
/// prepend a byte-order mark or a short comment).
const MAGIC_WINDOW: usize = 1024;
const PDF_MAGIC: &[u8] = b"%PDF-";

fn has_pdf_header(bytes: &[u8]) -> bool {
    bytes
        .windows(PDF_MAGIC.len())
        .any(|window| window == PDF_MAGIC)
}

pub fn read_pdf(path: &Path) -> AppResult<PdfPreview> {
    if !path.is_file() {
        return Err(AppError::invalid_argument(
            "The selected path is not a file",
        ));
    }
    let metadata = std::fs::metadata(path).map_err(AppError::from)?;

    // Read a small prefix first: the header check must happen before a
    // 30 MB file is pulled into memory.
    let mut file = std::fs::File::open(path).map_err(AppError::from)?;
    let mut prefix = Vec::with_capacity(MAGIC_WINDOW);
    file.by_ref()
        .take(MAGIC_WINDOW as u64)
        .read_to_end(&mut prefix)
        .map_err(AppError::from)?;
    if !has_pdf_header(&prefix) {
        return Err(AppError::invalid_argument("That file is not a PDF"));
    }

    if metadata.len() > MAX_PDF_BYTES {
        return Ok(PdfPreview {
            path: display_path(path),
            data: String::new(),
            size_bytes: metadata.len(),
            too_large: true,
        });
    }

    let bytes = std::fs::read(path).map_err(AppError::from)?;
    let data = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(PdfPreview {
        path: display_path(path),
        data,
        size_bytes: metadata.len(),
        too_large: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Write;

    const MINIMAL_PDF: &[u8] = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n";

    #[test]
    fn reads_a_pdf_as_base64() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("manual.pdf");
        fs::write(&file, MINIMAL_PDF).unwrap();

        let preview = read_pdf(&file).unwrap();

        assert_eq!(preview.path, display_path(&file));
        assert!(!preview.too_large);
        assert_eq!(preview.size_bytes, MINIMAL_PDF.len() as u64);
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(&preview.data)
            .unwrap();
        assert_eq!(decoded, MINIMAL_PDF);
    }

    #[test]
    fn accepts_a_header_after_a_short_prefix() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("manual.pdf");
        let mut bytes = b"\xEF\xBB\xBF".to_vec();
        bytes.extend_from_slice(MINIMAL_PDF);
        fs::write(&file, bytes).unwrap();

        assert!(read_pdf(&file).is_ok());
    }

    #[test]
    fn refuses_a_file_without_the_pdf_header() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("fake.pdf");
        fs::write(&file, "not a PDF at all").unwrap();

        let error = read_pdf(&file).unwrap_err();
        assert_eq!(error.code, "invalid_argument");
    }

    #[test]
    fn reports_an_oversized_pdf_without_reading_it() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("huge.pdf");
        let mut handle = fs::File::create(&file).unwrap();
        handle.write_all(MINIMAL_PDF).unwrap();
        // Sparse file, so the test does not actually write 32 MB.
        handle.set_len(MAX_PDF_BYTES + 1).expect("sparse file");
        drop(handle);

        let preview = read_pdf(&file).unwrap();

        assert!(preview.too_large);
        assert!(preview.data.is_empty());
        assert_eq!(preview.size_bytes, MAX_PDF_BYTES + 1);
    }
}
