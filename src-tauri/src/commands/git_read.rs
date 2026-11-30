//! Read-only Git commands: status, repository details, history and diffs.

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::git::{self, canonical, display_path, family_for_common, now_ms};
use crate::git_view;
use crate::models::{
    ChangesSummary, CommitDetail, DiffResult, GitCommit, GitRefs, GitStatus, NodeKind, RepoDetail,
    RepoFamily, StashEntry, WorktreePreflight,
};
use crate::scope::{self, Access};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Instant;
use tauri::{AppHandle, Manager, State};

use super::join_error;

#[tauri::command]
pub async fn get_git_status(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> AppResult<GitStatus> {
    let requested_at = Instant::now();
    let repo = scope::resolve(&state, &path, Access::Read)?;
    let git_bin = state.git_bin();
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<AppState>()
            .status_cache
            .summary(&git_bin, &repo, Some(requested_at))
    })
    .await
    .map_err(join_error)
}

#[tauri::command]
pub async fn get_git_statuses(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> AppResult<Vec<GitStatus>> {
    let mut ordered = Vec::new();
    let mut seen = HashSet::new();
    let mut repos = Vec::new();
    let mut results = HashMap::new();

    for raw in paths {
        match scope::resolve(&state, &raw, Access::Read) {
            Ok(repo) => {
                let key = display_path(&repo);
                if seen.insert(key.clone()) {
                    ordered.push(key);
                    repos.push(repo);
                }
            }
            Err(err) => {
                let key = display_path(&canonical(Path::new(&raw)));
                if seen.insert(key.clone()) {
                    ordered.push(key.clone());
                }
                results.insert(key.clone(), GitStatus::failed(&key, err.message));
            }
        }
    }

    repos.retain(|repo| !results.contains_key(&display_path(repo)));
    if !repos.is_empty() {
        let git_bin = state.git_bin();
        let fetched = tauri::async_runtime::spawn_blocking(move || {
            let app_state = app.state::<AppState>();
            git::statuses(repos, |repo| {
                app_state.status_cache.summary(&git_bin, repo, None)
            })
        })
        .await
        .map_err(join_error)?;
        for status in fetched {
            results.insert(status.path.clone(), status);
        }
    }

    Ok(ordered
        .into_iter()
        .filter_map(|path| results.remove(&path))
        .collect())
}

#[tauri::command]
pub async fn get_repo_detail(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    refresh_status: Option<bool>,
) -> AppResult<RepoDetail> {
    let requested_at = refresh_status.unwrap_or(false).then(Instant::now);
    let canonical_path = scope::resolve(&state, &path, Access::Read)?;
    let detection = git::detect_git(&canonical_path);
    let Some(detection) = detection else {
        return Err(AppError::not_a_repository(&path));
    };
    if matches!(detection.kind, NodeKind::Directory) {
        return Err(AppError::not_a_repository(&path));
    }

    let git_bin = state.git_bin();
    let repo = canonical_path.clone();
    let kind = detection.kind;
    let (status, recent_commits) = tauri::async_runtime::spawn_blocking(move || {
        let status = if matches!(kind, NodeKind::Broken | NodeKind::Bare) {
            None
        } else {
            Some(
                app.state::<AppState>()
                    .status_cache
                    .summary(&git_bin, &repo, requested_at),
            )
        };
        let commits = if kind == NodeKind::Broken {
            vec![]
        } else {
            git::recent_commits(&git_bin, &repo, 6)
        };
        (status, commits)
    })
    .await
    .map_err(join_error)?;

    let owner = state.owner_root(&canonical_path);
    let cache = owner
        .as_ref()
        .and_then(|root| state.scans.read().unwrap().get(&root.id).cloned());
    let entry = crate::scan::entry_for(&canonical_path, cache.as_deref(), None);

    let family = if matches!(detection.kind, NodeKind::Submodule | NodeKind::Broken) {
        None
    } else {
        detection.common_dir.as_deref().map(|common| {
            let common_str = display_path(&canonical(common));
            cache
                .as_ref()
                .and_then(|cache| {
                    cache
                        .families
                        .iter()
                        .find(|family| family.common_dir == common_str)
                        .cloned()
                })
                .unwrap_or_else(|| {
                    family_for_common(
                        common,
                        &[git::ScannedEntry {
                            path: canonical_path.clone(),
                            detection: detection.clone(),
                        }],
                        now_ms(),
                    )
                })
        })
    };

    let error = if detection.kind == NodeKind::Broken {
        detection.broken_reason.clone()
    } else {
        None
    };

    Ok(RepoDetail {
        path: entry.path.clone(),
        name: entry.name.clone(),
        kind: detection.kind,
        git: entry.git.clone(),
        status,
        family,
        recent_commits,
        error,
    })
}

#[tauri::command]
pub fn get_repo_family(state: State<'_, AppState>, common_dir: String) -> AppResult<RepoFamily> {
    // Only a family the app already knows may be inspected. The old rule also
    // accepted anything that "looked like" a Git directory, which reached
    // into repositories outside the registered roots.
    let common = scope::resolve_family_common_dir(&state, &common_dir)?;
    Ok(family_for_common(&common, &[], now_ms()))
}

#[tauri::command]
pub async fn get_git_changes(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    refresh_status: Option<bool>,
) -> AppResult<ChangesSummary> {
    let requested_at = refresh_status.unwrap_or(false).then(Instant::now);
    let repo = scope::resolve(&state, &path, Access::Read)?;
    let git_bin = state.git_bin();
    tauri::async_runtime::spawn_blocking(move || {
        let status = app
            .state::<AppState>()
            .status_cache
            .read(&git_bin, &repo, requested_at)?;
        Ok(git_view::changes_from_porcelain(
            &display_path(&repo),
            &status,
        ))
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
pub async fn get_git_log(
    state: State<'_, AppState>,
    path: String,
    limit: u32,
    skip: u32,
    all: bool,
) -> AppResult<Vec<GitCommit>> {
    let repo = scope::resolve(&state, &path, Access::Read)?;
    let git_bin = state.git_bin();
    tauri::async_runtime::spawn_blocking(move || git_view::log(&git_bin, &repo, limit, skip, all))
        .await
        .map_err(join_error)?
}

#[tauri::command]
pub async fn get_git_commit(
    state: State<'_, AppState>,
    path: String,
    hash: String,
) -> AppResult<CommitDetail> {
    let repo = scope::resolve(&state, &path, Access::Read)?;
    let git_bin = state.git_bin();
    tauri::async_runtime::spawn_blocking(move || git_view::commit_detail(&git_bin, &repo, &hash))
        .await
        .map_err(join_error)?
}

#[tauri::command]
pub async fn get_git_diff(
    state: State<'_, AppState>,
    path: String,
    scope: String,
    target: Option<String>,
    file: Option<String>,
) -> AppResult<DiffResult> {
    let repo = crate::scope::resolve(&state, &path, Access::Read)?;
    let git_bin = state.git_bin();
    tauri::async_runtime::spawn_blocking(move || {
        git_view::diff(&git_bin, &repo, &scope, target.as_deref(), file.as_deref())
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
pub async fn get_git_refs(state: State<'_, AppState>, path: String) -> AppResult<GitRefs> {
    let repo = scope::resolve(&state, &path, Access::Read)?;
    let git_bin = state.git_bin();
    tauri::async_runtime::spawn_blocking(move || git_view::refs(&git_bin, &repo))
        .await
        .map_err(join_error)?
}

#[tauri::command]
pub async fn get_git_file_history(
    state: State<'_, AppState>,
    path: String,
    file: String,
    limit: u32,
) -> AppResult<Vec<GitCommit>> {
    let repo = scope::resolve(&state, &path, Access::Read)?;
    let git_bin = state.git_bin();
    tauri::async_runtime::spawn_blocking(move || {
        git_view::file_history(&git_bin, &repo, &file, limit)
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
pub async fn get_git_stashes(
    state: State<'_, AppState>,
    path: String,
) -> AppResult<Vec<StashEntry>> {
    let repo = scope::resolve(&state, &path, Access::Read)?;
    let git_bin = state.git_bin();
    tauri::async_runtime::spawn_blocking(move || git_view::stashes(&git_bin, &repo))
        .await
        .map_err(join_error)?
}

#[tauri::command]
pub async fn preflight_worktree_remove(
    state: State<'_, AppState>,
    path: String,
) -> AppResult<WorktreePreflight> {
    let worktree = scope::resolve(&state, &path, Access::Read)?;
    let git_bin = state.git_bin();
    tauri::async_runtime::spawn_blocking(move || git_view::preflight_worktree(&git_bin, &worktree))
        .await
        .map_err(join_error)?
}
