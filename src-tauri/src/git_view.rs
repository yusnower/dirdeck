use crate::error::{AppError, AppResult};
use crate::git::{
    canonical, detect_git, display_path, family_for_common, now_ms, porcelain, ScannedEntry,
};
use crate::git_exec;
use crate::models::*;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};

const MAX_PATCH: usize = 2 * 1024 * 1024;
const MAX_UNTRACKED_BYTES: u64 = 512 * 1024;

fn parse_track(track: &str) -> (u32, u32) {
    let mut ahead = 0;
    let mut behind = 0;
    for part in track.split(',') {
        let part = part.trim().trim_start_matches('[').trim_end_matches(']');
        if let Some(value) = part.strip_prefix("ahead ") {
            ahead = value.trim().parse().unwrap_or(0);
        } else if let Some(value) = part.strip_prefix("behind ") {
            behind = value.trim().parse().unwrap_or(0);
        }
    }
    (ahead, behind)
}

fn sanitize_relative_file(file: &str) -> AppResult<PathBuf> {
    let path = Path::new(file);
    if path.is_absolute() {
        return Err(AppError::invalid_argument(
            "Expected a repository-relative file path",
        ));
    }
    let mut clean = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            _ => {
                return Err(AppError::invalid_argument(
                    "Repository-relative paths cannot contain '..'",
                ))
            }
        }
    }
    if clean.as_os_str().is_empty() {
        return Err(AppError::invalid_argument("Empty file path"));
    }
    Ok(clean)
}

pub fn is_safe_rev(revision: &str) -> bool {
    (4..=64).contains(&revision.len()) && revision.chars().all(|c| c.is_ascii_hexdigit())
}

/// Read the changes of a repository.
///
/// The Git arguments are shared with the tree badge
/// ([`porcelain::STATUS_ARGS`]) and the output is parsed by the one shared
/// parser, so the file list and the badge counters always describe the same
/// repository state.
pub fn changes(git_bin: &str, repo: &Path) -> AppResult<ChangesSummary> {
    let status = crate::git::read_status(git_bin, repo)?;
    Ok(changes_from_porcelain(
        &display_path(&canonical(repo)),
        &status,
    ))
}

/// Build the changes payload from a parsed status.
///
/// This and [`crate::git::status_from_porcelain`] are the two projections of
/// the one shared parser, which is what keeps their counters identical.
pub fn changes_from_porcelain(path: &str, status: &porcelain::PorcelainStatus) -> ChangesSummary {
    let mut files: Vec<ChangedFile> = status
        .entries
        .iter()
        .map(|entry| ChangedFile {
            path: entry.path.clone(),
            old_path: entry.old_path.clone(),
            index_status: entry.index_status.to_string(),
            worktree_status: entry.worktree_status.to_string(),
            staged: entry.staged(),
            unstaged: entry.unstaged(),
            untracked: entry.untracked(),
            conflicted: entry.conflicted(),
        })
        .collect();
    files.sort_by_key(|file| file.path.to_lowercase());

    ChangesSummary {
        path: path.to_string(),
        branch: status.branch.clone(),
        head: status.head.clone(),
        upstream: status.upstream.clone(),
        ahead: status.ahead,
        behind: status.behind,
        files,
        staged: status.staged(),
        unstaged: status.unstaged(),
        untracked: status.untracked(),
        conflicts: status.conflicts(),
    }
}

#[derive(Default)]
struct RefNames {
    local: HashSet<String>,
    remote: HashSet<String>,
    tags: HashSet<String>,
}

fn ref_names(git_bin: &str, repo: &Path) -> AppResult<RefNames> {
    let refs = refs(git_bin, repo)?;
    Ok(RefNames {
        local: refs.local.iter().map(|r| r.name.clone()).collect(),
        remote: refs.remote.iter().map(|r| r.name.clone()).collect(),
        tags: refs.tags.iter().map(|r| r.name.clone()).collect(),
    })
}

