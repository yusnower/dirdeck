//! Path authorization for the whole backend.
//!
//! Every command that touches the file system asks this module whether a
//! path may be used. The backend used to answer that question in five
//! different places, and the answers disagreed:
//!
//! * `AppState::ensure_in_scope` — strictly inside a registered root.
//! * `commands::resolve_known_path` — a root, or an *exact* family main /
//!   common dir / worktree path.
//! * `commands::resolve_delete_path` — a root, or an exact family main /
//!   worktree path.
//! * `commands::validate_new_worktree_path` — strictly inside a root.
//! * `commands::get_repo_family` — anything that "looks like" a Git
//!   directory, which reached far outside the registered roots.
//!
//! [`Scope`] replaces them with one rule set:
//!
//! * [`Scope::InRoot`] — the path is inside a registered root. Read and write.
//! * [`Scope::KnownWorktree`] — the path is inside a worktree of a
//!   repository family that a scan already discovered. Read, including every
//!   sub path; write only the worktree root itself.
//! * [`Scope::Denied`] — everything else.
//!
//! The sub path rule is what makes an *external* linked worktree usable: the
//! tree can show such a worktree, so the user has to be able to open the
//! files inside it. The old exact match rules only allowed the worktree
//! directory itself.

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::git::display_path;
use crate::models::RepoFamily;
use crate::platform::path_for_comparison;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

/// What a caller intends to do with a path.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Access {
    /// List, read or open the path.
    Read,
    /// Create, rename or delete the path.
    Write,
}

/// The authorization a path received.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Scope {
    /// The path is inside a registered root.
    InRoot {
        /// Identifier of the root that granted the access.
        root_id: String,
    },
    /// The path is inside a worktree of a scanned repository family.
    KnownWorktree {
        /// Common directory of the family; used as the family identity
        /// because a family has no separate id.
        family: String,
        /// The worktree root that granted the access.
        path: String,
        /// Whether the target *is* that worktree root.
        at_root: bool,
    },
    /// The path is not covered by a registered root or a known worktree.
    Denied,
}

impl Scope {
    /// Classify a canonical path.
    pub fn classify(app_state: &AppState, path: &Path) -> Scope {
        // Git internals are never a read or write target. The tree already
        // hides `.git` entries, but the IPC surface accepts any path, and a
        // preview of `.git/config` would leak remote URLs and credentials.
        if has_git_component(path) {
            return Scope::Denied;
        }

        // The most specific root wins, so a nested root is reported instead
        // of the root that contains it.
        if let Some(root) = app_state.owner_root(path) {
            return Scope::InRoot { root_id: root.id };
        }

        // Outside the roots only worktrees that a scan already discovered are
        // reachable. Sub paths count as well, otherwise an external worktree
        // would show up in the tree but could not be opened.
        let path = path_for_comparison(path);
        let scans = app_state.scans.read().unwrap();
        for cache in scans.values() {
            for family in &cache.families {
                for (candidate, writable) in worktree_roots(family) {
                    let candidate_path = path_for_comparison(Path::new(candidate));
                    if !path.starts_with(candidate_path.as_ref()) {
                        continue;
                    }
                    return Scope::KnownWorktree {
                        family: family.common_dir.clone(),
                        path: candidate.to_string(),
                        at_root: path == candidate_path && writable,
                    };
                }
            }
        }

        Scope::Denied
    }

    /// Whether the path may be listed, read or opened.
    pub fn allows_read(&self) -> bool {
        match self {
            Scope::InRoot { .. } => true,
            Scope::KnownWorktree { .. } => true,
            Scope::Denied => false,
        }
    }

    /// Whether the path may be created, renamed or deleted.
    ///
    /// Writes are stricter than reads. A worktree outside the registered
    /// roots was only *discovered* by a scan, so the user never pointed the
    /// app at it as a place to work in. Changing the worktree root itself
    /// stays possible — that is an explicit action on a node the tree shows
    /// — but everything below it stays read-only.
    pub fn allows_write(&self) -> bool {
        match self {
            Scope::InRoot { .. } => true,
            Scope::KnownWorktree { at_root, .. } => *at_root,
            Scope::Denied => false,
        }
    }

    /// Whether the path may be used for `access`.
    pub fn allows(&self, access: Access) -> bool {
        match access {
            Access::Read => self.allows_read(),
            Access::Write => self.allows_write(),
        }
    }
}

pub(crate) fn canonical_existing(path: &Path) -> AppResult<PathBuf> {
    std::fs::canonicalize(path).map_err(|error| match error.kind() {
        ErrorKind::NotFound | ErrorKind::NotADirectory => {
            AppError::path_not_found(&display_path(path))
        }
        ErrorKind::PermissionDenied => AppError::new(
            "permission_denied",
            format!("Cannot access {}: {error}", display_path(path)),
        ),
        _ => error.into(),
    })
}

