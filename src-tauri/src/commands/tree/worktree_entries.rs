//! Worktree checks for operations which change checkout paths on disk.

use crate::{
    error::{AppError, AppResult},
    git,
    models::NodeKind,
    platform::path_for_comparison,
};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

pub(super) struct WorktreeEntry {
    pub(super) path: PathBuf,
    metadata: Option<(PathBuf, String)>,
}

impl WorktreeEntry {
    fn inspect(path: &Path, detection: &git::Detection) -> Self {
        let metadata = owned_metadata(path, detection);
        Self {
            path: path.to_owned(),
            metadata,
        }
    }

    pub(super) fn clean_after_delete(&self) {
        let Some((meta, original_backlink)) = &self.metadata else {
            return;
        };
        // The checkout might have been restored or the admin directory reassigned.
        if fs::symlink_metadata(&self.path).is_err_and(|e| e.kind() == io::ErrorKind::NotFound)
            && fs::symlink_metadata(meta.join(original_backlink.trim()))
                .is_err_and(|e| e.kind() == io::ErrorKind::NotFound)
            && meta.canonicalize().is_ok_and(|actual| actual == *meta)
            && fs::read_to_string(meta.join("gitdir")).as_ref().ok() == Some(original_backlink)
        {
            let _ = fs::remove_dir_all(meta);
        }
    }
}

fn owned_metadata(path: &Path, detection: &git::Detection) -> Option<(PathBuf, String)> {
    let meta = detection.git_dir.as_ref()?;
    let common = detection.common_dir.as_ref()?;
    if path_for_comparison(meta.parent()?) != path_for_comparison(&common.join("worktrees"))
        || !fs::symlink_metadata(path.join(".git")).ok()?.is_file()
    {
        return None;
    }
    let backlink = fs::read_to_string(meta.join("gitdir")).ok()?;
    let marker = meta.join(backlink.trim());
    if marker.file_name()? != ".git" || !same_file::is_same_file(marker.parent()?, path).ok()? {
        return None;
    }
    Some((meta.clone(), backlink))
}

fn check_relocation(source: &Path, dir: &Path, detection: &git::Detection) -> AppResult<()> {
    let blocked = || {
        AppError::new(
            "worktree_requires_git",
            "Moving this directory would break Git's worktree or submodule paths",
        )
    };
    if detection.kind == NodeKind::Worktree {
        return Err(blocked());
    }
    let Some(common) = detection.common_dir.as_deref() else {
        return Ok(());
    };
    if detection.kind == NodeKind::Submodule {
        let gitfile = fs::read_to_string(dir.join(".git"))?;
        let points_to_absolute_path = gitfile
            .split_once(':')
            .is_some_and(|(_, value)| Path::new(value.trim()).is_absolute());
        if !common.starts_with(source)
            || points_to_absolute_path
            || git::parse_git_config_section(&common.join("config"), "core")
                .iter()
                .any(|(key, value)| key == "worktree" && Path::new(value).is_absolute())
        {
            return Err(blocked());
        }
    }
    if common.starts_with(source) {
        match fs::read_dir(common.join("worktrees")) {
            Ok(entries) => {
                for entry in entries {
                    if entry?.file_type()?.is_dir() {
                        return Err(blocked());
                    }
                }
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
    }
    Ok(())
}

pub(super) fn inspect_worktrees(target: &Path, moving: bool) -> AppResult<Vec<WorktreeEntry>> {
    let mut found = Vec::new();
    if !fs::symlink_metadata(target)?.is_dir() {
        return Ok(found);
    }
    let mut pending = vec![target.to_owned()];
    while let Some(dir) = pending.pop() {
        // Browse preferences and scan depth cannot exempt a checkout from move/delete checks.
        let mut git_marker = false;
        let previous_len = pending.len();
        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            let name = entry.file_name();
            if name.eq_ignore_ascii_case(".git") && crate::scope::has_git_component(&entry.path()) {
                git_marker = true;
                continue;
            }
            if name == "HEAD" {
                git_marker = true;
            }
            if entry.file_type()?.is_dir() {
                pending.push(entry.path());
            }
        }
        if git_marker {
            if let Some(detection) = git::detect_git(&dir) {
                if moving {
                    check_relocation(target, &dir, &detection)?;
                }
                if detection.kind == NodeKind::Worktree {
                    found.push(WorktreeEntry::inspect(&dir, &detection));
                }
                if detection.kind == NodeKind::Bare {
                    pending.truncate(previous_len);
                }
            }
        }
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_cleans_metadata_when_the_deleted_checkout_owns_it() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let meta = root.join("repo/.git/worktrees/topic");
        let real = root.join("topic");
        let duplicate = root.join("topic copy");
        fs::create_dir_all(&meta).unwrap();
        fs::write(meta.join("HEAD"), "ref: refs/heads/topic\n").unwrap();
        fs::write(meta.join("commondir"), "../..\n").unwrap();
        fs::create_dir_all(&real).unwrap();
        fs::create_dir_all(&duplicate).unwrap();
        for entry in [&real, &duplicate] {
            fs::write(entry.join(".git"), format!("gitdir: {}\n", meta.display())).unwrap();
        }
        fs::write(meta.join("gitdir"), real.join(".git").to_str().unwrap()).unwrap();
        let duplicate_entry = inspect_worktrees(&duplicate, false).unwrap().pop().unwrap();
        fs::remove_dir_all(&duplicate).unwrap();
        duplicate_entry.clean_after_delete();
        assert!(meta.is_dir());

        assert!(inspect_worktrees(&root.join("repo"), true).is_err());
        let entry = inspect_worktrees(&real, false).unwrap().pop().unwrap();
        fs::remove_dir_all(&real).unwrap();
        entry.clean_after_delete();
        assert!(!meta.exists());
    }

    #[test]
    fn relative_submodule_paths_survive_only_when_the_superproject_moves_with_them() {
        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().canonicalize().unwrap().join("project");
        let submodule = project.join("deps/pkg");
        let meta = project.join(".git/modules/deps/pkg");
        fs::create_dir_all(&submodule).unwrap();
        fs::create_dir_all(&meta).unwrap();
        fs::write(meta.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(
            meta.join("config"),
            "[core]\n worktree = ../../../../deps/pkg\n",
        )
        .unwrap();
        fs::write(
            submodule.join(".git"),
            "gitdir: ../../.git/modules/deps/pkg\n",
        )
        .unwrap();
        assert!(inspect_worktrees(&submodule, true).is_err());
        assert!(inspect_worktrees(&project, true).is_ok());
        fs::write(
            submodule.join(".git"),
            format!("gitdir: {}\n", meta.display()),
        )
        .unwrap();
        assert!(inspect_worktrees(&project, true).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn filesystem_operations_do_not_inspect_a_symlinked_directory() {
        let temp = tempfile::tempdir().unwrap();
        let linked = temp.path().join("symlink");
        std::os::unix::fs::symlink(temp.path(), &linked).unwrap();
        assert!(inspect_worktrees(&linked, false).unwrap().is_empty());
        assert!(inspect_worktrees(&linked, true).unwrap().is_empty());
    }
}
