use crate::error::{AppError, AppResult};
use std::ffi::OsString;
use std::io::Read;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Command, ExitStatus, Output, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender};
use std::time::{Duration, Instant};

/// Hard cap for a single git output stream (stdout or stderr).
///
/// The cap is enforced *while* the stream is read, not after the child has
/// been captured: `git diff` on a large binary or `git status` in a repository
/// with a million files would otherwise be buffered completely in memory and
/// kill the process (the release profile uses `panic = "abort"`, so there is
/// no error dialog — the app just disappears).
const MAX_CAPTURE: usize = 4 * 1024 * 1024;

/// Wall-clock budget for a git invocation that may talk to a remote.
///
/// `push` / `fetch` block forever when ssh waits for a host-key confirmation
/// (`GIT_TERMINAL_PROMPT=0` only disables the *git* credential prompt). A
/// child that never exits occupies one of Tauri's blocking threads until the
/// whole command surface stalls, so every child gets a deadline and is killed
/// and reaped when it expires.
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(120);

/// Budget for read-only queries. They answer in milliseconds on a healthy
/// repository, so a stuck one is a symptom, not something to wait for.
const READ_TIMEOUT: Duration = Duration::from_secs(30);

/// How often the parent polls the child while it runs.
const POLL_INTERVAL: Duration = Duration::from_millis(10);

/// How long the parent waits for the pipes to reach EOF after the child
/// exited. Bounded because a grandchild (ssh) may still hold the pipe open.
const DRAIN_GRACE: Duration = Duration::from_secs(2);

/// Number of chunks buffered between a reader thread and the parent.
const STREAM_QUEUE: usize = 4;

/// Messages a reader thread forwards for one child pipe.
enum StreamMsg {
    Data(Vec<u8>),
    /// The stream produced more bytes than the cap allows.
    Overflow,
    /// The pipe reached EOF; no more data will follow.
    Closed,
}

/// Result of waiting for the child process.
enum ChildExit {
    Finished(ExitStatus),
    /// The child was stopped and the caller has to be told why.
    Failed(AppError),
}

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn command(git_bin: &str, cwd: &Path) -> Command {
    let mut command = Command::new(git_bin);
    // This runner captures output and never accepts terminal input. The
    // interactive terminal starts its shell separately through a PTY.
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);

    command
        .current_dir(cwd)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .env("LANG", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command
}

fn spawn_error(err: std::io::Error) -> AppError {
    AppError::new(
        if err.kind() == std::io::ErrorKind::NotFound {
            "git_not_found"
        } else {
            "io_error"
        },
        format!("Failed to run Git: {err}"),
    )
}

/// Human readable deadline for error messages.
fn format_limit(limit: Duration) -> String {
    if limit.as_secs() > 0 {
        format!("{}s", limit.as_secs())
    } else {
        format!("{}ms", limit.as_millis())
    }
}

