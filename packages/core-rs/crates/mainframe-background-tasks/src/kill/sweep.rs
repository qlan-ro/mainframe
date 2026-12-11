//! Stops whatever still writes into a worktree's spool directory before the
//! worktree is removed.

use std::fs::File;
use std::path::Path;

use mainframe_types::paths::encode_claude_project_path;

use super::terminate::{pin_writers, terminate};
use crate::process::{LsofError, ProcessOps};
use crate::spool_walker::{SpoolTaskEntry, walk_spool_tasks};
use crate::tracker::BackgroundTaskTracker;

/// Spool files held open at once; macOS gives a process 256 descriptors by
/// default.
const OPEN_FILES: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct SweptEntry {
    pub(super) pid: u32,
    pub(super) command: String,
    pub(super) warning: Option<String>,
}

/// Stop every verified writer of a spool file under `worktree_path`'s
/// encoded directory, tracked or not, except for recovered tasks.
pub(super) async fn sweep_worktree(
    tracker: &BackgroundTaskTracker,
    worktree_path: &str,
    spool_root: &Path,
) -> Vec<SweptEntry> {
    let mut swept = Vec::new();
    let real_worktree = match tokio::fs::canonicalize(worktree_path).await {
        Ok(path) => path,
        Err(error) => {
            tracing::warn!(%error, worktree_path, "worktree sweep aborted");
            return swept;
        }
    };
    let cwd_seg = encode_claude_project_path(&real_worktree.to_string_lossy());
    let mut entries = walk_spool_tasks(spool_root, Some(&cwd_seg)).await;
    entries.retain(|entry| !tracker.is_recovered_output(&entry.fp));
    for batch in entries.chunks(OPEN_FILES) {
        if let Err(error) = sweep_batch(tracker.processes(), spool_root, batch, &mut swept).await {
            tracing::warn!(%error, worktree_path, "worktree sweep could not probe spool files");
        }
    }
    swept
}

async fn sweep_batch(
    processes: &dyn ProcessOps,
    spool_root: &Path,
    entries: &[SpoolTaskEntry],
    swept: &mut Vec<SweptEntry>,
) -> Result<(), LsofError> {
    let outputs: Vec<_> = entries
        .iter()
        .filter_map(|entry| PinnedOutput::open(spool_root, entry))
        .collect();
    if outputs.is_empty() {
        return Ok(());
    }
    let probe_paths = outputs.iter().map(|output| output.probe_path.clone());
    let writers = processes.writers(probe_paths.collect()).await?;
    for (file, pids) in writers.into_iter().filter(|(_, pids)| !pids.is_empty()) {
        let pinned = pin_writers(processes, &file, pids).await?;
        for error in pinned.unverified {
            tracing::warn!(file, error, "worktree sweep skipped unverified writer");
        }
        for writer in pinned.verified {
            let pid = writer.pid;
            let command = processes.command_name(pid).await;
            match terminate(processes, writer).await {
                Ok(warning) => swept.push(SweptEntry {
                    pid,
                    command,
                    warning,
                }),
                Err(error) => tracing::warn!(pid, file, %error, "worktree sweep left a writer"),
            }
        }
    }
    Ok(())
}

/// A spool file opened without following any symlink, kept open so the path
/// `lsof` gets keeps naming this file even if the spool path changes.
struct PinnedOutput {
    probe_path: String,
    _file: File,
}

impl PinnedOutput {
    fn open(root: &Path, entry: &SpoolTaskEntry) -> Option<Self> {
        use rustix::fs::{Mode, OFlags, openat};

        let mut dir = File::open(root.parent()?).ok()?;
        let dirs = [
            root.file_name()?,
            entry.cwd_seg.as_ref(),
            entry.sess.as_ref(),
            "tasks".as_ref(),
        ];
        let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
        for part in dirs {
            dir = openat(&dir, part, flags | OFlags::DIRECTORY, Mode::empty())
                .ok()?
                .into();
        }
        let name = format!("{}.output", entry.task_id);
        let file: File = openat(&dir, name, flags | OFlags::NONBLOCK, Mode::empty())
            .ok()?
            .into();
        let metadata = file.metadata().ok()?;
        metadata.is_file().then(|| Self {
            probe_path: pinned_path(&file, &metadata),
            _file: file,
        })
    }
}

#[cfg(target_os = "macos")]
fn pinned_path(_file: &File, metadata: &std::fs::Metadata) -> String {
    use std::os::unix::fs::MetadataExt as _;
    format!("/.vol/{}/{}", metadata.dev(), metadata.ino())
}

#[cfg(not(target_os = "macos"))]
fn pinned_path(file: &File, _metadata: &std::fs::Metadata) -> String {
    use std::os::fd::AsRawFd as _;
    format!("/proc/{}/fd/{}", std::process::id(), file.as_raw_fd())
}

#[cfg(test)]
#[path = "sweep_tests.rs"]
mod tests;
