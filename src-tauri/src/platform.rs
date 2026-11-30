use crate::error::{AppError, AppResult};
use std::borrow::Cow;
use std::path::Path;
use std::process::{Command, Stdio};

/// Put stored paths and canonical filesystem paths in the same namespace for
/// comparisons. Keep the original canonical path for filesystem operations.
pub(crate) fn path_for_comparison(path: &Path) -> Cow<'_, Path> {
    #[cfg(windows)]
    {
        use std::ffi::OsString;
        use std::path::{Component, PathBuf, Prefix};

        let mut components = path.components();
        if let Some(Component::Prefix(prefix)) = components.next().filter(|_| path.is_absolute()) {
            let mut normalized = match prefix.kind() {
                Prefix::Disk(drive) => OsString::from(format!(r"\\?\{}:", char::from(drive))),
                Prefix::UNC(server, share) => {
                    let mut prefix = OsString::from(r"\\?\UNC\");
                    prefix.push(server);
                    prefix.push(r"\");
                    prefix.push(share);
                    prefix
                }
                _ => return Cow::Borrowed(path),
            };
            for component in components {
                match component {
                    Component::RootDir => {}
                    Component::Normal(name) => {
                        normalized.push(r"\");
                        normalized.push(name);
                    }
                    _ => return Cow::Borrowed(path),
                }
            }
            if matches!(prefix.kind(), Prefix::Disk(_)) && path.parent().is_none() {
                normalized.push(r"\");
            }
            return Cow::Owned(PathBuf::from(normalized));
        }
    }
    Cow::Borrowed(path)
}

pub fn reveal(path: &Path) -> AppResult<()> {
    #[cfg(target_os = "macos")]
    {
        let status = Command::new("open")
            .arg("-R")
            .arg(path)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(AppError::from)?;
        if status.success() {
            return Ok(());
        }
        return Err(AppError::new(
            "io_error",
            "Finder could not reveal the selected path",
        ));
    }

    #[cfg(target_os = "windows")]
    {
        let status = Command::new("explorer")
            .arg(format!("/select,{}", path.display()))
            .status()
            .map_err(AppError::from)?;
        // explorer.exe returns a non-zero exit code even on success.
        let _ = status;
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        let target = if path.is_dir() {
            path
        } else {
            path.parent().unwrap_or(path)
        };
        let status = Command::new("xdg-open")
            .arg(target)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(AppError::from)?;
        if status.success() {
            return Ok(());
        }
        return Err(AppError::new(
            "io_error",
            "The system file manager could not be opened",
        ));
    }

    #[allow(unreachable_code)]
    Err(AppError::new(
        "unsupported_platform",
        "Reveal is not supported on this platform",
    ))
}

pub fn open_terminal(path: &Path) -> AppResult<()> {
    #[cfg(target_os = "macos")]
    {
        let status = Command::new("open")
            .arg("-a")
            .arg("Terminal")
            .arg(path)
            .status()
            .map_err(AppError::from)?;
        if status.success() {
            return Ok(());
        }
        return Err(AppError::new("io_error", "Terminal could not be opened"));
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", "cmd", "/K"])
            .current_dir(path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(AppError::from)?;
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        let candidates: [(&str, Vec<&str>); 3] = [
            ("x-terminal-emulator", vec!["--working-directory"]),
            ("gnome-terminal", vec!["--working-directory"]),
            ("konsole", vec!["--workdir"]),
        ];
        for (program, args) in candidates {
            let mut command = Command::new(program);
            for arg in args {
                command.arg(arg);
            }
            command
                .arg(path)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            if command.spawn().is_ok() {
                return Ok(());
            }
        }
        return Err(AppError::new(
            "io_error",
            "No supported terminal emulator was found",
        ));
    }

    #[allow(unreachable_code)]
    Err(AppError::new(
        "unsupported_platform",
        "Opening a terminal is not supported on this platform",
    ))
}

#[cfg(windows)]
pub(crate) fn windows_launch_path(path: &Path) -> String {
    crate::git::display_path(path).replace('/', "\\")
}

pub fn open_file(path: &Path) -> AppResult<()> {
    #[cfg(target_os = "macos")]
    {
        let status = Command::new("open")
            .arg(path)
            .status()
            .map_err(AppError::from)?;
        if status.success() {
            return Ok(());
        }
        return Err(AppError::new(
            "io_error",
            "The file could not be opened with the default application",
        ));
    }

    #[cfg(windows)]
    return open::that_detached(windows_launch_path(path)).map_err(|error| {
        AppError::new(
            "io_error",
            format!("Could not open {}: {error}", path.display()),
        )
    });

    #[cfg(target_os = "linux")]
    {
        let status = Command::new("xdg-open")
            .arg(path)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(AppError::from)?;
        if status.success() {
            return Ok(());
        }
        return Err(AppError::new("io_error", "The file could not be opened"));
    }

    #[allow(unreachable_code)]
    Err(AppError::new(
        "unsupported_platform",
        "Opening files is not supported on this platform",
    ))
}

/// Longest external link the app will hand to the operating system.
const MAX_URL_LENGTH: usize = 8 * 1024;

/// Validate a link that came from rendered content.
///
/// Rendered Markdown and HTML are untrusted input: a link must never be able
/// to launch a local executable through `file:`, a script through
/// `javascript:`, or a platform handler through an arbitrary scheme. Only
/// ordinary web and mail links are passed through.
fn validated_url(raw: &str) -> AppResult<&str> {
    let url = raw.trim();
    if url.is_empty() || url.len() > MAX_URL_LENGTH {
        return Err(AppError::invalid_argument("That link is not valid"));
    }
    if url
        .chars()
        .any(|character| character.is_whitespace() || character.is_control())
    {
        return Err(AppError::invalid_argument("That link is not valid"));
    }
    let Some((scheme, rest)) = url.split_once(':') else {
        return Err(AppError::invalid_argument(
            "Only http, https and mailto links can be opened",
        ));
    };
    let valid = match scheme.to_ascii_lowercase().as_str() {
        "http" | "https" => rest
            .strip_prefix("//")
            .map(|authority| !authority.is_empty() && !authority.starts_with('/'))
            .unwrap_or(false),
        "mailto" => !rest.is_empty(),
        _ => false,
    };
    if !valid {
        return Err(AppError::invalid_argument(
            "Only http, https and mailto links can be opened",
        ));
    }
    Ok(url)
}

/// Open an external link in the system browser or mail client.
///
/// `open` receives the URL as a single argument on Unix and goes through
/// `ShellExecute` on Windows because of the `shellexecute-on-windows`
/// feature, so the link cannot turn into a shell command.
pub fn open_url(raw: &str) -> AppResult<()> {
    let url = validated_url(raw)?;
    open::that_detached(url)
        .map_err(|error| AppError::new("io_error", format!("Could not open the link: {error}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_web_and_mail_links() {
        for url in [
            "https://example.com",
            "http://example.com/a?b=1&c=2",
            "HTTPS://example.com/docs#install",
            "mailto:dev@example.com",
            "mailto:dev@example.com?subject=Hello%20world",
            "  https://example.com  ",
        ] {
            assert_eq!(validated_url(url).unwrap(), url.trim(), "{url}");
        }
    }

    #[test]
    fn rejects_other_schemes() {
        for url in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "data:text/html,<script>alert(1)</script>",
            "ftp://example.com/file",
            "ssh://example.com",
            "//example.com",
            "/relative/path",
            "example.com",
            "",
        ] {
            assert!(validated_url(url).is_err(), "{url}");
        }
    }

    #[test]
    fn rejects_malformed_web_links() {
        for url in [
            "http:",
            "https:",
            "https://",
            "https:///path",
            "mailto:",
            "https://a b",
        ] {
            assert!(validated_url(url).is_err(), "{url}");
        }
    }

    #[test]
    fn rejects_control_characters() {
        assert!(validated_url("https://example.com/\nhttps://evil.example").is_err());
        assert!(validated_url("https://example.com/\u{7f}").is_err());
        assert!(validated_url("https://example.com/\0").is_err());
    }
}
