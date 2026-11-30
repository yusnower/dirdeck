use crate::error::AppResult;
use crate::git::{display_path, git_bin};
use crate::git_status_cache::GitStatusCache;
use crate::models::{Preferences, Root, ScanCache};
use crate::platform::path_for_comparison;
use crate::scope;
use crate::terminal::TerminalSessions;
use crate::watch::WatcherHandle;
use rusqlite::Connection;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

pub struct AppState {
    pub db: Mutex<Connection>,
    pub roots: RwLock<Vec<Root>>,
    pub prefs: RwLock<Preferences>,
    pub scans: RwLock<HashMap<String, Arc<ScanCache>>>,
    pub status_cache: GitStatusCache,
    pub watcher: Mutex<Option<WatcherHandle>>,
    /// Integrated terminal sessions, keyed by the frontend session id.
    pub terminals: TerminalSessions,
    pub data_dir: PathBuf,
    pub git_version: RwLock<Option<String>>,
}

impl AppState {
    pub fn new(
        db: Connection,
        roots: Vec<Root>,
        prefs: Preferences,
        data_dir: PathBuf,
        git_version: Option<String>,
    ) -> Self {
        Self {
            db: Mutex::new(db),
            roots: RwLock::new(roots),
            prefs: RwLock::new(prefs),
            scans: RwLock::new(HashMap::new()),
            status_cache: GitStatusCache::default(),
            watcher: Mutex::new(None),
            terminals: Mutex::new(HashMap::new()),
            data_dir,
            git_version: RwLock::new(git_version),
        }
    }

    pub fn git_bin(&self) -> String {
        let prefs = self.prefs.read().unwrap();
        git_bin(prefs.git_path.as_deref())
    }

    pub fn root_by_id(&self, id: &str) -> Option<Root> {
        self.roots
            .read()
            .unwrap()
            .iter()
            .find(|root| root.id == id)
            .cloned()
    }

    pub fn owner_root(&self, path: &Path) -> Option<Root> {
        let path = path_for_comparison(path);
        let mut best: Option<Root> = None;
        for root in self.roots.read().unwrap().iter() {
            if path.starts_with(path_for_comparison(Path::new(&root.path)).as_ref()) {
                let better = best
                    .as_ref()
                    .map(|b| root.path.len() > b.path.len())
                    .unwrap_or(true);
                if better {
                    best = Some(root.clone());
                }
            }
        }
        best
    }

    /// Canonicalize a path and make sure the app is allowed to reach it.
    ///
    /// Thin wrapper around [`crate::scope`], which owns the authorization
    /// rules. The name is kept because the call sites read like a scope
    /// check; unlike the old implementation this now also accepts the
    /// worktrees a scan discovered outside the registered roots.
    pub fn ensure_in_scope(&self, input: &str) -> AppResult<PathBuf> {
        scope::resolve(self, input, scope::Access::Read)
    }

    pub fn data_dir_display(&self) -> String {
        display_path(&self.data_dir)
    }
}
