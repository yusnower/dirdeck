use crate::error::{AppError, AppResult};
use crate::git::{
    canonical, count_linked_worktrees, detect_git, display_path, family_for_common, git_stamp,
    mtime_ms_of, now_ms, summary_from_detection, Detection, GitStamp, ScannedEntry,
};
use crate::models::*;
use crate::platform::path_for_comparison;
use globset::{Glob, GlobSet, GlobSetBuilder};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Instant;

pub struct IgnoreMatcher {
    names: HashSet<String>,
    globs: GlobSet,
}

impl IgnoreMatcher {
    pub fn new(prefs: &Preferences) -> Self {
        let names = prefs.ignore_names.iter().cloned().collect::<HashSet<_>>();
        let mut builder = GlobSetBuilder::new();
        for pattern in &prefs.ignore_globs {
            let pattern = pattern.trim();
            if pattern.is_empty() {
                continue;
            }
            if let Ok(glob) = Glob::new(pattern) {
                builder.add(glob);
            }
        }
        let globs = builder
            .build()
            .unwrap_or_else(|_| GlobSetBuilder::new().build().unwrap());
        Self { names, globs }
    }

    pub fn ignored(&self, path: &Path, name: &str) -> bool {
        if name == ".git" {
            return true;
        }
        if self.names.contains(name) {
            return true;
        }
        self.globs.is_match(name) || self.globs.is_match(path)
    }
}

fn bump_counts(
    counts: &mut HashMap<String, Counts>,
    dir: &Path,
    root: &Path,
    repos: u32,
    worktrees: u32,
) {
    let mut cursor = dir.to_path_buf();
    loop {
        let key = display_path(&cursor);
        let entry = counts.entry(key).or_default();
        entry.repos += repos;
        entry.worktrees += worktrees;
        if cursor == root {
            break;
        }
        match cursor.parent() {
            Some(parent) if parent.starts_with(root) => cursor = parent.to_path_buf(),
            _ => break,
        }
    }
}

/// Maximum number of memoised Git detections.
///
/// The memo only holds repositories, so the limit is rarely reached. When it
/// is, the whole memo is dropped instead of growing without bounds.
const MAX_DETECT_MEMO: usize = 2048;

#[derive(Default)]
struct DetectMemo {
    entries: HashMap<PathBuf, DetectMemoEntry>,
}

struct DetectMemoEntry {
    detection: Detection,
    stamp: GitStamp,
}

/// Memoised Git detections, shared by the scan and the tree expansion.
///
/// The `ScanCache` lives in `models.rs` and cannot carry the detections, and
/// the tree expansion runs long after a scan finished, so the memo lives here
/// and is validated against a [`GitStamp`] instead of a time to live: as long
/// as the Git metadata on disk is unchanged the memoised detection is still
/// correct, and any change invalidates it immediately. A stale entry can
/// therefore never be served.
static DETECT_MEMO: Mutex<Option<DetectMemo>> = Mutex::new(None);

/// Detect a Git node, reusing the previous result when the Git metadata has
/// not changed since it was computed.
fn detect_git_cached(dir: &Path) -> Option<Detection> {
    // A directory without a `.git` entry and without a bare `HEAD` cannot be
    // a repository. This is the common case in a large tree, and skipping it
    // early keeps the memo free of entries for plain directories.
    if fs::symlink_metadata(dir.join(".git")).is_err() && !dir.join("HEAD").is_file() {
        return None;
    }

    let stamp = git_stamp(dir);
    {
        let guard = DETECT_MEMO.lock().unwrap_or_else(|err| err.into_inner());
        if let Some(entry) = guard.as_ref().and_then(|memo| memo.entries.get(dir)) {
            if entry.stamp == stamp {
                return Some(entry.detection.clone());
            }
        }
    }

    let detection = detect_git(dir);
    let mut guard = DETECT_MEMO.lock().unwrap_or_else(|err| err.into_inner());
    let memo = guard.get_or_insert_with(DetectMemo::default);
    if memo.entries.len() >= MAX_DETECT_MEMO {
        memo.entries.clear();
    }
    if let Some(detection) = detection.clone() {
        memo.entries
            .insert(dir.to_path_buf(), DetectMemoEntry { detection, stamp });
    }
    detection
}

