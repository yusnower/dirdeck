use crate::error::{AppError, AppResult};
use crate::git::{canonical, detect_git, display_path};
use crate::git_exec::{self, first_line};
use crate::git_view;
use crate::models::{GitOperation, OperationResult};
use std::ffi::OsString;
use std::path::Path;
use std::process::Output;

struct Batch {
    ok: bool,
    stdout: String,
    stderr: String,
    message: String,
}

impl Batch {
    fn new() -> Self {
        Self {
            ok: true,
            stdout: String::new(),
            stderr: String::new(),
            message: String::new(),
        }
    }

    fn add(&mut self, output: &Output) {
        let stdout = git_exec::stdout(output);
        let stderr = git_exec::stderr(output);
        if !stdout.is_empty() {
            self.stdout.push_str(&stdout);
            if !self.stdout.ends_with('\n') {
                self.stdout.push('\n');
            }
        }
        if !stderr.is_empty() {
            self.stderr.push_str(&stderr);
            if !self.stderr.ends_with('\n') {
                self.stderr.push('\n');
            }
        }
        if output.status.success() {
            if self.message.is_empty() {
                self.message = if stdout.trim().is_empty() {
                    String::new()
                } else {
                    first_line(&stdout)
                };
            }
        } else {
            self.ok = false;
            if self.message.is_empty() || !stderr.trim().is_empty() {
                self.message = first_line(&stderr);
            }
        }
    }

    fn fail(&mut self, message: impl Into<String>) {
        self.ok = false;
        self.message = message.into();
    }

    fn finish(self, kind: &str, target: Option<String>) -> OperationResult {
        OperationResult {
            ok: self.ok,
            kind: kind.to_string(),
            message: if self.message.is_empty() {
                if self.ok {
                    "Done".into()
                } else {
                    "Git command failed".into()
                }
            } else {
                self.message
            },
            stdout: self.stdout,
            stderr: self.stderr,
            target,
        }
    }
}

fn single(kind: &str, target: Option<String>, output: &Output) -> OperationResult {
    let mut batch = Batch::new();
    batch.add(output);
    batch.finish(kind, target)
}

fn validate_branch(git_bin: &str, repo: &Path, name: &str) -> AppResult<()> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::new(
            "invalid_argument",
            "Branch name cannot be empty",
        ));
    }
    // `check-ref-format --branch` happens to reject leading dashes, but that
    // is an implementation detail of the ref checker: reject them explicitly
    // so a branch name can never be parsed as an option by git.
    reject_option(name, "branch name")?;
    let output = git_exec::run_str(git_bin, repo, &["check-ref-format", "--branch", name])?;
    if !output.status.success() {
        return Err(AppError::new(
            "invalid_argument",
            format!("Invalid branch name: {name}"),
        ));
    }
    Ok(())
}

fn reject_option(value: &str, label: &str) -> AppResult<()> {
    if value.starts_with('-') {
        return Err(AppError::new(
            "invalid_argument",
            format!("Invalid {label}: {value}"),
        ));
    }
    Ok(())
}

fn validate_tag(git_bin: &str, repo: &Path, name: &str) -> AppResult<()> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::new(
            "invalid_argument",
            "Tag name cannot be empty",
        ));
    }
    // `check-ref-format refs/tags/<name>` only validates the *ref* and
    // accepts names such as `-d` or `--foo`, which git would then parse as
    // options of `git tag`. Reject them explicitly, exactly like the remote
    // / start-point / base arguments do.
    reject_option(name, "tag name")?;
    let full = format!("refs/tags/{name}");
    let output = git_exec::run_str(git_bin, repo, &["check-ref-format", &full])?;
    if !output.status.success() {
        return Err(AppError::new(
            "invalid_argument",
            format!("Invalid tag name: {name}"),
        ));
    }
    Ok(())
}

