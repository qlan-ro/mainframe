//! Stops whatever still writes into a worktree's spool directory before the
//! worktree is removed.

use std::fs::File;
use std::path::{Path, PathBuf};

use mainframe_types::paths::encode_claude_project_path;

use super::terminate::{pin_writers, terminate};
use crate::process::LsofError;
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
    chat_id: &str,
    worktree_path: &str,
    spool_root: &Path,
) -> Vec<SweptEntry> {
    let worktree = match tokio::fs::canonicalize(worktree_path).await {
        Ok(path) => path,
        Err(error) => {
            tracing::warn!(chat_id, %error, worktree_path, "worktree sweep aborted");
            return Vec::new();
        }
    };
    let cwd_seg = encode_claude_project_path(&worktree.to_string_lossy());
    let mut entries = walk_spool_tasks(spool_root, Some(&cwd_seg)).await;
    entries.retain(|entry| !tracker.is_recovered_output(&entry.fp));
    let mut sweep = Sweep {
        tracker,
        chat_id,
        worktree,
        swept: Vec::new(),
    };
    for batch in entries.chunks(OPEN_FILES) {
        let outputs = batch
            .iter()
            .filter_map(|entry| PinnedOutput::open(spool_root, entry));
        sweep.stop_writers(outputs.collect()).await;
    }
    sweep.swept
}

struct Sweep<'a> {
    tracker: &'a BackgroundTaskTracker,
    chat_id: &'a str,
    worktree: PathBuf,
    swept: Vec<SweptEntry>,
}

impl Sweep<'_> {
    async fn stop_writers(&mut self, outputs: Vec<PinnedOutput>) {
        if outputs.is_empty() {
            return;
        }
        let chat_id = self.chat_id;
        let probe_paths = outputs.iter().map(|output| output.probe_path.clone());
        let writers = match self
            .tracker
            .processes()
            .writers(probe_paths.collect())
            .await
        {
            Ok(writers) => writers,
            Err(error) => {
                tracing::warn!(chat_id, %error, "worktree sweep could not probe spool files");
                return;
            }
        };
        for output in &outputs {
            let pids = writers.get(&output.probe_path).cloned().unwrap_or_default();
            if pids.is_empty() {
                continue;
            }
            if let Err(error) = self.stop_writers_of(output, pids).await {
                let file = &output.spool_path;
                tracing::warn!(chat_id, file, %error, "worktree sweep could not confirm writers");
            }
        }
    }

    async fn stop_writers_of(
        &mut self,
        output: &PinnedOutput,
        pids: Vec<u32>,
    ) -> Result<(), LsofError> {
        let (chat_id, file) = (self.chat_id, &output.spool_path);
        let processes = self.tracker.processes();
        let pinned = pin_writers(processes, &output.probe_path, pids).await?;
        for error in pinned.unverified {
            tracing::warn!(
                chat_id,
                file,
                error,
                "worktree sweep skipped unverified writer"
            );
        }
        for writer in pinned.verified {
            let pid = writer.pid;
            if self.belongs_to_another_worktree(file, pid).await {
                continue;
            }
            let command = processes.command_name(pid).await;
            match terminate(processes, writer).await {
                Ok(warning) => self.swept.push(SweptEntry {
                    pid,
                    command,
                    warning,
                }),
                Err(error) => {
                    tracing::warn!(chat_id, pid, file, %error, "worktree sweep left a writer");
                }
            }
        }
        Ok(())
    }

    /// The CLI gives worktrees such as `feat_x` and `feat-x` the same spool
    /// directory, so another chat's task here may run in a worktree that stays.
    async fn belongs_to_another_worktree(&self, file: &str, pid: u32) -> bool {
        if !self.tracker.is_output_of_another_chat(self.chat_id, file) {
            return false;
        }
        let cwd = self.tracker.processes().cwd(pid).await;
        !cwd.is_some_and(|cwd| Path::new(&cwd).starts_with(&self.worktree))
    }
}

/// A spool file opened without following any symlink, kept open so the path
/// `lsof` gets keeps naming this file even if the spool path changes.
struct PinnedOutput {
    spool_path: String,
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
            spool_path: entry.fp.clone(),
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