/// Build a DirEntry for a single path. Git metadata is only inspected for
/// real directories; files are listed without reading their contents.
pub fn entry_for(path: &Path, cache: Option<&ScanCache>, name_override: Option<&str>) -> DirEntry {
    let link_metadata = fs::symlink_metadata(path).ok();
    let symlink = link_metadata
        .as_ref()
        .map(|m| m.file_type().is_symlink())
        .unwrap_or(false);
    let target_metadata = if symlink {
        fs::metadata(path).ok()
    } else {
        link_metadata.clone()
    };
    let is_file = target_metadata
        .as_ref()
        .map(|m| m.is_file())
        .unwrap_or(false);
    let is_dir = target_metadata
        .as_ref()
        .map(|m| m.is_dir())
        .unwrap_or(false);

    let name = name_override
        .map(|s| s.to_string())
        .or_else(|| path.file_name().map(|n| n.to_string_lossy().into_owned()))
        .unwrap_or_else(|| display_path(path));

    let detection = if is_dir && !symlink {
        detect_git_cached(path)
    } else {
        None
    };
    let kind = if is_file {
        NodeKind::File
    } else {
        detection
            .as_ref()
            .map(|d| d.kind)
            .unwrap_or(NodeKind::Directory)
    };

    let linked_count = detection.as_ref().and_then(|d| {
        d.common_dir.as_deref().map(|common| {
            // `common_dir` is already canonical, so resolving it again would
            // only burn a `realpath` call.
            let key = display_path(common);
            cache
                .and_then(|c| c.linked_counts.get(&key).copied())
                .unwrap_or_else(|| count_linked_worktrees(common))
        })
    });

    let git = detection
        .as_ref()
        .map(|d| summary_from_detection(d, linked_count.unwrap_or(0)));

    let counts = cache
        .and_then(|c| c.counts.get(&display_path(path)))
        .cloned()
        .unwrap_or_default();

    let size_bytes = if is_file {
        target_metadata.map(|m| m.len()).unwrap_or(0)
    } else {
        0
    };

    DirEntry {
        path: display_path(path),
        name,
        kind,
        is_symlink: symlink,
        // The metadata was read above; asking the file system again would
        // double the number of stat calls per tree entry.
        mtime_ms: link_metadata.as_ref().map(mtime_ms_of).unwrap_or(0),
        size_bytes,
        git,
        repo_count: counts.repos,
        worktree_count: counts.worktrees,
        has_children: is_dir && !symlink,
    }
}