fn ref_exists(git_bin: &str, repo: &Path, reference: &str) -> AppResult<bool> {
    let output = git_exec::run_str(
        git_bin,
        repo,
        &["show-ref", "--verify", "--quiet", reference],
    )?;
    Ok(output.status.success())
}

fn upstream_remote(git_bin: &str, repo: &Path) -> Option<String> {
    let output = git_exec::run_str(
        git_bin,
        repo,
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
    )
    .ok()?;
    if !output.status.success() {
        return None;
    }
    let value = git_exec::stdout(&output);
    value
        .trim()
        .split_once('/')
        .map(|(remote, _)| remote.to_string())
        .filter(|remote| !remote.is_empty())
}

fn has_head(git_bin: &str, repo: &Path) -> AppResult<bool> {
    let output = git_exec::run_str(git_bin, repo, &["rev-parse", "--verify", "--quiet", "HEAD"])?;
    Ok(output.status.success())
}

fn current_branch(git_bin: &str, repo: &Path) -> AppResult<Option<String>> {
    let output = git_exec::run_str(
        git_bin,
        repo,
        &["symbolic-ref", "--quiet", "--short", "HEAD"],
    )?;
    if output.status.success() {
        let value = git_exec::stdout(&output).trim().to_string();
        if value.is_empty() {
            Ok(None)
        } else {
            Ok(Some(value))
        }
    } else {
        Ok(None)
    }
}

fn with_paths(args: &mut Vec<OsString>, paths: &[String]) {
    args.push("--".into());
    for path in paths {
        args.push(OsString::from(path));
    }
}

fn repo_target(repo: &str) -> Option<String> {
    Some(display_path(&canonical(Path::new(repo))))
}

