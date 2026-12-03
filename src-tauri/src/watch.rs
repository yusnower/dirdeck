use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::git::display_path;
use crate::models::{FsChangedEvent, Preferences};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// Quiet period that has to pass after the last event before the collected
/// paths are emitted.
const DEBOUNCE: Duration = Duration::from_millis(450);

/// Upper bound on how long a change set may be held back.
///
/// During a build or a checkout the filesystem keeps reporting events, so the
/// quiet period never elapses and the frontend would never learn about the
/// change at all. After this deadline the pending paths are emitted even if
/// events keep coming in.
const MAX_WAIT: Duration = Duration::from_secs(2);

pub struct WatcherHandle {
    watcher: RecommendedWatcher,
    pub root_id: String,
    root_path: PathBuf,
    ignore_names: Vec<String>,
    stop: Arc<AtomicBool>,
}

impl WatcherHandle {
    pub fn matches(&self, root_id: &str, prefs: &Preferences) -> bool {
        self.root_id == root_id && self.ignore_names == prefs.ignore_names
    }
}

impl Drop for WatcherHandle {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        let _ = self.watcher.unwatch(&self.root_path);
    }
}

fn ignored_components(prefs: &Preferences) -> HashSet<String> {
    let mut set: HashSet<String> = prefs.ignore_names.iter().cloned().collect();
    set.insert("node_modules".into());
    set
}

fn is_relevant(path: &Path, root: &Path, ignored: &HashSet<String>) -> bool {
    let relative = path.strip_prefix(root).unwrap_or(path);
    let components: Vec<String> = relative
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();
    for (index, component) in components.iter().enumerate() {
        if component == ".git" {
            if let Some(next) = components.get(index + 1) {
                if matches!(next.as_str(), "objects" | "logs" | "lfs") {
                    return false;
                }
            }
        }
        if ignored.contains(component) {
            return false;
        }
        if component == ".DS_Store" || component.ends_with(".tmp") || component.ends_with(".swp") {
            return false;
        }
    }
    true
}

pub fn start(
    app: &AppHandle,
    root_id: &str,
    root_path: &Path,
    prefs: &Preferences,
) -> AppResult<WatcherHandle> {
    let root = root_path.to_path_buf();
    let ignored = Arc::new(ignored_components(prefs));
    let (tx, rx) = mpsc::channel::<Event>();

    let callback_root = root.clone();
    let callback_ignored = ignored.clone();
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<Event>| {
        if let Ok(event) = result {
            if event.paths.is_empty() {
                return;
            }
            if event
                .paths
                .iter()
                .any(|path| is_relevant(path, &callback_root, &callback_ignored))
            {
                let _ = tx.send(event);
            }
        }
    })
    .map_err(|err| AppError::new("io_error", format!("Cannot start file watcher: {err}")))?;

    watcher
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|err| {
            AppError::new(
                "io_error",
                format!("Cannot watch {}: {err}", display_path(&root)),
            )
        })?;

    let stop = Arc::new(AtomicBool::new(false));
    let stop_thread = stop.clone();
    let app_handle = app.clone();
    let root_id_owned = root_id.to_string();
    let thread_root = root.clone();

    std::thread::Builder::new()
        .name("dirdeck-fs-watch".into())
        .spawn(move || {
            let mut pending: HashSet<PathBuf> = HashSet::new();
            let mut last_event = Instant::now();
            let mut first_event = Instant::now();
            loop {
                if stop_thread.load(Ordering::Relaxed) {
                    break;
                }
                match rx.recv_timeout(Duration::from_millis(150)) {
                    Ok(event) => {
                        let was_empty = pending.is_empty();
                        for path in event.paths {
                            if is_relevant(&path, &thread_root, &ignored) {
                                pending.insert(path);
                            }
                        }
                        if was_empty && !pending.is_empty() {
                            first_event = Instant::now();
                        }
                        last_event = Instant::now();
                    }
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => break,
                }
                let quiet = last_event.elapsed() >= DEBOUNCE;
                let overdue = first_event.elapsed() >= MAX_WAIT;
                if !pending.is_empty() && (quiet || overdue) {
                    let paths: Vec<String> = pending
                        .iter()
                        .take(300)
                        .map(|path| display_path(path))
                        .collect();
                    pending.clear();
                    if !paths.is_empty() {
                        if let Some(state) = app_handle.try_state::<AppState>() {
                            state.status_cache.invalidate_paths(&paths);
                        }
                        #[cfg(debug_assertions)]
                        eprintln!(
                            "[dirdeck] fs changed root_id={} paths={}",
                            root_id_owned,
                            paths.len()
                        );
                        let _ = app_handle.emit(
                            "fs://changed",
                            FsChangedEvent {
                                root_id: root_id_owned.clone(),
                                paths,
                            },
                        );
                    }
                }
            }
        })
        .map_err(|err| AppError::new("io_error", format!("Cannot spawn watcher thread: {err}")))?;

    Ok(WatcherHandle {
        watcher,
        root_id: root_id.to_string(),
        root_path: root,
        ignore_names: prefs.ignore_names.clone(),
        stop,
    })
}
