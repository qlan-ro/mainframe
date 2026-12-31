use tokio::process::Child;

use super::signal::{Signal, Target, signal};

/// Kills a child's process group when dropped, so a run that is cut short, or
/// dropped with its runtime, leaves nothing behind. [`disarm`](Self::disarm)
/// it once the child is reaped.
pub struct GroupGuard(Option<u32>);

impl GroupGuard {
    /// `child` must lead its own group: spawn it with `process_group(0)`.
    pub fn new(child: &Child) -> Self {
        Self(child.id())
    }

    pub fn disarm(&mut self) {
        self.0 = None;
    }
}

impl Drop for GroupGuard {
    fn drop(&mut self) {
        if let Some(leader) = self.0
            && let Err(error) = signal(Target::Group(leader), Signal::Kill)
        {
            tracing::warn!(pid = leader, %error, "failed to kill a process group");
        }
    }
}

pub(super) async fn kill_and_reap(child: &mut Child, group: Option<GroupGuard>) {
    drop(group);
    if let Err(error) = child.kill().await {
        tracing::warn!(%error, "failed to kill and reap captured child");
        if let Err(error) = child.wait().await {
            tracing::warn!(%error, "failed to reap captured child");
        }
    }
}