fn classify_decorations(decorations: &str, names: &RefNames) -> Vec<CommitRef> {
    let mut out: Vec<CommitRef> = vec![];
    let mut seen: HashSet<String> = HashSet::new();
    for item in decorations.split(", ") {
        let item = item.trim();
        if item.is_empty() {
            continue;
        }
        if let Some(branch) = item.strip_prefix("HEAD -> ") {
            push_ref(&mut out, &mut seen, "HEAD", "head");
            push_ref(&mut out, &mut seen, branch, "branch");
        } else if item == "HEAD" {
            push_ref(&mut out, &mut seen, "HEAD", "head");
        } else if let Some(tag) = item.strip_prefix("tag: ") {
            push_ref(&mut out, &mut seen, tag, "tag");
        } else if item == "refs/stash" || item.starts_with("refs/notes/") || item.ends_with("/HEAD")
        {
            continue;
        } else if names.tags.contains(item) {
            push_ref(&mut out, &mut seen, item, "tag");
        } else if names.local.contains(item) {
            push_ref(&mut out, &mut seen, item, "branch");
        } else if names.remote.contains(item) {
            push_ref(&mut out, &mut seen, item, "remote");
        } else {
            push_ref(&mut out, &mut seen, item, "ref");
        }
    }
    out.sort_by_key(|r| match r.kind.as_str() {
        "head" => 0,
        "branch" => 1,
        "remote" => 2,
        "tag" => 3,
        _ => 4,
    });
    out
}

fn push_ref(out: &mut Vec<CommitRef>, seen: &mut HashSet<String>, name: &str, kind: &str) {
    let key = format!("{kind}:{name}");
    if seen.insert(key) {
        out.push(CommitRef {
            name: name.to_string(),
            kind: kind.to_string(),
        });
    }
}