/// Resolve `input` to an existing path the app may use for `access`.
pub fn resolve(app_state: &AppState, input: &str, access: Access) -> AppResult<PathBuf> {
    let input_path = Path::new(input);
    if has_git_component(input_path) {
        return Err(AppError::path_out_of_scope(input));
    }
    let path = canonical_existing(input_path)?;
    let scope = Scope::classify(app_state, &path);
    if !scope.allows(access) {
        return Err(AppError::path_out_of_scope(input));
    }
    Ok(path)
}

/// Resolve a path whose *parent* is canonicalized but whose last component
/// is kept verbatim.
///
/// Renaming or deleting a symlink has to act on the link itself and not on
/// the file it points to, so the last component is never resolved.
pub fn resolve_entry(app_state: &AppState, input: &str, access: Access) -> AppResult<PathBuf> {
    let raw = PathBuf::from(input);
    if has_git_component(&raw) {
        return Err(AppError::path_out_of_scope(input));
    }
    let parent = raw
        .parent()
        .ok_or_else(|| AppError::invalid_argument("Cannot change this path"))?;
    let name = raw
        .file_name()
        .ok_or_else(|| AppError::invalid_argument("Cannot change this path"))?;
    let path = canonical_existing(parent)?.join(name);
    if std::fs::symlink_metadata(&path).is_err() {
        return Err(AppError::path_not_found(input));
    }
    let scope = Scope::classify(app_state, &path);
    if !scope.allows(access) {
        return Err(AppError::path_out_of_scope(input));
    }
    Ok(path)
}

/// Resolve the common directory of a repository family.
///
/// The app may only inspect a repository it already knows: a family that a
/// scan discovered, or a path inside a registered root. The old rule also
/// accepted anything that "looked like" a Git directory, which let a caller
/// read the metadata of arbitrary repositories outside the roots.
pub fn resolve_family_common_dir(app_state: &AppState, input: &str) -> AppResult<PathBuf> {
    let common = canonical_existing(Path::new(input))?;
    let key = display_path(&common);

    {
        let scans = app_state.scans.read().unwrap();
        for cache in scans.values() {
            for family in &cache.families {
                if family.common_dir == key {
                    return Ok(PathBuf::from(&family.common_dir));
                }
                // The main worktree identifies its family as well; a caller
                // may hand in the checkout instead of the Git directory.
                if family.main_worktree_path.as_deref() == Some(key.as_str()) {
                    return Ok(PathBuf::from(&family.common_dir));
                }
            }
        }
    }

    // A repository inside a registered root is known through the root.
    if app_state.owner_root(&common).is_some() {
        return Ok(common);
    }

    Err(AppError::path_out_of_scope(input))
}

/// The paths of a family the app may reach, with the flag that says whether
/// the path may be written to.
fn worktree_roots(family: &RepoFamily) -> Vec<(&str, bool)> {
    let mut roots: Vec<(&str, bool)> = Vec::new();
    if let Some(main) = family.main_worktree_path.as_deref() {
        roots.push((main, true));
    }
    for worktree in &family.worktrees {
        roots.push((worktree.path.as_str(), true));
    }
    // The common directory is the `.git` folder of a regular family — the
    // Git internals rule rejects it — and the repository itself for a bare
    // family. A bare repository is a repository and not a work tree, so it
    // stays read-only here.
    roots.push((family.common_dir.as_str(), false));
    roots
}

/// Whether any component of the path is the Git metadata folder.
pub(crate) fn has_git_component(path: &Path) -> bool {
    path.ancestors().any(|entry| {
        let Some(name) = entry.file_name() else {
            return false;
        };
        if !name.eq_ignore_ascii_case(".git") {
            return false;
        }
        if cfg!(windows) || name == ".git" {
            return true;
        }
        // An APFS or case-folded Linux volume may resolve .GIT to the reserved
        // .git entry. A distinct .GIT directory on a case-sensitive volume is ordinary data.
        same_entry(entry, &entry.with_file_name(".git"))
    })
}

/// Compare actual directory entries without resolving the final symlink.
#[cfg(unix)]
pub(crate) fn same_entry(left: &Path, right: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    let (Ok(a), Ok(b)) = (
        std::fs::symlink_metadata(left),
        std::fs::symlink_metadata(right),
    ) else {
        return false;
    };
    a.dev() == b.dev() && a.ino() == b.ino()
}

#[cfg(windows)]
pub(crate) fn same_entry(left: &Path, right: &Path) -> bool {
    same_file::is_same_file(left, right).unwrap_or(false)
}

#[cfg(test)]
mod case_alias_tests {
    use super::*;

    #[test]
    fn git_case_alias_uses_the_identity_on_this_volume() {
        let temp = tempfile::tempdir().unwrap();
        let git = temp.path().join(".git");
        let alternate = temp.path().join(".GIT");
        std::fs::create_dir(&git).unwrap();
        let is_alias = alternate.exists();
        if !is_alias {
            std::fs::create_dir(&alternate).unwrap();
        }
        assert!(has_git_component(&git.join("config")));
        assert_eq!(
            has_git_component(&alternate.join("config")),
            cfg!(windows) || is_alias
        );
    }
}
