//! Commands for the integrated terminal.

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::terminal::{self, TerminalDiagnosticEvent};
use tauri::{AppHandle, Manager, State};

/// Spawn a shell in `cwd` (a file path means its parent directory).
///
/// The frontend chooses the session id so it can subscribe to the output
/// events before the shell has a chance to produce any.
#[tauri::command]
pub async fn terminal_open(
    app: AppHandle,
    id: String,
    cwd: String,
    cols: u16,
    rows: u16,
) -> AppResult<()> {
    // Starting a shell forks and execs. That belongs on a blocking thread:
    // the thread that draws the window must stay free.
    let worker = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<AppState>();
        terminal::open_session(&worker, &state, &id, &cwd, cols, rows)
    })
    .await
    .map_err(|error| AppError::new("terminal_error", format!("Terminal error: {error}")))?
}

/// Send what was typed to the shell.
///
/// Waiting for the pty to accept the input can block (the child may have
/// stopped reading), so the wait for the session's writer thread happens on
/// a blocking thread; the bounded input queue is what applies backpressure.
#[tauri::command]
pub async fn terminal_write(app: AppHandle, id: String, data: String) -> AppResult<()> {
    // Capture the input as it arrived, at the command's entry point, so a
    // lost keystroke can be told apart from one the shell dropped. The
    // enabled guard keeps the common case a single atomic load with no
    // allocations.
    if terminal::diagnostics_enabled() {
        terminal::record_diagnostic(
            &id,
            terminal::DIAGNOSTIC_WRITE_RECEIVED,
            Some(data.clone()),
            None,
        );
    }
    let worker = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<AppState>();
        terminal::write_session(&state, &id, &data)
    })
    .await
    .map_err(|error| AppError::new("terminal_error", format!("Terminal error: {error}")))?
}

/// Tell the shell how big the terminal is.
///
/// A resize is a single ioctl on the pty master, so it runs as a plain
/// command instead of queueing behind the blocking pool, where a stalled
/// write would delay every resize of a drag.
#[tauri::command]
pub fn terminal_resize(
    state: State<'_, AppState>,
    id: String,
    cols: u16,
    rows: u16,
) -> AppResult<()> {
    terminal::resize_session(&state, &id, cols, rows)
}

#[tauri::command]
pub fn terminal_close(state: State<'_, AppState>, id: String) -> AppResult<()> {
    terminal::close_session(&state, &id);
    Ok(())
}

/// Release output capacity after the frontend has consumed a batch.
#[tauri::command]
pub fn terminal_ack(state: State<'_, AppState>, id: String, bytes: usize) {
    terminal::acknowledge_output(&state, &id, bytes);
}

/// Switch the terminal input diagnostics capture.
///
/// Enabling wipes any previously captured events so the new capture starts
/// clean; disabling keeps them so a report can be assembled afterwards. The
/// log lives in memory only and a restart starts empty.
#[tauri::command]
pub fn terminal_diagnostics_set(enabled: bool) {
    terminal::set_diagnostics_enabled(enabled);
}

/// A copy of every captured diagnostic event, oldest first.
///
/// The frontend pulls the whole log in one call when the user exports a
/// report; events are never pushed over IPC one by one. The events can
/// contain raw input — passwords included — and must only leave the app
/// through an explicit user copy.
#[tauri::command]
pub fn terminal_diagnostics_snapshot() -> Vec<TerminalDiagnosticEvent> {
    terminal::diagnostics_snapshot()
}

/// Drop every captured diagnostic event.
#[tauri::command]
pub fn terminal_diagnostics_clear() {
    terminal::clear_diagnostics();
}