pub fn refs(git_bin: &str, repo: &Path) -> AppResult<GitRefs> {
    const FORMAT: &str = "%(refname)%1f%(objectname)%1f%(upstream:short)%1f%(upstream:track)%1f%(committerdate:unix)%1f%(subject)%1f%(HEAD)%1f%(objecttype)%1f%(*objectname)";
    let output = git_exec::run_read_str(
        git_bin,
        repo,
        &[
            "for-each-ref",
            &format!("--format={FORMAT}"),
            "refs/heads",
            "refs/remotes",
            "refs/tags",
        ],
    )?;
    if !output.status.success() {
        return Err(AppError::new(
            "git_error",
            format!("git for-each-ref failed: {}", git_exec::stderr(&output)),
        ));
    }

    let mut local: Vec<GitRef> = vec![];
    let mut remote: Vec<GitRef> = vec![];
    let mut tags: Vec<GitRef> = vec![];
    let text = String::from_utf8_lossy(&output.stdout);

    for line in text.lines() {
        let fields: Vec<&str> = line.splitn(9, '\x1f').collect();
        if fields.len() < 9 {
            continue;
        }
        let full_name = fields[0];
        let mut hash = fields[1].to_string();
        let deref = fields[8].trim();
        if !deref.is_empty() {
            hash = deref.to_string();
        }
        let upstream = fields[2].trim();
        let (ahead, behind) = parse_track(fields[3]);
        let date = fields[4].trim().parse().unwrap_or(0);
        let subject = fields[5].to_string();
        let current = fields[6].trim() == "*";
        let object_type = fields[7].trim();

        let (kind, name) = if let Some(name) = full_name.strip_prefix("refs/heads/") {
            ("local", name)
        } else if let Some(name) = full_name.strip_prefix("refs/remotes/") {
            if name.ends_with("/HEAD") {
                continue;
            }
            ("remote", name)
        } else if let Some(name) = full_name.strip_prefix("refs/tags/") {
            ("tag", name)
        } else {
            continue;
        };

        let entry = GitRef {
            name: name.to_string(),
            full_name: full_name.to_string(),
            hash,
            kind: kind.to_string(),
            upstream: if upstream.is_empty() {
                None
            } else {
                Some(upstream.to_string())
            },
            ahead,
            behind,
            subject,
            current,
            date,
        };
        match (kind, object_type) {
            ("local", _) => local.push(entry),
            ("remote", _) => remote.push(entry),
            ("tag", _) => tags.push(entry),
            _ => {}
        }
    }

    local.sort_by(|a, b| {
        b.current
            .cmp(&a.current)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    remote.sort_by_key(|a| a.name.to_lowercase());
    tags.sort_by_key(|a| std::cmp::Reverse(a.date));

    let current = local.iter().find(|r| r.current).map(|r| r.name.clone());
    let head_output = git_exec::run_read_str(git_bin, repo, &["rev-parse", "--verify", "HEAD"])?;
    let head = if head_output.status.success() {
        let value = git_exec::stdout(&head_output).trim().to_string();
        if value.is_empty() {
            None
        } else {
            Some(value)
        }
    } else {
        None
    };

    let detached = current.is_none() && head.is_some();
    Ok(GitRefs {
        local,
        remote,
        tags,
        current,
        detached,
        head,
    })
}

pub fn log(
    git_bin: &str,
    repo: &Path,
    limit: u32,
    skip: u32,
    all: bool,
) -> AppResult<Vec<GitCommit>> {
    let limit = limit.clamp(1, 2000);
    let names = ref_names(git_bin, repo)?;
    let format = "%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%D%x1e";
    let format_arg = format!("--format={format}");
    let limit_arg = limit.to_string();
    let skip_arg = skip.to_string();
    let mut args: Vec<&str> = vec![
        "log",
        "--date-order",
        "--topo-order",
        "--decorate=short",
        "--no-color",
        "-n",
        &limit_arg,
        "--skip",
        &skip_arg,
        &format_arg,
    ];
    if all {
        args.push("--exclude=refs/stash");
        args.push("--all");
    }

    let output = git_exec::run_read_str(git_bin, repo, &args)?;
    if !output.status.success() {
        let error = git_exec::stderr(&output);
        if error.contains("does not have any commits")
            || error.contains("unknown revision")
            || error.contains("bad default revision")
            || error.contains("ambiguous argument 'HEAD'")
        {
            return Ok(vec![]);
        }
        return Err(AppError::new(
            "git_error",
            format!("git log failed: {error}"),
        ));
    }

    let text = String::from_utf8_lossy(&output.stdout);
    let mut commits = vec![];
    for raw in text.split('\x1e') {
        let raw = raw.trim_matches(|c| c == '\n' || c == '\r');
        if raw.is_empty() {
            continue;
        }
        let fields: Vec<&str> = raw.split('\x1f').collect();
        if fields.len() < 8 {
            continue;
        }
        commits.push(GitCommit {
            hash: fields[0].to_string(),
            short_hash: fields[1].to_string(),
            parents: fields[2].split_whitespace().map(str::to_string).collect(),
            author: fields[3].to_string(),
            email: fields[4].to_string(),
            timestamp: fields[5].parse().unwrap_or(0),
            subject: fields[6].to_string(),
            refs: classify_decorations(fields[7], &names),
        });
    }
    Ok(commits)
}

pub fn commit_detail(git_bin: &str, repo: &Path, hash: &str) -> AppResult<CommitDetail> {
    if !is_safe_rev(hash) {
        return Err(AppError::invalid_argument("Invalid commit hash"));
    }
    let meta_format = "%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%D";
    let meta_output = git_exec::run_read_str(
        git_bin,
        repo,
        &[
            "show",
            "-s",
            "--no-color",
            &format!("--format={meta_format}"),
            hash,
        ],
    )?;
    if !meta_output.status.success() {
        return Err(AppError::new(
            "git_error",
            format!("git show failed: {}", git_exec::stderr(&meta_output)),
        ));
    }
    let meta = git_exec::stdout(&meta_output);
    let fields: Vec<&str> = meta.trim_end().splitn(8, '\x1f').collect();
    if fields.len() < 8 {
        return Err(AppError::new(
            "git_error",
            "Could not parse commit metadata",
        ));
    }
    let parents: Vec<String> = fields[2].split_whitespace().map(str::to_string).collect();
    let body_output = git_exec::run_read_str(
        git_bin,
        repo,
        &["show", "-s", "--no-color", "--format=%b", hash],
    )?;
    let body = git_exec::stdout(&body_output).trim().to_string();
    let names = ref_names(git_bin, repo)?;
    let commit = GitCommit {
        hash: fields[0].to_string(),
        short_hash: fields[1].to_string(),
        parents: parents.clone(),
        author: fields[3].to_string(),
        email: fields[4].to_string(),
        timestamp: fields[5].parse().unwrap_or(0),
        subject: fields[6].to_string(),
        refs: classify_decorations(fields[7], &names),
    };

    let base = parents.first().cloned();
    let (name_status, numstat) = match &base {
        Some(parent) => (
            git_exec::run_read_str(
                git_bin,
                repo,
                &["diff", "--name-status", "-M", "--no-color", parent, hash],
            )?,
            git_exec::run_read_str(
                git_bin,
                repo,
                &["diff", "--numstat", "-M", "--no-color", parent, hash],
            )?,
        ),
        None => (
            git_exec::run_read_str(
                git_bin,
                repo,
                &[
                    "show",
                    "--name-status",
                    "--format=",
                    "--root",
                    "--no-color",
                    hash,
                ],
            )?,
            git_exec::run_read_str(
                git_bin,
                repo,
                &[
                    "show",
                    "--numstat",
                    "--format=",
                    "--root",
                    "--no-color",
                    hash,
                ],
            )?,
        ),
    };

    let mut stats: HashMap<String, (u32, u32, bool)> = HashMap::new();
    if numstat.status.success() {
        for line in git_exec::stdout(&numstat).lines() {
            let fields: Vec<&str> = line.splitn(3, '\t').collect();
            if fields.len() < 3 {
                continue;
            }
            let additions = fields[0].parse().unwrap_or(0);
            let deletions = fields[1].parse().unwrap_or(0);
            let binary = fields[0] == "-" || fields[1] == "-";
            let raw_path = fields[2];
            let path = if let Some((_, new)) = raw_path.rsplit_once(" => ") {
                new.trim_matches(|c| c == '{' || c == '}').to_string()
            } else {
                raw_path.to_string()
            };
            stats.insert(path, (additions, deletions, binary));
        }
    }

    let mut files = vec![];
    if name_status.status.success() {
        for line in git_exec::stdout(&name_status).lines() {
            let fields: Vec<&str> = line.split('\t').collect();
            if fields.len() < 2 {
                continue;
            }
            let status = fields[0].chars().next().unwrap_or('?').to_string();
            let (old_path, path) = if matches!(status.as_str(), "R" | "C") && fields.len() >= 3 {
                (Some(fields[1].to_string()), fields[2].to_string())
            } else {
                (None, fields[1].to_string())
            };
            let (additions, deletions, binary) = stats.get(&path).copied().unwrap_or((0, 0, false));
            files.push(CommitFile {
                path,
                old_path,
                status,
                additions,
                deletions,
                binary,
            });
        }
    }
    files.sort_by_key(|a| a.path.to_lowercase());

    Ok(CommitDetail {
        commit,
        body,
        files,
        is_merge: parents.len() > 1,
    })
}

fn limit_patch(value: String) -> (String, bool) {
    if value.len() <= MAX_PATCH {
        return (value, false);
    }
    let mut end = MAX_PATCH;
    while end > 0 && !value.is_char_boundary(end) {
        end -= 1;
    }
    (
        format!(
            "{}\n… diff truncated at {} bytes …\n",
            &value[..end],
            MAX_PATCH
        ),
        true,
    )
}

fn untracked_diff(repo: &Path, file: &Path) -> AppResult<DiffResult> {
    let full_path = repo.join(file);
    let metadata = fs::metadata(&full_path)
        .map_err(|err| AppError::new("io_error", format!("Cannot read file: {err}")))?;
    if !metadata.is_file() {
        return Err(AppError::invalid_argument(
            "The selected path is not a file",
        ));
    }
    let mut handle = fs::File::open(&full_path)
        .map_err(|err| AppError::new("io_error", format!("Cannot read file: {err}")))?;
    let mut bytes = vec![];
    handle
        .by_ref()
        .take(MAX_UNTRACKED_BYTES)
        .read_to_end(&mut bytes)
        .map_err(|err| AppError::new("io_error", format!("Cannot read file: {err}")))?;
    let truncated = metadata.len() > MAX_UNTRACKED_BYTES;
    let file_display = display_path(file);
    if bytes.contains(&0) {
        return Ok(DiffResult {
            path: display_path(&canonical(repo)),
            file: Some(file_display),
            scope: "untracked".into(),
            patch: String::new(),
            binary: true,
            truncated,
        });
    }
    let content = String::from_utf8_lossy(&bytes);
    let lines = content.lines().count();
    let mut patch = String::new();
    patch.push_str(&format!(
        "diff --git a/{file_display} b/{file_display}\nnew file mode 100644\n--- /dev/null\n+++ b/{file_display}\n@@ -0,0 +1,{lines} @@\n"
    ));
    for line in content.lines() {
        patch.push('+');
        patch.push_str(line);
        patch.push('\n');
    }
    if content.ends_with('\n') || content.is_empty() {
        // No "No newline at end of file" marker needed.
    } else if !content.is_empty() {
        patch.push_str("\\ No newline at end of file\n");
    }
    let (patch, was_truncated) = limit_patch(patch);
    Ok(DiffResult {
        path: display_path(&canonical(repo)),
        file: Some(file_display),
        scope: "untracked".into(),
        patch,
        binary: false,
        truncated: truncated || was_truncated,
    })
}

pub fn diff(
    git_bin: &str,
    repo: &Path,
    scope: &str,
    target: Option<&str>,
    file: Option<&str>,
) -> AppResult<DiffResult> {
    let repo_display = display_path(&canonical(repo));
    let relative = file.map(sanitize_relative_file).transpose()?;
    let file_display = relative.as_ref().map(|p| display_path(p));

    if scope == "untracked" {
        let file = relative
            .as_deref()
            .ok_or_else(|| AppError::invalid_argument("An untracked file is required"))?;
        return untracked_diff(repo, file);
    }

    let mut args: Vec<String> = vec![
        "diff".into(),
        "--no-color".into(),
        "--no-ext-diff".into(),
        "--unified=3".into(),
    ];

    match scope {
        "working" => {}
        "staged" => args.push("--cached".into()),
        "commit" => {
            let hash = target.ok_or_else(|| AppError::invalid_argument("A commit is required"))?;
            if !is_safe_rev(hash) {
                return Err(AppError::invalid_argument("Invalid commit hash"));
            }
            let parents_output =
                git_exec::run_read_str(git_bin, repo, &["rev-list", "--parents", "-n", "1", hash])?;
            let parents_line = git_exec::stdout(&parents_output);
            let parents: Vec<&str> = parents_line.split_whitespace().collect();
            if parents.len() > 1 {
                args.push(parents[1].to_string());
                args.push(hash.to_string());
            } else {
                args = vec![
                    "show".into(),
                    "--no-color".into(),
                    "--no-ext-diff".into(),
                    "--unified=3".into(),
                    "--format=".into(),
                    "--root".into(),
                    hash.to_string(),
                ];
            }
        }
        other => {
            return Err(AppError::invalid_argument(format!(
                "Unsupported diff scope: {other}"
            )))
        }
    }

    if let Some(path) = &relative {
        args.push("--".into());
        args.push(path.to_string_lossy().into_owned());
    }

    let output = git_exec::run(git_bin, repo, args.iter().map(std::ffi::OsString::from))?;
    if !output.status.success() {
        return Err(AppError::new(
            "git_error",
            format!("git diff failed: {}", git_exec::stderr(&output)),
        ));
    }
    let raw = String::from_utf8_lossy(&output.stdout).into_owned();
    let binary = raw.contains("Binary files ") || raw.contains("GIT binary patch");
    let (patch, truncated) = limit_patch(raw);
    Ok(DiffResult {
        path: repo_display,
        file: file_display,
        scope: scope.to_string(),
        patch,
        binary,
        truncated,
    })
}

pub fn file_history(
    git_bin: &str,
    repo: &Path,
    file: &str,
    limit: u32,
) -> AppResult<Vec<GitCommit>> {
    let relative = sanitize_relative_file(file)?;
    let relative_arg = relative.to_string_lossy().into_owned();
    let limit = limit.clamp(1, 500).to_string();
    let format = "%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%s%x1e";
    let output = git_exec::run_read_str(
        git_bin,
        repo,
        &[
            "log",
            "--follow",
            "--no-color",
            "-n",
            &limit,
            &format!("--format={format}"),
            "--",
            &relative_arg,
        ],
    )?;
    if !output.status.success() {
        return Ok(vec![]);
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut commits = vec![];
    for raw in text.split('\x1e') {
        let raw = raw.trim_matches(|c| c == '\n' || c == '\r');
        if raw.is_empty() {
            continue;
        }
        let fields: Vec<&str> = raw.split('\x1f').collect();
        if fields.len() < 7 {
            continue;
        }
        commits.push(GitCommit {
            hash: fields[0].to_string(),
            short_hash: fields[1].to_string(),
            parents: fields[2].split_whitespace().map(str::to_string).collect(),
            author: fields[3].to_string(),
            email: fields[4].to_string(),
            timestamp: fields[5].parse().unwrap_or(0),
            subject: fields[6].to_string(),
            refs: vec![],
        });
    }
    Ok(commits)
}

pub fn stashes(git_bin: &str, repo: &Path) -> AppResult<Vec<StashEntry>> {
    let output = git_exec::run_read_str(
        git_bin,
        repo,
        &["stash", "list", "--format=%gd%x1f%H%x1f%ct%x1f%gs"],
    )?;
    if !output.status.success() {
        return Ok(vec![]);
    }
    let mut out = vec![];
    for line in git_exec::stdout(&output).lines() {
        let fields: Vec<&str> = line.splitn(4, '\x1f').collect();
        if fields.len() < 4 {
            continue;
        }
        let name = fields[0].to_string();
        let index = name
            .trim_start_matches("stash@{")
            .trim_end_matches('}')
            .parse()
            .unwrap_or(0);
        let message = fields[3].to_string();
        let branch = message
            .split_once(" on ")
            .and_then(|(_, rest)| rest.split_once(':'))
            .map(|(branch, _)| branch.trim().to_string())
            .filter(|value| !value.is_empty() && value != "(no branch)");
        out.push(StashEntry {
            index,
            name,
            message,
            branch,
            timestamp: fields[2].parse().unwrap_or(0),
            hash: fields[1].to_string(),
        });
    }
    out.sort_by_key(|entry| entry.index);
    Ok(out)
}

pub fn preflight_worktree(git_bin: &str, path: &Path) -> AppResult<WorktreePreflight> {
    let detection =
        detect_git(path).ok_or_else(|| AppError::not_a_repository(&display_path(path)))?;
    let common = detection
        .common_dir
        .clone()
        .ok_or_else(|| AppError::not_a_repository(&display_path(path)))?;
    let family = family_for_common(
        &common,
        &[ScannedEntry {
            path: path.to_path_buf(),
            detection: detection.clone(),
        }],
        now_ms(),
    );
    let worktree = family
        .worktrees
        .iter()
        .find(|entry| canonical(Path::new(&entry.path)) == canonical(path));
    let is_main = worktree.map(|entry| entry.is_main).unwrap_or(false);
    let locked = worktree
        .map(|entry| entry.locked)
        .unwrap_or(detection.locked);
    let prunable = worktree.map(|entry| entry.prunable).unwrap_or(false);

    let changes = changes(git_bin, path)?;
    let submodule_output =
        git_exec::run_read_str(git_bin, path, &["submodule", "status", "--recursive"]);
    let submodule_changes = submodule_output
        .map(|output| {
            output.status.success()
                && git_exec::stdout(&output).lines().any(|line| {
                    let first = line.chars().next().unwrap_or(' ');
                    first == '+' || first == 'U'
                })
        })
        .unwrap_or(false);

    let unpushed = changes.ahead;
    let mut blockers = vec![];
    let mut warnings = vec![];
    if is_main {
        blockers.push("This is the main worktree and cannot be removed".to_string());
    }
    if changes.staged > 0 || changes.unstaged > 0 || changes.untracked > 0 || changes.conflicts > 0
    {
        blockers.push(format!(
            "Uncommitted changes: {} staged, {} unstaged, {} untracked, {} conflicted",
            changes.staged, changes.unstaged, changes.untracked, changes.conflicts
        ));
    }
    if submodule_changes {
        blockers.push("Submodule working trees have changes".to_string());
    }
    if locked {
        warnings.push("Worktree is locked; it will be unlocked before removal".to_string());
    }
    if unpushed > 0 {
        warnings.push(format!(
            "{unpushed} unpushed commit(s) will remain in the repository"
        ));
    }
    if changes.upstream.is_none() && changes.branch.is_some() {
        warnings.push("No upstream branch is configured".to_string());
    }
    if changes.branch.is_none() {
        warnings.push("HEAD is detached".to_string());
    }
    if prunable {
        warnings.push("Worktree directory is missing; prune the metadata".to_string());
    }

    Ok(WorktreePreflight {
        path: display_path(&canonical(path)),
        branch: changes.branch.or_else(|| detection.branch.clone()),
        head: changes.head.or_else(|| detection.head.clone()),
        upstream: changes.upstream.clone(),
        is_main,
        locked,
        prunable,
        dirty: changes.staged > 0
            || changes.unstaged > 0
            || changes.untracked > 0
            || changes.conflicts > 0,
        staged: changes.staged,
        unstaged: changes.unstaged,
        untracked: changes.untracked,
        unpushed,
        submodule_changes,
        safe_to_remove: blockers.is_empty(),
        blockers,
        warnings,
    })
}

pub fn repo_from_common(common: &Path) -> PathBuf {
    if common
        .file_name()
        .map(|name| name == ".git")
        .unwrap_or(false)
    {
        common
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| common.to_path_buf())
    } else {
        common.to_path_buf()
    }
}
