use crate::error::AppResult;
use crate::git::{self, display_path, freshness, now_ms, porcelain::PorcelainStatus};
use crate::models::GitStatus;
use crate::platform::path_for_comparison;
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const STATUS_TTL: Duration = Duration::from_secs(4);
const MAX_CACHED_REPOS: usize = 48;

struct CachedStatus {
    git_bin: String,
    read_at_ms: i64,
    started_at: Instant,
    fetched_at: Instant,
    status: AppResult<Arc<PorcelainStatus>>,
}

type StatusSlot = Arc<Mutex<Option<CachedStatus>>>;

#[derive(Default)]
pub struct GitStatusCache {
    entries: Mutex<HashMap<PathBuf, StatusSlot>>,
}

impl GitStatusCache {
    pub fn read(
        &self,
        git_bin: &str,
        repo: &Path,
        refresh_requested_at: Option<Instant>,
    ) -> AppResult<Arc<PorcelainStatus>> {
        self.read_with(git_bin, repo, refresh_requested_at, git::read_status)
    }

    pub fn summary(
        &self,
        git_bin: &str,
        repo: &Path,
        refresh_requested_at: Option<Instant>,
    ) -> GitStatus {
        let path = display_path(repo);
        match self.read(git_bin, repo, refresh_requested_at) {
            Ok(status) => git::status_from_porcelain(&path, &status),
            Err(error) => GitStatus::failed(&path, error.message),
        }
    }

    fn read_with(
        &self,
        git_bin: &str,
        repo: &Path,
        refresh_requested_at: Option<Instant>,
        read: impl FnOnce(&str, &Path) -> AppResult<PorcelainStatus>,
    ) -> AppResult<Arc<PorcelainStatus>> {
        let slot = {
            let mut entries = self.entries.lock().unwrap();
            if let Some(slot) = entries.get(repo) {
                Arc::clone(slot)
            } else {
                if entries.len() >= MAX_CACHED_REPOS {
                    // An active reader or waiter keeps its slot even under
                    // pressure, so a third request can still join it.
                    let oldest = entries
                        .iter()
                        .filter(|(_, slot)| Arc::strong_count(slot) == 1)
                        .min_by_key(|(_, slot)| {
                            slot.lock().unwrap().as_ref().map(|entry| entry.fetched_at)
                        })
                        .map(|(path, _)| path.clone());
                    if let Some(oldest) = oldest {
                        entries.remove(&oldest);
                    }
                }
                let slot = StatusSlot::default();
                entries.insert(repo.to_path_buf(), Arc::clone(&slot));
                slot
            }
        };

        // Keep only this repository locked while Git runs. Other repositories
        // can proceed, and readers of this repository can reuse the result.
        let mut cached = slot.lock().unwrap();
        if let Some(entry) = cached.as_ref() {
            if entry.git_bin == git_bin
                && entry.fetched_at.elapsed() < STATUS_TTL
                && refresh_requested_at.is_none_or(|requested| entry.started_at >= requested)
                && freshness::status_freshness(repo, entry.read_at_ms)
                    != freshness::StatusFreshness::MetadataChanged
            {
                return entry.status.clone();
            }
        }

        // Check future cache reads against the start of this command so index
        // and HEAD writes during the command are visible on the next read.
        let started_at = Instant::now();
        let read_at_ms = now_ms();
        let status = read(git_bin, repo).map(Arc::new);
        *cached = Some(CachedStatus {
            git_bin: git_bin.to_owned(),
            read_at_ms,
            started_at,
            fetched_at: Instant::now(),
            status: status.clone(),
        });
        status
    }

    pub fn clear(&self) {
        self.entries.lock().unwrap().clear();
    }

    pub fn invalidate_paths(&self, paths: &[String]) {
        let changed: Vec<_> = paths
            .iter()
            .map(|path| path_for_comparison(Path::new(path)))
            .collect();
        // Metadata under a shared .git directory can change a linked
        // worktree outside the changed directory.
        if changed.iter().any(|path| {
            path.components()
                .any(|part| part == Component::Normal(".git".as_ref()))
        }) {
            self.clear();
            return;
        }
        self.entries.lock().unwrap().retain(|repo, _| {
            let repo = path_for_comparison(repo);
            !changed
                .iter()
                .any(|path| path.starts_with(&repo) || repo.starts_with(path))
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{mpsc, Barrier};

    #[test]
    fn concurrent_readers_share_a_status() {
        let cache = GitStatusCache::default();
        let repo = tempfile::tempdir().unwrap();
        let count = AtomicUsize::new(0);
        let start = Barrier::new(2);
        let requested_at = Instant::now();
        std::thread::scope(|scope| {
            let query = || {
                start.wait();
                cache
                    .read_with("git", repo.path(), Some(requested_at), |_, _| {
                        count.fetch_add(1, Ordering::Relaxed);
                        Ok(PorcelainStatus::default())
                    })
                    .unwrap()
            };
            let a = scope.spawn(query);
            let b = query();
            assert!(Arc::ptr_eq(&a.join().unwrap(), &b));
        });
        assert_eq!(count.into_inner(), 1);
    }

    #[test]
    fn a_worktree_change_does_not_reuse_or_restore_an_in_flight_status() {
        let cache = GitStatusCache::default();
        let repo = tempfile::tempdir().unwrap();
        let (started_tx, started_rx) = mpsc::channel();
        let (finish_tx, finish_rx) = mpsc::channel();
        std::thread::scope(|scope| {
            let cache = &cache;
            let repo = repo.path();
            let before = scope.spawn(move || {
                cache.read_with("git", repo, None, |_, _| {
                    started_tx.send(()).unwrap();
                    finish_rx.recv().unwrap();
                    Ok(PorcelainStatus::default())
                })
            });
            started_rx.recv().unwrap();
            cache.invalidate_paths(&[display_path(&repo.join("changed.txt"))]);
            let after = cache
                .read_with("git", repo, None, |_, _| Ok(PorcelainStatus::default()))
                .unwrap();
            finish_tx.send(()).unwrap();
            assert!(!Arc::ptr_eq(&before.join().unwrap().unwrap(), &after));
            let cached = cache
                .read_with("git", repo, None, |_, _| {
                    panic!("must reuse refreshed status")
                })
                .unwrap();
            assert!(Arc::ptr_eq(&cached, &after));
        });
    }
}
