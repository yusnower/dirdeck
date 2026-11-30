//! Commands that run Git operations and list the operation history.

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::git::{display_path, now_ms};
use crate::git_exec;
use crate::git_ops;
use crate::models::{GitOperation, OperationRecord, OperationResult};
use crate::scope::{self, Access, Scope};
use std::path::{Path, PathBuf};
use tauri::State;

use super::join_error;

#[tauri::command]
pub async fn run_git_operation(
    state: State<'_, AppState>,
    operation: GitOperation,
) -> AppResult<OperationResult> {
    let prepared = prepare_operation(&state, operation)?;
    let git_bin = state.git_bin();
    let result =
        tauri::async_runtime::spawn_blocking(move || git_ops::execute(&git_bin, &prepared))
            .await
            .map_err(join_error)??;

    state.status_cache.clear();

    let detail = {
        let mut detail = result.message.clone();
        if !result.stderr.trim().is_empty() {
            detail.push('\n');
            detail.push_str(&result.stderr);
        }
        git_exec::truncate(&detail, 4000)
    };
    let record = OperationRecord {
        id: uuid::Uuid::new_v4().to_string(),
        kind: result.kind.clone(),
        target_path: result.target.clone(),
        status: if result.ok {
            "ok".into()
        } else {
            "failed".into()
        },
        detail: Some(detail),
        created_at: now_ms(),
    };
    {
        let db = state.db.lock().unwrap();
        let _ = crate::store::record_operation(&db, &record);
    }

    Ok(result)
}

#[tauri::command]
pub fn list_operations(state: State<'_, AppState>, limit: u32) -> AppResult<Vec<OperationRecord>> {
    let db = state.db.lock().unwrap();
    crate::store::list_operations(&db, limit.clamp(1, 200))
}

/// Resolve a repository path that a Git operation runs against.
///
/// The repository has to be known — inside a registered root or a worktree a
/// scan found — which is what the shared scope check enforces.
fn repo_string(state: &AppState, input: &str) -> AppResult<String> {
    Ok(display_path(&scope::resolve(state, input, Access::Read)?))
}

fn sanitize_repo_paths(paths: Vec<String>) -> AppResult<Vec<String>> {
    for path in &paths {
        if path.trim().is_empty() {
            return Err(AppError::invalid_argument("Empty repository path"));
        }
        let candidate = Path::new(path);
        if candidate.is_absolute()
            || candidate.components().any(|part| {
                matches!(
                    part,
                    std::path::Component::ParentDir
                        | std::path::Component::RootDir
                        | std::path::Component::Prefix(_)
                )
            })
        {
            return Err(AppError::invalid_argument(
                "Repository-relative paths cannot be absolute or contain '..'",
            ));
        }
    }
    Ok(paths)
}

/// Validate the destination of a new worktree.
///
/// A new worktree is always created inside a registered root: the user
/// pointed the app at that directory, so it is the only place where new
/// checkouts may appear.
fn validate_new_worktree_path(state: &AppState, input: &str) -> AppResult<String> {
    let raw = PathBuf::from(input.trim());
    if !raw.is_absolute() {
        return Err(AppError::invalid_argument(
            "The new worktree path must be absolute",
        ));
    }
    let parent = raw
        .parent()
        .ok_or_else(|| AppError::invalid_argument("Invalid worktree path"))?;
    let parent = scope::canonical_existing(parent)?;
    if !parent.is_dir() {
        return Err(AppError::path_not_found(&display_path(&parent)));
    }
    let name = raw
        .file_name()
        .ok_or_else(|| AppError::invalid_argument("Invalid worktree path"))?;
    let destination = parent.join(name);
    if scope::has_git_component(&destination) {
        return Err(AppError::invalid_argument(
            "A worktree cannot be created inside a .git directory",
        ));
    }
    if destination.exists() {
        if std::fs::symlink_metadata(&destination)
            .map(|meta| meta.file_type().is_symlink())
            .unwrap_or(false)
        {
            return Err(AppError::invalid_argument(
                "The worktree destination cannot be a symlink",
            ));
        }
        let empty_dir = destination.is_dir()
            && std::fs::read_dir(&destination)
                .map(|mut entries| entries.next().is_none())
                .unwrap_or(false);
        if !empty_dir {
            return Err(AppError::invalid_argument(
                "The destination already exists and is not empty",
            ));
        }
    }
    match Scope::classify(state, &destination) {
        Scope::InRoot { .. } => {}
        _ => return Err(AppError::path_out_of_scope(&display_path(&destination))),
    }
    Ok(display_path(&destination))
}

