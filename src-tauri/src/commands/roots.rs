//! Commands that manage the registered roots and the file watcher.

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::git::{display_path, now_ms};
use crate::models::{Root, ScanIssue, ScanSummary};
use crate::scan::scan_root as run_scan;
use crate::watch;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, State};

use super::join_error;

#[tauri::command]
pub fn list_roots(state: State<'_, AppState>) -> Vec<Root> {
    state.roots.read().unwrap().clone()
}

#[tauri::command]
pub fn add_root(state: State<'_, AppState>, path: String) -> AppResult<Root> {
    let canonical_path = crate::scope::canonical_existing(Path::new(&path))?;
    if !canonical_path.is_dir() {
        return Err(AppError::path_not_found(&path));
    }
    let path_string = display_path(&canonical_path);
    if state
        .roots
        .read()
        .unwrap()
        .iter()
        .any(|root| root.path == path_string)
    {
        return Err(AppError::invalid_argument(
            "This directory is already registered as a root",
        ));
    }
    let name = canonical_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path_string.clone());
    let sort_order = state
        .roots
        .read()
        .unwrap()
        .iter()
        .map(|root| root.sort_order)
        .max()
        .unwrap_or(-1)
        + 1;
    let root = Root {
        id: uuid::Uuid::new_v4().to_string(),
        path: path_string,
        name,
        created_at: now_ms(),
        last_opened_at: None,
        sort_order,
    };
    {
        let db = state.db.lock().unwrap();
        crate::store::insert_root(&db, &root)?;
    }
    state.roots.write().unwrap().push(root.clone());
    Ok(root)
}

#[tauri::command]
pub fn remove_root(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    {
        let db = state.db.lock().unwrap();
        crate::store::delete_root(&db, &id)?;
    }
    state.roots.write().unwrap().retain(|root| root.id != id);
    state.scans.write().unwrap().remove(&id);
    {
        let mut watcher = state.watcher.lock().unwrap();
        if watcher
            .as_ref()
            .map(|handle| handle.root_id == id)
            .unwrap_or(false)
        {
            *watcher = None;
        }
    }
    let _ = app;
    Ok(())
}

#[tauri::command]
pub fn rename_root(state: State<'_, AppState>, id: String, name: String) -> AppResult<Root> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::invalid_argument("Root name cannot be empty"));
    }
    {
        let db = state.db.lock().unwrap();
        crate::store::rename_root(&db, &id, name)?;
    }
    let mut roots = state.roots.write().unwrap();
    let root = roots
        .iter_mut()
        .find(|root| root.id == id)
        .ok_or_else(|| AppError::invalid_argument("Unknown root"))?;
    root.name = name.to_string();
    Ok(root.clone())
}

#[tauri::command]
pub fn touch_root(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let now = now_ms();
    {
        let db = state.db.lock().unwrap();
        crate::store::touch_root(&db, &id, now)?;
    }
    if let Some(root) = state
        .roots
        .write()
        .unwrap()
        .iter_mut()
        .find(|root| root.id == id)
    {
        root.last_opened_at = Some(now);
    }
    Ok(())
}

#[tauri::command]
pub async fn scan_root(
    app: AppHandle,
    state: State<'_, AppState>,
    root_id: String,
) -> AppResult<ScanSummary> {
    // Tauri exposes this command as `scan_root`.
    let root = state
        .root_by_id(&root_id)
        .ok_or_else(|| AppError::invalid_argument("Unknown root"))?;
    let prefs = state.prefs.read().unwrap().clone();
    // Configure watching when the root is requested. A slow scan of the
    // previous root must not take over the current root's watcher on completion.
    let watch_result = {
        let mut watcher = state.watcher.lock().unwrap();
        if !prefs.watch_enabled {
            *watcher = None;
            Ok(false)
        } else if watcher
            .as_ref()
            .is_some_and(|w| w.matches(&root.id, &prefs))
        {
            Ok(true)
        } else {
            *watcher = None;
            watch::start(&app, &root.id, Path::new(&root.path), &prefs).map(|handle| {
                *watcher = Some(handle);
                true
            })
        }
    };
    let path = PathBuf::from(&root.path);
    let scan_root_id = root.id.clone();
    let scan_root_name = root.name.clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        run_scan(&path, &scan_root_id, &scan_root_name, &prefs, false)
    })
    .await
    .map_err(join_error)?;

    let mut summary = outcome.summary;
    match watch_result {
        Ok(active) => summary.watch_active = active,
        Err(err) => summary.issues.push(ScanIssue {
            path: root.path.clone(),
            code: "watch_error".into(),
            message: err.message,
        }),
    }
    // Cached worktrees grant read access. A root removed during the scan
    // must not get its cache back after remove_root has revoked that access.
    {
        let roots = state.roots.read().unwrap();
        if !roots.iter().any(|entry| entry.id == root.id) {
            return Err(AppError::invalid_argument(
                "Root was removed during the scan",
            ));
        }
        state
            .scans
            .write()
            .unwrap()
            .insert(root.id.clone(), Arc::new(outcome.cache));
    }

    let now = now_ms();
    {
        let db = state.db.lock().unwrap();
        let _ = crate::store::touch_root(&db, &root.id, now);
    }
    if let Some(stored) = state
        .roots
        .write()
        .unwrap()
        .iter_mut()
        .find(|stored| stored.id == root.id)
    {
        stored.last_opened_at = Some(now);
    }

    #[cfg(debug_assertions)]
    eprintln!(
        "[dirdeck] scan root={} dirs={} repos={} worktrees={} families={} issues={} watch={}",
        root.name,
        summary.scanned,
        summary.repos,
        summary.worktrees,
        summary.families.len(),
        summary.issues.len(),
        summary.watch_active
    );

    Ok(summary)
}

#[tauri::command]
pub fn watch_root(app: AppHandle, state: State<'_, AppState>, root_id: String) -> AppResult<bool> {
    let root = state
        .root_by_id(&root_id)
        .ok_or_else(|| AppError::invalid_argument("Unknown root"))?;
    let prefs = state.prefs.read().unwrap().clone();
    let handle = watch::start(&app, &root.id, Path::new(&root.path), &prefs)?;
    *state.watcher.lock().unwrap() = Some(handle);
    Ok(true)
}

#[tauri::command]
pub fn unwatch_root(state: State<'_, AppState>, root_id: String) -> AppResult<()> {
    let mut watcher = state.watcher.lock().unwrap();
    if watcher
        .as_ref()
        .map(|handle| handle.root_id == root_id)
        .unwrap_or(false)
    {
        *watcher = None;
    }
    Ok(())
}