/// Forward one child pipe to the parent in chunks and stop as soon as
/// `limit` bytes have been forwarded.
///
/// Reading the pipe in a dedicated thread is what keeps the memory bounded:
/// the reader forwards at most `limit` bytes and then stops reading, so a
/// chatty child can never grow the process heap without bound. The parent
/// kills the child once it sees the overflow signal.
fn spawn_reader<R: Read + Send + 'static>(mut reader: R, limit: usize, tx: SyncSender<StreamMsg>) {
    std::thread::spawn(move || {
        let mut chunk = vec![0u8; 64 * 1024];
        let mut forwarded = 0usize;
        loop {
            match reader.read(&mut chunk) {
                Ok(0) => break,
                Ok(read) => {
                    if forwarded + read > limit {
                        let keep = limit.saturating_sub(forwarded);
                        if keep > 0 && tx.send(StreamMsg::Data(chunk[..keep].to_vec())).is_err() {
                            break;
                        }
                        let _ = tx.send(StreamMsg::Overflow);
                        break;
                    }
                    forwarded += read;
                    if tx.send(StreamMsg::Data(chunk[..read].to_vec())).is_err() {
                        break;
                    }
                }
                Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
        let _ = tx.send(StreamMsg::Closed);
    });
}

/// Collects one child pipe on the parent side.
struct Stream {
    rx: Receiver<StreamMsg>,
    buf: Vec<u8>,
    overflow: bool,
    closed: bool,
}

impl Stream {
    fn new(rx: Receiver<StreamMsg>) -> Self {
        Self {
            rx,
            buf: Vec::new(),
            overflow: false,
            closed: false,
        }
    }

    fn apply(&mut self, msg: StreamMsg) {
        match msg {
            StreamMsg::Data(bytes) => self.buf.extend_from_slice(&bytes),
            StreamMsg::Overflow => self.overflow = true,
            StreamMsg::Closed => self.closed = true,
        }
    }

    fn drain(&mut self) {
        while let Ok(msg) = self.rx.try_recv() {
            self.apply(msg);
        }
    }

    /// Wait (bounded) for the pipe to reach EOF so no output is lost.
    fn finish(&mut self, deadline: Instant) {
        while !self.closed {
            let now = Instant::now();
            if now >= deadline {
                break;
            }
            match self.rx.recv_timeout(deadline - now) {
                Ok(msg) => self.apply(msg),
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        self.drain();
    }
}

/// Run a git command and collect its output, killing the child when it
/// exceeds `limit` seconds or produces more than `MAX_CAPTURE` bytes on a
/// single stream.
///
/// The child is always reaped: on timeout it is killed and then waited on, so
/// no zombie is left behind and no blocking thread stays occupied.
pub fn run_with_timeout<I>(git_bin: &str, cwd: &Path, args: I, limit: Duration) -> AppResult<Output>
where
    I: IntoIterator<Item = OsString>,
{
    let mut command = command(git_bin, cwd);
    command
        .args(["-c", "core.quotepath=false", "-c", "color.ui=false"])
        .args(args);
    let mut child = command.spawn().map_err(spawn_error)?;

    let (stdout_tx, stdout_rx) = mpsc::sync_channel::<StreamMsg>(STREAM_QUEUE);
    let (stderr_tx, stderr_rx) = mpsc::sync_channel::<StreamMsg>(STREAM_QUEUE);
    if let Some(pipe) = child.stdout.take() {
        spawn_reader(pipe, MAX_CAPTURE, stdout_tx.clone());
    }
    if let Some(pipe) = child.stderr.take() {
        spawn_reader(pipe, MAX_CAPTURE, stderr_tx.clone());
    }
    drop(stdout_tx);
    drop(stderr_tx);

    let mut stdout_stream = Stream::new(stdout_rx);
    let mut stderr_stream = Stream::new(stderr_rx);
    let start = Instant::now();

    let exit = loop {
        stdout_stream.drain();
        stderr_stream.drain();
        if stdout_stream.overflow || stderr_stream.overflow {
            break ChildExit::Failed(AppError::new(
                "git_output_too_large",
                format!(
                    "Git produced more than {} MiB of output and was stopped",
                    MAX_CAPTURE / (1024 * 1024)
                ),
            ));
        }
        match child.try_wait() {
            Ok(Some(status)) => break ChildExit::Finished(status),
            Ok(None) => {}
            Err(err) => {
                return Err(AppError::new(
                    "io_error",
                    format!("Failed to wait for Git: {err}"),
                ))
            }
        }
        if start.elapsed() >= limit {
            break ChildExit::Failed(AppError::new(
                "git_timeout",
                format!("Git command timed out after {}", format_limit(limit)),
            ));
        }
        std::thread::sleep(POLL_INTERVAL);
    };

    let status = match exit {
        ChildExit::Finished(status) => status,
        ChildExit::Failed(error) => {
            // Kill and reap: a killed-but-unwaited child stays a zombie and
            // still occupies a slot in the process table.
            let _ = child.kill();
            child
                .wait()
                .map_err(|err| AppError::new("io_error", format!("Failed to reap Git: {err}")))?;
            // The partial output is dropped (the caller only receives the
            // error), so there is no reason to wait for the pipes to drain.
            return Err(error);
        }
    };

    // The child is gone; collect whatever is still buffered in the pipes.
    let deadline = Instant::now() + DRAIN_GRACE;
    stdout_stream.finish(deadline);
    stderr_stream.finish(deadline);

    Ok(Output {
        status,
        stdout: stdout_stream.buf,
        stderr: stderr_stream.buf,
    })
}

/// Run a git command with the default budget for commands that may reach a
/// remote.
pub fn run<I>(git_bin: &str, cwd: &Path, args: I) -> AppResult<Output>
where
    I: IntoIterator<Item = OsString>,
{
    run_with_timeout(git_bin, cwd, args, DEFAULT_TIMEOUT)
}

pub fn run_str(git_bin: &str, cwd: &Path, args: &[&str]) -> AppResult<Output> {
    run(git_bin, cwd, args.iter().map(OsString::from))
}

/// Read-only git query with a short budget.
///
/// Exposed for the read-only viewers (`git status`, `for-each-ref`, `log`,
/// `diff`); they must never keep the UI waiting on a stuck child.
#[allow(dead_code)]
pub fn run_read<I>(git_bin: &str, cwd: &Path, args: I) -> AppResult<Output>
where
    I: IntoIterator<Item = OsString>,
{
    run_with_timeout(git_bin, cwd, args, READ_TIMEOUT)
}

/// Read-only git query with a short budget, for a fixed argument list.
#[allow(dead_code)]
pub fn run_read_str(git_bin: &str, cwd: &Path, args: &[&str]) -> AppResult<Output> {
    run_read(git_bin, cwd, args.iter().map(OsString::from))
}

pub fn stdout(output: &Output) -> String {
    truncate(&String::from_utf8_lossy(&output.stdout), MAX_CAPTURE)
}

pub fn stderr(output: &Output) -> String {
    truncate(&String::from_utf8_lossy(&output.stderr), MAX_CAPTURE)
}

pub fn truncate(value: &str, max: usize) -> String {
    if value.len() <= max {
        return value.to_string();
    }
    let mut end = max;
    while end > 0 && !value.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n… output truncated …", &value[..end])
}
pub fn first_line(value: &str) -> String {
    value
        .lines()
        .find(|line| !line.trim().is_empty())
        .unwrap_or("")
        .trim()
        .to_string()
}

#[cfg(all(test, windows))]
mod windows_git_process_tests {
    use super::*;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetConsoleWindow() -> *mut std::ffi::c_void;
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn IsWindowVisible(window: *mut std::ffi::c_void) -> i32;
    }

    #[test]
    #[ignore = "started as a subprocess by background_process_has_no_visible_console"]
    fn console_probe() {
        let window = unsafe { GetConsoleWindow() };
        assert!(window.is_null() || unsafe { IsWindowVisible(window) } == 0);
    }

    #[test]
    fn background_process_has_no_visible_console() {
        let exe = std::env::current_exe().unwrap();
        let probe = command(exe.to_str().unwrap(), Path::new("."))
            .args([
                "--ignored",
                "--exact",
                "git_exec::windows_git_process_tests::console_probe",
            ])
            .output()
            .unwrap();
        let output = stdout(&probe);
        assert!(probe.status.success(), "{output}\n{}", stderr(&probe));
        assert!(output.contains("1 passed"), "{output}");
    }

    #[test]
    fn background_git_still_returns_output() {
        let output = run_read_str("git", Path::new("."), &["--version"]).unwrap();
        assert!(output.status.success(), "{}", stderr(&output));
        assert!(stdout(&output).starts_with("git version "));
    }
}