fn prepare_operation(state: &AppState, operation: GitOperation) -> AppResult<GitOperation> {
    let prepared = match operation {
        GitOperation::Stage { repo, paths } => GitOperation::Stage {
            repo: repo_string(state, &repo)?,
            paths: sanitize_repo_paths(paths)?,
        },
        GitOperation::Unstage { repo, paths } => GitOperation::Unstage {
            repo: repo_string(state, &repo)?,
            paths: sanitize_repo_paths(paths)?,
        },
        GitOperation::Discard {
            repo,
            paths,
            untracked,
        } => GitOperation::Discard {
            repo: repo_string(state, &repo)?,
            paths: sanitize_repo_paths(paths)?,
            untracked: sanitize_repo_paths(untracked)?,
        },
        GitOperation::Commit {
            repo,
            message,
            amend,
        } => GitOperation::Commit {
            repo: repo_string(state, &repo)?,
            message,
            amend,
        },
        GitOperation::Fetch { repo, all, remote } => GitOperation::Fetch {
            repo: repo_string(state, &repo)?,
            all,
            remote,
        },
        GitOperation::Pull { repo, ff_only } => GitOperation::Pull {
            repo: repo_string(state, &repo)?,
            ff_only,
        },
        GitOperation::Push {
            repo,
            remote,
            branch,
            set_upstream,
        } => GitOperation::Push {
            repo: repo_string(state, &repo)?,
            remote,
            branch,
            set_upstream,
        },
        GitOperation::CreateBranch {
            repo,
            name,
            start_point,
            checkout,
        } => GitOperation::CreateBranch {
            repo: repo_string(state, &repo)?,
            name,
            start_point,
            checkout,
        },
        GitOperation::SwitchBranch { repo, name } => GitOperation::SwitchBranch {
            repo: repo_string(state, &repo)?,
            name,
        },
        GitOperation::DeleteBranch { repo, name, force } => GitOperation::DeleteBranch {
            repo: repo_string(state, &repo)?,
            name,
            force,
        },
        GitOperation::CreateTag {
            repo,
            name,
            message,
            target,
        } => GitOperation::CreateTag {
            repo: repo_string(state, &repo)?,
            name,
            message,
            target,
        },
        GitOperation::DeleteTag { repo, name } => GitOperation::DeleteTag {
            repo: repo_string(state, &repo)?,
            name,
        },
        GitOperation::StashPush {
            repo,
            message,
            include_untracked,
        } => GitOperation::StashPush {
            repo: repo_string(state, &repo)?,
            message,
            include_untracked,
        },
        GitOperation::StashApply { repo, index, pop } => GitOperation::StashApply {
            repo: repo_string(state, &repo)?,
            index,
            pop,
        },
        GitOperation::StashDrop { repo, index } => GitOperation::StashDrop {
            repo: repo_string(state, &repo)?,
            index,
        },
        GitOperation::CreateWorktree {
            repo,
            path,
            branch,
            create_branch,
            base,
        } => GitOperation::CreateWorktree {
            repo: repo_string(state, &repo)?,
            path: validate_new_worktree_path(state, &path)?,
            branch,
            create_branch,
            base,
        },
        GitOperation::RemoveWorktree { path, force } => GitOperation::RemoveWorktree {
            // A worktree is changed, so only the worktree root itself is
            // accepted, not a path inside it.
            path: display_path(&scope::resolve(state, &path, Access::Write)?),
            force,
        },
        GitOperation::LockWorktree { path, reason } => GitOperation::LockWorktree {
            path: display_path(&scope::resolve(state, &path, Access::Write)?),
            reason,
        },
        GitOperation::UnlockWorktree { path } => GitOperation::UnlockWorktree {
            path: display_path(&scope::resolve(state, &path, Access::Write)?),
        },
        GitOperation::PruneWorktrees { repo } => {
            // The repository has to be a family the app knows. The common
            // directory is returned because `git worktree prune` runs in a
            // work tree, not in the Git directory.
            let common = scope::resolve_family_common_dir(state, &repo)?;
            GitOperation::PruneWorktrees {
                repo: display_path(&common),
            }
        }
        GitOperation::RepairWorktrees { path } => GitOperation::RepairWorktrees {
            path: display_path(&scope::resolve(state, &path, Access::Write)?),
        },
    };
    Ok(prepared)
}
