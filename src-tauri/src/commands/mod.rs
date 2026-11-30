//! The Tauri command layer.
//!
//! The commands are grouped by the surface they belong to. Every command
//! keeps the name, the arguments and the JSON shape it had before the split,
//! and `lib.rs` still registers them as `commands::<name>`, so the frontend
//! contract in `src/lib/ipc.ts` stays untouched.

mod git_read;
mod git_write;
mod prefs;
mod roots;
mod terminal;
mod themes;
mod tree;

pub use git_read::*;
pub use git_write::*;
pub use prefs::*;
pub use roots::*;
pub use terminal::*;
pub use themes::*;
pub use tree::*;

use crate::error::AppError;

/// Wrap the join error of a background task in the app error shape.
pub(crate) fn join_error(err: impl std::fmt::Display) -> AppError {
    AppError::new("io_error", format!("Background task failed: {err}"))
}
