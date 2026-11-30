use serde::Serialize;
use std::fmt;

/// A structured, serializable error. The `code` is stable and follows the
/// error code table in the specification; the frontend maps it to copy.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl AppError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            detail: None,
        }
    }

    pub fn path_out_of_scope(path: &str) -> Self {
        Self::new(
            "path_out_of_scope",
            format!("Path is outside every registered root: {path}"),
        )
    }

    pub fn path_not_found(path: &str) -> Self {
        Self::new("path_not_found", format!("Path does not exist: {path}"))
    }

    pub fn not_a_repository(path: &str) -> Self {
        Self::new("not_a_repository", format!("Not a Git repository: {path}"))
    }

    pub fn invalid_argument(message: impl Into<String>) -> Self {
        Self::new("invalid_argument", message)
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}] {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        Self::new("io_error", err.to_string())
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(err: rusqlite::Error) -> Self {
        Self::new("db_error", err.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(err: serde_json::Error) -> Self {
        Self::new("invalid_argument", err.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