pub fn execute(git_bin: &str, operation: &GitOperation) -> AppResult<OperationResult> {
    match operation {
        GitOperation::Stage { repo, paths } => {
            let repo_path = Path::new(repo);
            let mut args: Vec<OsString> = vec!["add".into()];
            if paths.is_empty() {
                args.push("--all".into());
            } else {
                with_paths(&mut args, paths);
            }
            let output = git_exec::run(git_bin, repo_path, args)?;
            Ok(single("stage", repo_target(repo), &output))
        }
        GitOperation::Unstage { repo, paths } => {
            let repo_path = Path::new(repo);
            let mut args: Vec<OsString> = vec!["restore".into(), "--staged".into()];
            if !paths.is_empty() {
                with_paths(&mut args, paths);
            }
            let output = git_exec::run(git_bin, repo_path, args)?;
            if output.status.success() {
                return Ok(single("unstage", repo_target(repo), &output));
            }
            // Unborn branch / older edge case: fall back to reset or cached removal.
            let head_exists = has_head(git_bin, repo_path)?;
            let fallback = if head_exists {
                let mut args: Vec<OsString> = vec!["reset".into(), "-q".into(), "HEAD".into()];
                if !paths.is_empty() {
                    with_paths(&mut args, paths);
                }
                git_exec::run(git_bin, repo_path, args)?
            } else {
                let mut args: Vec<OsString> = vec![
                    "rm".into(),
                    "-r".into(),
                    "--cached".into(),
                    "--ignore-unmatch".into(),
                ];
                if !paths.is_empty() {
                    with_paths(&mut args, paths);
                } else {
                    args.push(".".into());
                }
                git_exec::run(git_bin, repo_path, args)?
            };
            Ok(single("unstage", repo_target(repo), &fallback))
        }
        GitOperation::Discard {
            repo,
            paths,
            untracked,
        } => {
            let repo_path = Path::new(repo);
            let mut batch = Batch::new();
            if !paths.is_empty() {
                let mut args: Vec<OsString> =
                    vec!["restore".into(), "--staged".into(), "--worktree".into()];
                with_paths(&mut args, paths);
                let output = git_exec::run(git_bin, repo_path, args)?;
                if !output.status.success() {
                    let mut fallback: Vec<OsString> = vec!["checkout".into(), "--".into()];
                    for path in paths {
                        fallback.push(OsString::from(path));
                    }
                    let checkout = git_exec::run(git_bin, repo_path, fallback)?;
                    batch.add(&checkout);
                } else {
                    batch.add(&output);
                }
            }
            for path in untracked {
                let target = repo_path.join(path);
                if target.exists() {
                    if let Err(err) = trash::delete(&target) {
                        batch.fail(format!("Could not move {path} to Trash: {err}"));
                    } else if batch.message.is_empty() {
                        batch.message = format!("Moved {path} to Trash");
                    }
                }
            }
            if batch.ok && batch.message.is_empty() {
                batch.message = "Discarded changes".into();
            }
            Ok(batch.finish("discard", repo_target(repo)))
        }
        GitOperation::Commit {
            repo,
            message,
            amend,
        } => {
            let repo_path = Path::new(repo);
            let message = message.trim();
            if message.is_empty() && !amend {
                return Err(AppError::invalid_argument("Commit message cannot be empty"));
            }
            let mut args: Vec<OsString> = vec!["commit".into()];
            if *amend {
                args.push("--amend".into());
            }
            if message.is_empty() {
                args.push("--no-edit".into());
            } else {
                args.push("-m".into());
                args.push(OsString::from(message));
            }
            let output = git_exec::run(git_bin, repo_path, args)?;
            Ok(single("commit", repo_target(repo), &output))
        }
        GitOperation::Fetch { repo, all, remote } => {
            let mut args: Vec<OsString> = vec!["fetch".into(), "--prune".into()];
            if *all {
                args.push("--all".into());
            } else if let Some(remote) = remote.as_deref().filter(|value| !value.trim().is_empty())
            {
                reject_option(remote, "remote")?;
                args.push(OsString::from(remote));
            }
            let output = git_exec::run(git_bin, Path::new(repo), args)?;
            Ok(single("fetch", repo_target(repo), &output))
        }
        GitOperation::Pull { repo, ff_only } => {
            let mut args: Vec<OsString> = vec!["pull".into()];
            if *ff_only {
                args.push("--ff-only".into());
            }
            let output = git_exec::run(git_bin, Path::new(repo), args)?;
            Ok(single("pull", repo_target(repo), &output))
        }
        GitOperation::Push {
            repo,
            remote,
            branch,
            set_upstream,
        } => {
            let repo_path = Path::new(repo);
            let branch = if branch.is_some() {
                branch.clone()
            } else if *set_upstream {
                current_branch(git_bin, repo_path)?
            } else {
                None
            };
            if let Some(branch) = branch.as_deref() {
                validate_branch(git_bin, repo_path, branch)?;
            }
            if let Some(remote) = remote.as_deref() {
                reject_option(remote, "remote")?;
            }
            let mut args: Vec<OsString> = vec!["push".into()];
            if *set_upstream {
                args.push("--set-upstream".into());
            }
            let remote = if *set_upstream && remote.is_none() {
                Some("origin".to_string())
            } else if remote.is_none() && branch.is_some() {
                upstream_remote(git_bin, repo_path).or_else(|| Some("origin".to_string()))
            } else {
                remote.clone()
            };
            if let Some(remote) = remote {
                args.push(OsString::from(remote));
            }
            if let Some(branch) = branch {
                args.push(OsString::from(branch));
            }
            let output = git_exec::run(git_bin, repo_path, args)?;
            Ok(single("push", repo_target(repo), &output))
        }
        GitOperation::CreateBranch {
            repo,
            name,
            start_point,
            checkout,
        } => {
            let repo_path = Path::new(repo);
            validate_branch(git_bin, repo_path, name)?;
            let mut args: Vec<OsString> = if *checkout {
                vec!["switch".into(), "-c".into(), OsString::from(name)]
            } else {
                vec!["branch".into(), OsString::from(name)]
            };
            if let Some(start) = start_point
                .as_deref()
                .filter(|value| !value.trim().is_empty())
            {
                reject_option(start, "start point")?;
                args.push(OsString::from(start));
            }
            let output = git_exec::run(git_bin, repo_path, args)?;
            Ok(single("create_branch", repo_target(repo), &output))
        }
        GitOperation::SwitchBranch { repo, name } => {
            let repo_path = Path::new(repo);
            validate_branch(git_bin, repo_path, name)?;
            let local = format!("refs/heads/{name}");
            if ref_exists(git_bin, repo_path, &local)? {
                let output = git_exec::run_str(git_bin, repo_path, &["switch", name])?;
                return Ok(single("switch_branch", repo_target(repo), &output));
            }
            let remote = format!("refs/remotes/{name}");
            if ref_exists(git_bin, repo_path, &remote)? {
                let short = name.split_once('/').map(|(_, rest)| rest).unwrap_or(name);
                if ref_exists(git_bin, repo_path, &format!("refs/heads/{short}"))? {
                    let output = git_exec::run_str(git_bin, repo_path, &["switch", short])?;
                    return Ok(single("switch_branch", repo_target(repo), &output));
                }
                let output = git_exec::run_str(
                    git_bin,
                    repo_path,
                    &["switch", "-c", short, "--track", name],
                )?;
                return Ok(single("switch_branch", repo_target(repo), &output));
            }
            Err(AppError::new(
                "branch_not_found",
                format!("Branch does not exist: {name}"),
            ))
        }
        GitOperation::DeleteBranch { repo, name, force } => {
            let repo_path = Path::new(repo);
            validate_branch(git_bin, repo_path, name)?;
            let flag = if *force { "-D" } else { "-d" };
            let output = git_exec::run_str(git_bin, repo_path, &["branch", flag, name])?;
            Ok(single("delete_branch", repo_target(repo), &output))
        }
        GitOperation::CreateTag {
            repo,
            name,
            message,
            target,
        } => {
            let repo_path = Path::new(repo);
            validate_tag(git_bin, repo_path, name)?;
            let mut args: Vec<OsString> = vec!["tag".into()];
            if let Some(message) = message.as_deref().filter(|value| !value.trim().is_empty()) {
                args.push("-a".into());
                args.push(OsString::from(name));
                args.push("-m".into());
                args.push(OsString::from(message));
            } else {
                args.push(OsString::from(name));
            }
            if let Some(target) = target.as_deref().filter(|value| !value.trim().is_empty()) {
                reject_option(target, "tag target")?;
                args.push(OsString::from(target));
            }
            let output = git_exec::run(git_bin, repo_path, args)?;
            Ok(single("create_tag", repo_target(repo), &output))
        }
        GitOperation::DeleteTag { repo, name } => {
            let repo_path = Path::new(repo);
            validate_tag(git_bin, repo_path, name)?;
            let output = git_exec::run_str(git_bin, repo_path, &["tag", "-d", name])?;
            Ok(single("delete_tag", repo_target(repo), &output))
        }
        GitOperation::StashPush {
            repo,
            message,
            include_untracked,
        } => {
            let mut args: Vec<OsString> = vec!["stash".into(), "push".into()];
            if *include_untracked {
                args.push("-u".into());
            }
            if let Some(message) = message.as_deref().filter(|value| !value.trim().is_empty()) {
                args.push("-m".into());
                args.push(OsString::from(message));
            }
            let output = git_exec::run(git_bin, Path::new(repo), args)?;
            Ok(single("stash_push", repo_target(repo), &output))
        }
        GitOperation::StashApply { repo, index, pop } => {
            let stash = format!("stash@{{{index}}}");
            let action = if *pop { "pop" } else { "apply" };
            let output = git_exec::run_str(git_bin, Path::new(repo), &["stash", action, &stash])?;
            Ok(single("stash_apply", repo_target(repo), &output))
        }
        GitOperation::StashDrop { repo, index } => {
            let stash = format!("stash@{{{index}}}");
            let output = git_exec::run_str(git_bin, Path::new(repo), &["stash", "drop", &stash])?;
            Ok(single("stash_drop", repo_target(repo), &output))
        }
        GitOperation::CreateWorktree {
            repo,
            path,
            branch,
            create_branch,
            base,
        } => {
            let repo_path = Path::new(repo);
            validate_branch(git_bin, repo_path, branch)?;
            if !*create_branch && !ref_exists(git_bin, repo_path, &format!("refs/heads/{branch}"))?
            {
                return Err(AppError::new(
                    "branch_not_found",
                    format!("Branch does not exist: {branch}"),
                ));
            }
            let mut args: Vec<OsString> = vec!["worktree".into(), "add".into()];
            if *create_branch {
                args.push("-b".into());
                args.push(OsString::from(branch));
            }
            args.push(OsString::from(path));
            if *create_branch {
                let base = base
                    .as_deref()
                    .filter(|value| !value.trim().is_empty())
                    .unwrap_or("HEAD");
                reject_option(base, "base revision")?;
                args.push(OsString::from(base));
            } else {
                args.push(OsString::from(branch));
            }
            let output = git_exec::run(git_bin, repo_path, args)?;
            Ok(single("create_worktree", Some(path.clone()), &output))
        }
        GitOperation::RemoveWorktree { path, force } => {
            let worktree = Path::new(path);
            let preflight = git_view::preflight_worktree(git_bin, worktree)?;
            if preflight.is_main {
                return Ok(OperationResult {
                    ok: false,
                    kind: "remove_worktree".into(),
                    message: "The main worktree cannot be removed".into(),
                    stdout: String::new(),
                    stderr: String::new(),
                    target: Some(path.clone()),
                });
            }
            if !*force && !preflight.safe_to_remove {
                return Ok(OperationResult {
                    ok: false,
                    kind: "remove_worktree".into(),
                    message: preflight.blockers_message(),
                    stdout: String::new(),
                    stderr: String::new(),
                    target: Some(path.clone()),
                });
            }
            let detection = detect_git(worktree)
                .ok_or_else(|| AppError::not_a_repository(&display_path(worktree)))?;
            let common = detection
                .common_dir
                .clone()
                .ok_or_else(|| AppError::not_a_repository(&display_path(worktree)))?;
            let repo = git_view::repo_from_common(&common);
            if preflight.locked {
                let unlock = git_exec::run_str(git_bin, &repo, &["worktree", "unlock", path])?;
                if !unlock.status.success() {
                    return Ok(single("remove_worktree", Some(path.clone()), &unlock));
                }
            }
            if *force {
                let output =
                    git_exec::run_str(git_bin, &repo, &["worktree", "remove", "--force", path])?;
                return Ok(single("remove_worktree", Some(path.clone()), &output));
            }

            // Use Git's own worktree removal so the checkout and the
            // administrative metadata under .git/worktrees stay in sync.
            let output = git_exec::run_str(git_bin, &repo, &["worktree", "remove", path])?;
            Ok(single("remove_worktree", Some(path.clone()), &output))
        }
        GitOperation::LockWorktree { path, reason } => {
            let mut args: Vec<OsString> = vec!["worktree".into(), "lock".into()];
            if let Some(reason) = reason.as_deref().filter(|value| !value.trim().is_empty()) {
                args.push("--reason".into());
                args.push(OsString::from(reason));
            }
            args.push(OsString::from(path));
            let output = git_exec::run(git_bin, Path::new(path), args)?;
            Ok(single("lock_worktree", Some(path.clone()), &output))
        }
        GitOperation::UnlockWorktree { path } => {
            let output =
                git_exec::run_str(git_bin, Path::new(path), &["worktree", "unlock", path])?;
            Ok(single("unlock_worktree", Some(path.clone()), &output))
        }
        GitOperation::PruneWorktrees { repo } => {
            let common = Path::new(repo);
            let repo_path = git_view::repo_from_common(common);
            let output =
                git_exec::run_str(git_bin, &repo_path, &["worktree", "prune", "--verbose"])?;
            Ok(single("prune_worktrees", repo_target(repo), &output))
        }
        GitOperation::RepairWorktrees { path } => {
            let detection =
                detect_git(Path::new(path)).ok_or_else(|| AppError::not_a_repository(path))?;
            let common = detection
                .common_dir
                .ok_or_else(|| AppError::not_a_repository(path))?;
            let repo = git_view::repo_from_common(&common);
            let output = git_exec::run_str(git_bin, &repo, &["worktree", "repair", path])?;
            Ok(single("repair_worktrees", Some(path.clone()), &output))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git_view;
    use std::fs;
    use std::process::Command;

    fn git(cwd: &Path, args: &[&str]) -> String {
        let output = Command::new("git")
            .current_dir(cwd)
            .args([
                "-c",
                "user.name=DirDeck Test",
                "-c",
                "user.email=test@example.com",
            ])
            .args(args)
            .output()
            .expect("run git");
        assert!(
            output.status.success(),
            "git {:?} failed: {}",
            args,
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8_lossy(&output.stdout).into_owned()
    }

    fn init_repo(temp: &tempfile::TempDir) -> std::path::PathBuf {
        let repo = temp.path().join("repo");
        fs::create_dir_all(&repo).unwrap();
        git(&repo, &["init", "-b", "main"]);
        git(&repo, &["config", "--local", "user.name", "DirDeck Test"]);
        git(
            &repo,
            &["config", "--local", "user.email", "dirdeck@example.invalid"],
        );
        fs::write(repo.join("README.md"), "hello\n").unwrap();
        git(&repo, &["add", "."]);
        git(&repo, &["commit", "-m", "initial"]);
        repo
    }

    fn run(_repo: &Path, operation: GitOperation) -> OperationResult {
        execute("git", &operation).expect("operation")
    }

    #[test]
    fn operation_json_shape_matches_frontend() {
        let stage: GitOperation = serde_json::from_str(
            r#"{"kind":"stage","payload":{"repo":"/tmp/repo","paths":["a.txt"]}}"#,
        )
        .unwrap();
        match stage {
            GitOperation::Stage { repo, paths } => {
                assert_eq!(repo, "/tmp/repo");
                assert_eq!(paths, vec!["a.txt".to_string()]);
            }
            _ => panic!("unexpected operation"),
        }

        let create: GitOperation = serde_json::from_str(
            r#"{"kind":"create_worktree","payload":{"repo":"/tmp/repo","path":"/tmp/wt","branch":"feature","createBranch":true,"base":"main"}}"#,
        )
        .unwrap();
        match create {
            GitOperation::CreateWorktree {
                create_branch,
                base,
                ..
            } => {
                assert!(create_branch);
                assert_eq!(base.as_deref(), Some("main"));
            }
            _ => panic!("unexpected operation"),
        }

        let push: GitOperation = serde_json::from_str(
            r#"{"kind":"push","payload":{"repo":"/tmp/repo","remote":"origin","branch":"main","setUpstream":true}}"#,
        )
        .unwrap();
        match push {
            GitOperation::Push { set_upstream, .. } => assert!(set_upstream),
            _ => panic!("unexpected operation"),
        }
    }

    #[test]
    fn changes_parse_and_stage_commit_flow() {
        let temp = tempfile::tempdir().unwrap();
        let repo = init_repo(&temp);
        fs::write(repo.join("README.md"), "hello\nchanged\n").unwrap();
        fs::write(repo.join("new.txt"), "new\n").unwrap();
        fs::write(repo.join("staged.txt"), "staged\n").unwrap();
        git(&repo, &["add", "staged.txt"]);

        let summary = git_view::changes("git", &repo).unwrap();
        assert_eq!(summary.staged, 1);
        assert_eq!(summary.unstaged, 1);
        assert_eq!(summary.untracked, 1);
        assert!(summary
            .files
            .iter()
            .any(|f| f.path == "new.txt" && f.untracked));

        let staged = run(
            &repo,
            GitOperation::Stage {
                repo: repo.to_string_lossy().into_owned(),
                paths: vec![],
            },
        );
        assert!(staged.ok, "{}", staged.message);
        let summary = git_view::changes("git", &repo).unwrap();
        assert_eq!(summary.staged, 3);
        assert_eq!(summary.untracked, 0);

        let commit = run(
            &repo,
            GitOperation::Commit {
                repo: repo.to_string_lossy().into_owned(),
                message: "second commit".into(),
                amend: false,
            },
        );
        assert!(commit.ok, "{}", commit.message);
        let summary = git_view::changes("git", &repo).unwrap();
        assert_eq!(summary.files.len(), 0);
        let log = git_view::log("git", &repo, 10, 0, false).unwrap();
        assert_eq!(log.len(), 2);
        assert_eq!(log[0].subject, "second commit");

        let detail = git_view::commit_detail("git", &repo, &log[0].hash).unwrap();
        assert!(detail.files.iter().any(|file| file.path == "new.txt"));
        assert!(!detail.files.is_empty());
    }

    #[test]
    fn diff_and_refs_and_tags() {
        let temp = tempfile::tempdir().unwrap();
        let repo = init_repo(&temp);
        fs::write(repo.join("README.md"), "hello\nchanged\n").unwrap();

        let diff = git_view::diff("git", &repo, "working", None, Some("README.md")).unwrap();
        assert!(diff.patch.contains("+changed"));
        git(&repo, &["add", "README.md"]);
        let staged = git_view::diff("git", &repo, "staged", None, Some("README.md")).unwrap();
        assert!(staged.patch.contains("+changed"));

        let created = run(
            &repo,
            GitOperation::CreateBranch {
                repo: repo.to_string_lossy().into_owned(),
                name: "feature/test".into(),
                start_point: None,
                checkout: true,
            },
        );
        assert!(created.ok, "{}", created.message);
        let refs = git_view::refs("git", &repo).unwrap();
        assert_eq!(refs.current.as_deref(), Some("feature/test"));

        let tag = run(
            &repo,
            GitOperation::CreateTag {
                repo: repo.to_string_lossy().into_owned(),
                name: "v1.0".into(),
                message: Some("release".into()),
                target: None,
            },
        );
        assert!(tag.ok, "{}", tag.message);
        let refs = git_view::refs("git", &repo).unwrap();
        assert!(refs.tags.iter().any(|tag| tag.name == "v1.0"));
    }

    #[test]
    fn push_to_local_remote() {
        let temp = tempfile::tempdir().unwrap();
        let repo = init_repo(&temp);
        let remote = temp.path().join("remote.git");
        git(
            temp.path(),
            &["init", "--bare", remote.to_string_lossy().as_ref()],
        );
        git(
            &repo,
            &["remote", "add", "origin", remote.to_string_lossy().as_ref()],
        );

        let pushed = run(
            &repo,
            GitOperation::Push {
                repo: repo.to_string_lossy().into_owned(),
                remote: Some("origin".into()),
                branch: Some("main".into()),
                set_upstream: true,
            },
        );
        assert!(pushed.ok, "{}", pushed.message);
        let refs = git(&remote, &["show-ref", "--heads"]);
        assert!(refs.contains("refs/heads/main"));
    }

    #[test]
    fn stash_flow() {
        let temp = tempfile::tempdir().unwrap();
        let repo = init_repo(&temp);
        fs::write(repo.join("README.md"), "hello\nstashed\n").unwrap();
        let pushed = run(
            &repo,
            GitOperation::StashPush {
                repo: repo.to_string_lossy().into_owned(),
                message: Some("test stash".into()),
                include_untracked: false,
            },
        );
        assert!(pushed.ok, "{}", pushed.message);
        let stashes = git_view::stashes("git", &repo).unwrap();
        assert_eq!(stashes.len(), 1);
        let dropped = run(
            &repo,
            GitOperation::StashDrop {
                repo: repo.to_string_lossy().into_owned(),
                index: 0,
            },
        );
        assert!(dropped.ok, "{}", dropped.message);
        assert!(git_view::stashes("git", &repo).unwrap().is_empty());
    }

    #[test]
    fn worktree_create_lock_preflight_remove() {
        let temp = tempfile::tempdir().unwrap();
        let repo = init_repo(&temp);
        let worktree = temp.path().join("linked");
        let created = run(
            &repo,
            GitOperation::CreateWorktree {
                repo: repo.to_string_lossy().into_owned(),
                path: worktree.to_string_lossy().into_owned(),
                branch: "wt-test".into(),
                create_branch: true,
                base: None,
            },
        );
        assert!(created.ok, "{}", created.message);
        assert!(worktree.join(".git").exists());

        let preflight = git_view::preflight_worktree("git", &worktree).unwrap();
        assert!(!preflight.is_main);
        assert!(preflight.safe_to_remove, "{:?}", preflight.blockers);

        let locked = run(
            &worktree,
            GitOperation::LockWorktree {
                path: worktree.to_string_lossy().into_owned(),
                reason: Some("test".into()),
            },
        );
        assert!(locked.ok, "{}", locked.message);
        let preflight = git_view::preflight_worktree("git", &worktree).unwrap();
        assert!(preflight.locked);
        assert!(preflight.safe_to_remove, "{:?}", preflight.blockers);
        let serialized = serde_json::to_value(&preflight).unwrap();
        assert!(serialized["warnings"]
            .as_array()
            .unwrap()
            .contains(&serde_json::json!({"kind": "locked"})));

        let removed = run(
            &worktree,
            GitOperation::RemoveWorktree {
                path: worktree.to_string_lossy().into_owned(),
                force: false,
            },
        );
        assert!(removed.ok, "{}", removed.message);
        assert!(!worktree.exists());
    }

    #[test]
    fn tag_names_reject_option_injection() {
        let temp = tempfile::tempdir().unwrap();
        let repo = init_repo(&temp);
        let repo_path = repo.to_string_lossy().into_owned();

        for name in ["-d", "--foo", "--upload-pack=x"] {
            // `check-ref-format refs/tags/<name>` accepts these, so the
            // explicit check has to reject them.
            let error = validate_tag("git", &repo, name).expect_err("tag name must be rejected");
            assert_eq!(error.code, "invalid_argument", "{name}");

            let error = execute(
                "git",
                &GitOperation::CreateTag {
                    repo: repo_path.clone(),
                    name: name.into(),
                    message: Some("release".into()),
                    target: None,
                },
            )
            .expect_err("tag creation must be rejected");
            assert_eq!(error.code, "invalid_argument", "{name}");

            let error = execute(
                "git",
                &GitOperation::DeleteTag {
                    repo: repo_path.clone(),
                    name: name.into(),
                },
            )
            .expect_err("tag deletion must be rejected");
            assert_eq!(error.code, "invalid_argument", "{name}");
        }

        for name in ["-d", "--foo"] {
            let error =
                validate_branch("git", &repo, name).expect_err("branch name must be rejected");
            assert_eq!(error.code, "invalid_argument", "{name}");
        }

        // A regular tag still works.
        let created = run(
            &repo,
            GitOperation::CreateTag {
                repo: repo_path,
                name: "v1.0".into(),
                message: None,
                target: None,
            },
        );
        assert!(created.ok, "{}", created.message);
    }
}