pub fn list_dir(
    path: &Path,
    prefs: &Preferences,
    cache: Option<&ScanCache>,
) -> AppResult<Vec<DirEntry>> {
    let matcher = IgnoreMatcher::new(prefs);
    let read = fs::read_dir(path).map_err(|err| {
        AppError::new(
            if err.kind() == ErrorKind::PermissionDenied {
                "permission_denied"
            } else {
                "io_error"
            },
            format!("Cannot read {}: {err}", display_path(path)),
        )
    })?;

    let mut entries = vec![];
    for item in read.flatten() {
        let file_name = item.file_name();
        let name = file_name.to_string_lossy().into_owned();
        // Never expose Git internals or Finder metadata in the tree.
        if name == ".git" || name == ".DS_Store" {
            continue;
        }
        let child_path = item.path();
        let file_type = match item.file_type() {
            Ok(t) => t,
            Err(_) => continue,
        };
        let is_symlink = file_type.is_symlink();
        let target = if is_symlink {
            fs::metadata(&child_path).ok()
        } else {
            None
        };
        let is_dir = if is_symlink {
            target.as_ref().map(|m| m.is_dir()).unwrap_or(false)
        } else {
            file_type.is_dir()
        };
        let is_file = if is_symlink {
            target.as_ref().map(|m| m.is_file()).unwrap_or(false)
        } else {
            file_type.is_file()
        };
        // Ignore rules describe folders; files with the same names are still shown.
        if is_dir && matcher.ignored(&child_path, &name) {
            continue;
        }
        if !is_dir && !is_file {
            continue;
        }
        entries.push(entry_for(&child_path, cache, None));
    }

    entries.sort_by(|a, b| {
        let a_file = a.kind == NodeKind::File;
        let b_file = b.kind == NodeKind::File;
        a_file
            .cmp(&b_file)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

#[cfg(windows)]
fn is_windows_drive_root(path: &Path) -> bool {
    use std::path::{Component, Prefix};

    let mut components = path.components();
    matches!(
        components.next(),
        Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
    ) && components.next() == Some(Component::RootDir)
        && components.next().is_none()
}

#[cfg(windows)]
fn is_protected_windows_system_dir(name: &str, attributes: u32) -> bool {
    const FILE_ATTRIBUTE_HIDDEN: u32 = 0x02;
    const FILE_ATTRIBUTE_SYSTEM: u32 = 0x04;
    const HIDDEN_SYSTEM: u32 = FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM;

    attributes & HIDDEN_SYSTEM == HIDDEN_SYSTEM
        && ["System Volume Information", "Recovery", "$RECYCLE.BIN"]
            .iter()
            .any(|system_name| name.eq_ignore_ascii_case(system_name))
}

pub struct ScanOutcome {
    pub summary: ScanSummary,
    pub cache: ScanCache,
}

/// Recursively scan a root using metadata only, aggregating repository
/// families and subtree counts. Never invokes Git and never follows symlinks.
pub fn scan_root(
    root_path: &Path,
    root_id: &str,
    root_name: &str,
    prefs: &Preferences,
    watch_active: bool,
) -> ScanOutcome {
    let started = Instant::now();
    let root = canonical(root_path);
    let matcher = IgnoreMatcher::new(prefs);
    let scanned_at = now_ms();

    let mut counts: HashMap<String, Counts> = HashMap::new();
    let mut issues: Vec<ScanIssue> = vec![];
    let mut scanned_nodes: Vec<ScannedEntry> = vec![];
    let mut families_by_common: HashMap<String, Vec<ScannedEntry>> = HashMap::new();
    let mut stack: Vec<(PathBuf, u32)> = vec![(root.clone(), 0)];
    let mut scanned: u32 = 0;
    let max_depth = prefs.scan_depth.min(64);
    let mut repo_total: u32 = 0;
    let mut worktree_total: u32 = 0;
    let mut submodule_total: u32 = 0;

    while let Some((dir, depth)) = stack.pop() {
        scanned += 1;

        if depth > max_depth {
            continue;
        }

        let read = match fs::read_dir(&dir) {
            Ok(read) => read,
            Err(err) => {
                issues.push(ScanIssue {
                    path: display_path(&dir),
                    code: if err.kind() == ErrorKind::PermissionDenied {
                        "permission_denied".into()
                    } else {
                        "io_error".into()
                    },
                    message: err.to_string(),
                });
                continue;
            }
        };

        let mut child_dirs: Vec<PathBuf> = vec![];
        let mut has_dotgit = false;
        let mut head = false;
        let mut objects = false;
        let mut refs = false;
        #[cfg(windows)]
        let on_drive_root = is_windows_drive_root(&dir);
        for item in read.flatten() {
            let name = item.file_name().to_string_lossy().into_owned();
            if name == ".git" {
                has_dotgit = true;
            } else if name == "HEAD" {
                head = true;
            } else if name == "objects" {
                objects = true;
            } else if name == "refs" {
                refs = true;
            }
            if matcher.ignored(&item.path(), &name) {
                continue;
            }
            let file_type = match item.file_type() {
                Ok(t) => t,
                Err(_) => continue,
            };
            // Symlinks are never followed while scanning.
            if file_type.is_dir() {
                // Enumerating a volume reveals these attributes without
                // needing permission to read the directory contents.
                #[cfg(windows)]
                if on_drive_root
                    && item.metadata().is_ok_and(|metadata| {
                        use std::os::windows::fs::MetadataExt;
                        is_protected_windows_system_dir(&name, metadata.file_attributes())
                    })
                {
                    continue;
                }
                child_dirs.push(item.path());
            }
        }
        let has_bare_markers = head && objects && refs;

        // Avoid a metadata probe of `.git` for every directory in a large
        // tree. Only directories that actually contain a Git marker are
        // inspected.
        let detection = if has_dotgit || has_bare_markers {
            detect_git_cached(&dir)
        } else {
            None
        };

        if let Some(detection) = detection {
            match detection.kind {
                NodeKind::Repository | NodeKind::Bare => {
                    repo_total += 1;
                    bump_counts(&mut counts, &dir, &root, 1, 0);
                }
                NodeKind::Worktree => {
                    worktree_total += 1;
                    bump_counts(&mut counts, &dir, &root, 0, 1);
                }
                NodeKind::Submodule => {
                    submodule_total += 1;
                }
                NodeKind::Broken => {
                    issues.push(ScanIssue {
                        path: display_path(&dir),
                        code: "broken_git_link".into(),
                        message: detection
                            .broken_reason
                            .clone()
                            .unwrap_or_else(|| "Broken .git link".into()),
                    });
                }
                NodeKind::Directory | NodeKind::File => {}
            }

            if detection.kind != NodeKind::Submodule {
                if let Some(common) = detection.common_dir.as_deref() {
                    let key = display_path(&canonical(common));
                    families_by_common
                        .entry(key)
                        .or_default()
                        .push(ScannedEntry {
                            path: dir.clone(),
                            detection: detection.clone(),
                        });
                }
            }

            scanned_nodes.push(ScannedEntry {
                path: dir.clone(),
                detection,
            });

            // A Git worktree is a complete checkout. Walking every source and
            // build directory inside it is expensive and does not add topology
            // information; nested repositories are still detected lazily by
            // list_dir when the user expands the repository.
            continue;
        }

        for child in child_dirs {
            stack.push((child, depth + 1));
        }
    }

    let families: Vec<RepoFamily> = families_by_common
        .iter()
        .map(|(common, entries)| family_for_common(Path::new(common), entries, scanned_at))
        .collect();

    let mut linked_counts: HashMap<String, u32> = HashMap::new();
    let mut families = families;
    let root_for_comparison = path_for_comparison(&root);
    for family in &mut families {
        linked_counts.insert(family.common_dir.clone(), family.linked_count());
        for worktree in &mut family.worktrees {
            worktree.external = !path_for_comparison(Path::new(&worktree.path))
                .starts_with(root_for_comparison.as_ref());
        }
    }
    families.sort_by(|a, b| {
        a.main_worktree_path
            .as_deref()
            .unwrap_or(&a.common_dir)
            .to_lowercase()
            .cmp(
                &b.main_worktree_path
                    .as_deref()
                    .unwrap_or(&b.common_dir)
                    .to_lowercase(),
            )
    });

    let cache = ScanCache {
        counts: counts.clone(),
        families: families.clone(),
        linked_counts: linked_counts.clone(),
    };
    let root_entry = entry_for(&root, Some(&cache), Some(root_name));
    let duration_ms = started.elapsed().as_millis() as u64;

    ScanOutcome {
        summary: ScanSummary {
            root_id: root_id.to_string(),
            root: root_entry,
            scanned,
            repos: repo_total,
            worktrees: worktree_total,
            submodules: submodule_total,
            families,
            counts,
            issues,
            duration_ms,
            scanned_at,
            watch_active,
        },
        cache,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn list_dir_includes_files_and_directories_first() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        fs::create_dir(root.join("adir")).unwrap();
        fs::write(root.join("z.txt"), "hello").unwrap();
        fs::write(root.join("a.txt"), "hi").unwrap();
        fs::write(root.join(".DS_Store"), "junk").unwrap();

        let entries = list_dir(root, &Preferences::default(), None).expect("list root");
        let names: Vec<&str> = entries.iter().map(|entry| entry.name.as_str()).collect();
        assert_eq!(names, vec!["adir", "a.txt", "z.txt"]);
        assert_eq!(entries[0].kind, NodeKind::Directory);
        assert_eq!(entries[1].kind, NodeKind::File);
        assert_eq!(entries[1].size_bytes, 2);
        assert!(!entries[1].has_children);

        let file = entry_for(&root.join("z.txt"), None, None);
        assert_eq!(file.kind, NodeKind::File);
        assert_eq!(file.size_bytes, 5);
        assert!(file.git.is_none());
    }

    #[test]
    fn detection_memo_follows_the_git_metadata() {
        let temp = tempfile::tempdir().unwrap();
        let repo = temp.path().join("repo");
        let git = repo.join(".git");
        fs::create_dir_all(git.join("refs/heads")).unwrap();
        fs::create_dir_all(git.join("objects")).unwrap();
        fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(
            git.join("refs/heads/main"),
            "0123456789abcdef0123456789abcdef01234567\n",
        )
        .unwrap();

        let first = detect_git_cached(&repo).expect("repository");
        assert_eq!(first.kind, NodeKind::Repository);
        assert_eq!(first.branch.as_deref(), Some("main"));

        // The second request is answered from the memo.
        let second = detect_git_cached(&repo).expect("repository");
        assert_eq!(second.kind, first.kind);
        assert_eq!(second.branch.as_deref(), Some("main"));

        // A branch switch changes the Git metadata and invalidates the memo.
        fs::write(git.join("HEAD"), "ref: refs/heads/other\n").unwrap();
        let third = detect_git_cached(&repo).expect("repository");
        assert_eq!(third.branch.as_deref(), Some("other"));

        // Removing the Git metadata invalidates the memo as well.
        fs::remove_dir_all(&git).unwrap();
        assert!(detect_git_cached(&repo).is_none());
    }
}

#[cfg(all(test, windows))]
mod windows_scan_root_tests {
    use super::*;

    #[test]
    fn only_local_drive_roots_enable_system_directory_skipping() {
        for root in [r"C:\", "D:/", r"\\?\D:\"] {
            assert!(is_windows_drive_root(Path::new(root)), "{root}");
        }
        for path in [
            r"D:Recovery",
            r"D:\data",
            r"\\server\share\",
            r"\\?\UNC\server\share\",
        ] {
            assert!(!is_windows_drive_root(Path::new(path)), "{path}");
        }
    }

    #[test]
    fn skipping_requires_a_known_name_and_both_windows_attributes() {
        for name in ["system volume information", "RECOVERY", "$Recycle.Bin"] {
            assert!(is_protected_windows_system_dir(name, 0x16));
            assert!(!is_protected_windows_system_dir(name, 0x12));
            assert!(!is_protected_windows_system_dir(name, 0x14));
        }
        assert!(!is_protected_windows_system_dir("Private documents", 0x16));
    }
}
