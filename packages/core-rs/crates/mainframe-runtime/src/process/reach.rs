use tokio::process::Child;

use super::signal::{Signal, Target, signal};

/// What dies when a run is cut short.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Reach {
    Child,
    Group,
}

pub(super) async fn kill_and_reap(child: &mut Child, reach: Reach) {
    if reach == Reach::Group
        && let Some(leader) = child.id()
        && let Err(error) = signal(Target::Group(leader), Signal::Kill)
    {
        tracing::warn!(%error, "failed to kill the captured process group");
    }
    if let Err(error) = child.kill().await {
        tracing::warn!(%error, "failed to kill and reap captured child");
        if let Err(error) = child.wait().await {
            tracing::warn!(%error, "failed to reap captured child");
        }
    }
}
