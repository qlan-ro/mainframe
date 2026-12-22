use super::*;
use mainframe_runtime::process::identity::Inspection;

impl Inner {
    /// Persist a spawned launch pid with its kernel start time, so a crashed
    /// daemon's next startup sweep can reap its process group. `identity` is
    /// read before the child can be reaped, so the pid still named it.
    pub(super) async fn record_spawn(
        &self,
        name: &str,
        identity: Option<(u32, Inspection)>,
        executable: &str,
    ) {
        let (Some((pid, inspection)), Some(registry)) = (identity, &self.child_registry) else {
            return;
        };
        let started = match inspection {
            Ok(Some(info)) => info.identity.started,
            // Already exited: nothing to reap.
            Ok(None) => return,
            Err(error) => {
                tracing::warn!(name, pid, %error, "launch pid not recorded; a crash would leak it");
                return;
            }
        };
        registry
            .add(ManagedChildEntry {
                pid: i64::from(pid),
                kind: ManagedChildKind::Launch,
                command: executable.to_string(),
                started,
                group: true,
                label: format!("{}:{}", self.project_id, name),
                spawned_at: now_ms(),
            })
            .await;
    }

    pub(super) async fn forget_spawn(&self, pid: Option<u32>) {
        if let (Some(pid), Some(registry)) = (pid, &self.child_registry) {
            registry.remove(i64::from(pid)).await;
        }
    }

    pub(super) fn emit_status(&self, name: &str, status: LaunchProcessStatus) {
        (self.on_event)(DaemonEvent::LaunchStatus {
            project_id: self.project_id.clone(),
            effective_path: self.project_path.clone(),
            name: name.to_string(),
            status,
        });
    }

    pub(super) fn emit_output(&self, name: &str, data: String, stream: LaunchStream) {
        (self.on_event)(DaemonEvent::LaunchOutput {
            project_id: self.project_id.clone(),
            effective_path: self.project_path.clone(),
            name: name.to_string(),
            data,
            stream,
        });
    }
}
