//! Seam traits for the launch subsystem the `ChatManager` depends on: launch
//! process teardown ([`LaunchStopper`]) and port-tunnel teardown
//! ([`ScopeTunnelStopper`]). The `ChatManagerDeps` methods that reach these
//! subsystems delegate to the seam, so the daemon boot wires the
//! `mainframe-launch` registry-backed impls and test harnesses wire the no-op
//! ones with no change to `DaemonChatDeps`.
//!
//! Notifications, per-chat todos and push are not seams: `DaemonChatDeps` wires
//! them to the real implementations (`mainframe_services::notifications`,
//! `db.chats.update_todos`, and `mainframe_services::push::PushService`). See
//! `chat_deps.rs`.

use std::sync::Arc;

use mainframe_adapter_api::BoxFuture;
use mainframe_launch::{LaunchRegistry, PortTunnelRegistry};

use crate::db::Db;
use mainframe_services::workspace::resolve_scope;

/// The launch-process control surface the `ChatManager` needs before it tears
/// down a worktree: look up the scope's launch manager and, if there is one,
/// stop all of its processes.
pub trait LaunchStopper: Send + Sync {
    /// Stop every launch process bound to `(project_id, effective_path)`. Returns
    /// `None` when there is no launch manager for that scope (no configs →
    /// nothing to stop).
    fn stop_launch_processes<'a>(
        &'a self,
        project_id: &'a str,
        effective_path: &'a str,
    ) -> Option<BoxFuture<'a, ()>>;

    /// See `WorkspacePort::unsent_session_launched`.
    fn unsent_session_launched(&self, project_id: &str, effective_path: &str, since: &str) -> bool;

    /// Whether a launch process runs in the scope.
    fn runs(&self, _project_id: &str, _effective_path: &str) -> bool {
        false
    }
}

/// The no-op stopper for harnesses that run without a launch registry: there
/// is never a manager to stop.
pub struct NoopLaunchStopper;

impl LaunchStopper for NoopLaunchStopper {
    fn stop_launch_processes<'a>(
        &'a self,
        project_id: &'a str,
        effective_path: &'a str,
    ) -> Option<BoxFuture<'a, ()>> {
        tracing::debug!(
            project_id,
            effective_path,
            "launch registry not ported (Phase 5) — no-op"
        );
        None
    }

    fn unsent_session_launched(&self, _: &str, _: &str, _: &str) -> bool {
        false
    }
}

/// The production `LaunchStopper`, backed by the `LaunchRegistry`.
pub struct RegistryLaunchStopper {
    registry: Arc<LaunchRegistry>,
}

impl RegistryLaunchStopper {
    pub fn new(registry: Arc<LaunchRegistry>) -> Self {
        Self { registry }
    }
}

impl LaunchStopper for RegistryLaunchStopper {
    fn stop_launch_processes<'a>(
        &'a self,
        project_id: &'a str,
        effective_path: &'a str,
    ) -> Option<BoxFuture<'a, ()>> {
        // No manager for this scope → nothing to stop.
        let manager = self.registry.get(project_id, effective_path)?;
        Some(Box::pin(async move {
            manager.stop_all().await;
        }))
    }

    fn unsent_session_launched(&self, project_id: &str, effective_path: &str, since: &str) -> bool {
        self.registry
            .get(project_id, effective_path)
            .is_some_and(|manager| manager.runs_for_unsent_session(since))
    }

    fn runs(&self, project_id: &str, effective_path: &str) -> bool {
        self.registry
            .get(project_id, effective_path)
            .is_some_and(|manager| manager.has_processes())
    }
}

/// The port-tunnel teardown surface, a sibling of [`LaunchStopper`] rather
/// than a branch inside it: a scope that never ran a launch config has no
/// `LaunchRegistry` entry, and those are exactly the scopes that tunnel a dev
/// server started by hand.
pub trait ScopeTunnelStopper: Send + Sync {
    /// Stop every port tunnel owned by the released scope. `None` when there is
    /// nothing to stop.
    fn stop_scope_tunnels<'a>(
        &'a self,
        project_id: &'a str,
        effective_path: &'a str,
    ) -> Option<BoxFuture<'a, ()>>;

    /// Whether `chat_id` holds a tunnel.
    fn holds(&self, _project_id: &str, _chat_id: &str) -> bool {
        false
    }
}

/// No-op tunnel teardown for test harnesses.
pub struct NoopScopeTunnelStopper;

impl ScopeTunnelStopper for NoopScopeTunnelStopper {
    fn stop_scope_tunnels<'a>(
        &'a self,
        _project_id: &'a str,
        _effective_path: &'a str,
    ) -> Option<BoxFuture<'a, ()>> {
        None
    }
}

/// The production impl. The registry records the chat each holder asked from,
/// so each candidate's path is resolved *now* rather than compared against one
/// captured at start — `disable_worktree` moves a chat's path afterwards, and a
/// captured key would never match again, leaking a public URL past teardown.
pub struct RegistryScopeTunnelStopper {
    registry: Arc<PortTunnelRegistry>,
    db: Db,
}

impl RegistryScopeTunnelStopper {
    pub fn new(registry: Arc<PortTunnelRegistry>, db: Db) -> Self {
        Self { registry, db }
    }

    /// Stop unclaimed tunnels when their owning chat no longer exists.
    async fn belongs_to_scope(
        &self,
        project_id: &str,
        chat_id: &str,
        effective_path: &str,
    ) -> bool {
        let pid = project_id.to_string();
        let cid = chat_id.to_string();
        let resolved = self
            .db
            .call(move |db| Ok(resolve_scope(db, &pid, Some(&cid))))
            .await;
        match resolved {
            Ok(Ok(scope)) => scope.path == effective_path,
            Ok(Err(error)) => {
                tracing::debug!(%error, "tunnel scope unavailable");
                true
            }
            Err(err) => {
                tracing::warn!(error = %err, project_id, chat_id, "port-tunnel scope resolution failed");
                false
            }
        }
    }
}

impl ScopeTunnelStopper for RegistryScopeTunnelStopper {
    fn holds(&self, project_id: &str, chat_id: &str) -> bool {
        let tunnels = self.registry.entries_for_project(project_id);
        tunnels.iter().any(|(_, holder)| holder == chat_id)
    }

    fn stop_scope_tunnels<'a>(
        &'a self,
        project_id: &'a str,
        effective_path: &'a str,
    ) -> Option<BoxFuture<'a, ()>> {
        let entries = self.registry.entries_for_project(project_id);
        if entries.is_empty() {
            return None;
        }
        Some(Box::pin(async move {
            // Release only the holders whose chat lives in this scope; a tunnel
            // another worktree's chat still holds stays up (#438).
            let mut by_port: Vec<(u16, Vec<String>)> = Vec::new();
            for (port, chat_id) in entries {
                if !self
                    .belongs_to_scope(project_id, &chat_id, effective_path)
                    .await
                {
                    continue;
                }
                match by_port.last_mut() {
                    Some((last, chats)) if *last == port => chats.push(chat_id),
                    _ => by_port.push((port, vec![chat_id])),
                }
            }
            for (port, chats) in by_port {
                self.registry.release_chats(port, &chats).await;
            }
        }))
    }
}
