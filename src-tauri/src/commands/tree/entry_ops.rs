//! Publish filesystem changes without replacing a destination created by another process.

use super::move_identity::{verify_move_identity, MovedEntry};
use crate::error::{AppError, AppResult};
use crate::git::display_path;
use std::{fs, io, path::Path};

#[cfg(unix)]
fn rename_exclusive(source: &Path, target: &Path) -> io::Result<()> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    renameat_with(CWD, source, CWD, target, RenameFlags::NOREPLACE).map_err(Into::into)
}

#[cfg(windows)]
fn rename_exclusive(source: &Path, target: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::MoveFileExW;

    let from: Vec<_> = source.as_os_str().encode_wide().chain(Some(0)).collect();
    let to: Vec<_> = target.as_os_str().encode_wide().chain(Some(0)).collect();
    // Both paths are NUL-terminated. Without REPLACE_EXISTING Windows rejects a collision.
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

fn rename_error(error: io::Error) -> AppError {
    if error.kind() == io::ErrorKind::AlreadyExists {
        AppError::invalid_argument("A file or directory with that name already exists")
    } else {
        error.into()
    }
}

pub(super) fn rename_entry(source: &Path, target: &Path) -> AppResult<()> {
    rename_exclusive(source, target).map_err(rename_error)
}

fn try_rename_entry(source: &Path, target: &Path) -> io::Result<MovedEntry> {
    let mut entry = MovedEntry::at(source);
    rename_exclusive(source, target)?;
    entry.path = display_path(target);
    Ok(entry)
}

pub(super) fn move_entry(
    source: &Path,
    target: &Path,
    expected_id: Option<&str>,
) -> AppResult<MovedEntry> {
    if expected_id.is_some() {
        // During undo, claim the entry before checking its identity: even a
        // concurrent rename between the check and the move cannot substitute it.
        return with_private_source(source, |parked| {
            verify_move_identity(parked, expected_id)?;
            match try_rename_entry(parked, target) {
                Ok(entry) => Ok(entry),
                Err(error) if error.kind() == io::ErrorKind::CrossesDevices => {
                    copy_to_new_entry(parked, target)
                }
                Err(error) => Err(rename_error(error)),
            }
        });
    }
    match try_rename_entry(source, target) {
        Ok(entry) => Ok(entry),
        Err(error) if error.kind() == io::ErrorKind::CrossesDevices => {
            with_private_source(source, |parked| copy_to_new_entry(parked, target))
        }
        Err(error) => Err(rename_error(error)),
    }
}

fn with_private_source(
    source: &Path,
    operation: impl FnOnce(&Path) -> AppResult<MovedEntry>,
) -> AppResult<MovedEntry> {
    let parent = source
        .parent()
        .ok_or_else(|| AppError::invalid_argument("Missing source directory"))?;
    let staging = tempfile::Builder::new()
        .prefix(".dirdeck-move-")
        .tempdir_in(parent)?;
    let parked = staging
        .path()
        .join(source.file_name().expect("source has a parent"));
    // A new entry created at the old name during a cross-volume copy must not
    // be removed with the original. Keep the recovery directory until commit or rollback.
    rename_entry(source, &parked)?;
    let recovery = staging.keep();
    match operation(&parked) {
        Ok(entry) => {
            fs::remove_dir_all(&recovery).map_err(|error| {
                AppError::new(
                    "io_error",
                    format!(
                        "Moved to {} but could not finish cleaning up {}: {error}",
                        entry.path,
                        recovery.display()
                    ),
                )
            })?;
            Ok(entry)
        }
        Err(error) => {
            if let Err(restore_error) = rename_entry(&parked, source) {
                return Err(AppError::new(
                    "io_error",
                    format!(
                        "{}. The original remains at {} because its name could not be restored: {}",
                        error.message,
                        parked.display(),
                        restore_error.message
                    ),
                ));
            }
            let _ = fs::remove_dir(recovery);
            Err(error)
        }
    }
}

pub(super) fn copy_to_new_entry(source: &Path, target: &Path) -> AppResult<MovedEntry> {
    let parent = target
        .parent()
        .ok_or_else(|| AppError::invalid_argument("Missing destination directory"))?;
    let staging = tempfile::Builder::new()
        .prefix(".dirdeck-copy-")
        .tempdir_in(parent)?;
    let staged = staging.path().join("entry");
    copy_entry(source, &staged)?;
    try_rename_entry(&staged, target).map_err(rename_error)
}

fn copy_entry(source: &Path, destination: &Path) -> AppResult<()> {
    let metadata = fs::symlink_metadata(source)?;
    if metadata.file_type().is_symlink() {
        let target = fs::read_link(source)?;
        #[cfg(unix)]
        std::os::unix::fs::symlink(target, destination)?;
        #[cfg(windows)]
        {
            use std::os::windows::fs::{symlink_dir, symlink_file, FileTypeExt};
            if metadata.file_type().is_symlink_dir() {
                symlink_dir(target, destination)?;
            } else {
                symlink_file(target, destination)?;
            }
        }
    } else if metadata.is_dir() {
        fs::create_dir(destination)?;
        for entry in fs::read_dir(source)? {
            let entry = entry?;
            copy_entry(&entry.path(), &destination.join(entry.file_name()))?;
        }
        #[cfg(target_os = "macos")]
        copy_directory_metadata(source, destination)?;
        #[cfg(not(target_os = "macos"))]
        {
            copy_times(&metadata, destination)?;
            fs::set_permissions(destination, metadata.permissions())?;
        }
    } else if metadata.is_file() {
        fs::copy(source, destination)?;
        #[cfg(not(target_os = "macos"))]
        copy_times(&metadata, destination)?;
    } else {
        return Err(AppError::invalid_argument(
            "Cannot copy this type of filesystem entry",
        ));
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn copy_directory_metadata(source: &Path, destination: &Path) -> io::Result<()> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    let source = CString::new(source.as_os_str().as_bytes())?;
    let destination = CString::new(destination.as_os_str().as_bytes())?;
    // Children have been copied. Apply directory stat data, ACLs and extended
    // attributes (including Finder tags) without copying the data a second time.
    let flags = libc::COPYFILE_METADATA | libc::COPYFILE_NOFOLLOW;
    if unsafe {
        libc::copyfile(
            source.as_ptr(),
            destination.as_ptr(),
            std::ptr::null_mut(),
            flags,
        )
    } != 0
    {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn copy_times(metadata: &fs::Metadata, destination: &Path) -> io::Result<()> {
    #[cfg(windows)]
    let dest = {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::{
            FILE_FLAG_BACKUP_SEMANTICS, FILE_WRITE_ATTRIBUTES,
        };
        fs::OpenOptions::new()
            .access_mode(FILE_WRITE_ATTRIBUTES)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
            .open(destination)?
    };
    #[cfg(not(windows))]
    let dest = fs::File::open(destination)?;
    let mut times = fs::FileTimes::new();
    if let Ok(time) = metadata.accessed() {
        times = times.set_accessed(time);
    }
    if let Ok(time) = metadata.modified() {
        times = times.set_modified(time);
    }
    dest.set_times(times)
}

pub(super) fn remove_entry(target: &Path) -> AppResult<()> {
    let kind = fs::symlink_metadata(target)?.file_type();
    #[cfg(windows)]
    {
        use std::os::windows::fs::FileTypeExt;
        if kind.is_symlink_dir() {
            return fs::remove_dir(target).map_err(Into::into);
        }
    }
    if kind.is_dir() {
        fs::remove_dir_all(target)?;
    } else {
        fs::remove_file(target)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colliding_move_and_staged_copy_preserve_both_entries() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("source");
        let target = temp.path().join("target");
        fs::write(&source, "source").unwrap();
        fs::write(&target, "target").unwrap();
        for outcome in [
            move_entry(&source, &target, None),
            copy_to_new_entry(&source, &target),
            with_private_source(&source, |parked| copy_to_new_entry(parked, &target)),
        ] {
            assert_eq!(outcome.unwrap_err().code, "invalid_argument");
            assert_eq!(fs::read_to_string(&source).unwrap(), "source");
            assert_eq!(fs::read_to_string(&target).unwrap(), "target");
            assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 2);
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn copied_directories_preserve_finder_tags_and_modification_time() {
        use std::{
            os::fd::AsRawFd,
            time::{Duration, UNIX_EPOCH},
        };
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("tagged folder");
        let target = temp.path().join("copy");
        fs::create_dir(&source).unwrap();
        fs::write(source.join("child"), "content").unwrap();
        let folder = fs::File::open(&source).unwrap();
        let name = c"com.apple.metadata:_kMDItemUserTags";
        let tag = br#"<plist version="1.0"><array><string>Project</string></array></plist>"#;
        assert_eq!(
            unsafe {
                libc::fsetxattr(
                    folder.as_raw_fd(),
                    name.as_ptr(),
                    tag.as_ptr().cast(),
                    tag.len(),
                    0,
                    0,
                )
            },
            0
        );
        let stamp = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        folder.set_modified(stamp).unwrap();

        copy_to_new_entry(&source, &target).unwrap();

        let copied = fs::File::open(&target).unwrap();
        let mut value = vec![0u8; tag.len()];
        assert_eq!(
            unsafe {
                libc::fgetxattr(
                    copied.as_raw_fd(),
                    name.as_ptr(),
                    value.as_mut_ptr().cast(),
                    value.len(),
                    0,
                    0,
                )
            },
            tag.len() as isize
        );
        assert_eq!(value.as_slice(), tag);
        assert_eq!(copied.metadata().unwrap().modified().unwrap(), stamp);
    }

    #[test]
    fn an_entry_recreated_during_a_cross_volume_copy_survives_the_move() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("item");
        let target = temp.path().join("destination");
        fs::write(&source, "original").unwrap();
        let moved = with_private_source(&source, |parked| {
            fs::write(&source, "replacement")?;
            copy_to_new_entry(parked, &target)
        })
        .unwrap();
        assert_eq!(moved.path, display_path(&target));
        assert_eq!(fs::read_to_string(target).unwrap(), "original");
        assert_eq!(fs::read_to_string(source).unwrap(), "replacement");
    }

    #[cfg(unix)]
    #[test]
    fn failed_copy_does_not_leave_a_partial_destination() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("source");
        fs::create_dir(&source).unwrap();
        let _socket = std::os::unix::net::UnixListener::bind(source.join("socket")).unwrap();
        assert!(copy_to_new_entry(&source, &temp.path().join("target")).is_err());
        assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 1);
        assert!(source.join("socket").exists());
    }
}
