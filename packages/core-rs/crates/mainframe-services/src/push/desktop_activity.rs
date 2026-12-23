//! Desktop activity suppresses pushes. A push about something that waits for
//! the user is held meanwhile, and sent once the desktop is idle or stale.

use std::sync::Arc;

use tokio::task::JoinHandle;

use super::{PushMessage, PushService, STALENESS};

/// Whether what a push asks for still waits for the user.
pub type StillWaiting = Box<dyn Fn() -> bool + Send + Sync>;

pub(super) struct HeldPush {
    message: PushMessage,
    still_waiting: StillWaiting,
}

impl PushService {
    /// Record desktop activity. An active report suppresses pushes and
    /// restarts the staleness timer; the timer is replaced under the same lock
    /// so concurrent reports cannot leave an orphaned timer behind.
    pub fn set_desktop_active(self: &Arc<Self>, active: bool) {
        let held = {
            let mut inner = self.lock();
            inner.desktop_active = active;
            if let Some(handle) = inner.staleness_handle.take() {
                handle.abort();
            }
            if active {
                inner.staleness_handle = self.spawn_staleness_timer();
                Vec::new()
            } else {
                std::mem::take(&mut inner.held)
            }
        };
        self.release(held);
        tracing::info!(active, "desktop active state changed");
    }

    /// Like `send_push`, but an active desktop only delays the push. It goes
    /// out when the desktop turns idle or stale, if `still_waiting` holds then.
    pub async fn send_push_while_waiting(&self, message: PushMessage, still_waiting: StillWaiting) {
        {
            let mut inner = self.lock();
            if inner.desktop_active {
                tracing::debug!("push held — desktop is active");
                inner.held.retain(|held| (held.still_waiting)());
                inner.held.push(HeldPush {
                    message,
                    still_waiting,
                });
                return;
            }
        }
        self.send_push(message).await;
    }

    fn spawn_staleness_timer(self: &Arc<Self>) -> Option<JoinHandle<()>> {
        let service = Arc::clone(self);
        let rt = self.rt.as_ref()?;
        Some(rt.spawn(async move {
            tokio::time::sleep(STALENESS).await;
            let held = {
                let mut inner = service.lock();
                // A timer past its sleep outlives its abort; a newer report replaced it.
                if !is_current(inner.staleness_handle.as_ref()) {
                    return;
                }
                inner.staleness_handle = None;
                inner.desktop_active = false;
                std::mem::take(&mut inner.held)
            };
            tracing::info!("desktop staleness timeout — resuming push");
            service.release(held);
        }))
    }

    fn release(self: &Arc<Self>, held: Vec<HeldPush>) {
        let Some(rt) = self.rt.as_ref().filter(|_| !held.is_empty()) else {
            return;
        };
        let service = Arc::clone(self);
        rt.spawn(async move {
            for HeldPush {
                message,
                still_waiting,
            } in held
            {
                if still_waiting() {
                    service
                        .send_push_while_waiting(message, still_waiting)
                        .await;
                }
            }
        });
    }
}

/// Whether `handle` is the task this runs in.
fn is_current(handle: Option<&JoinHandle<()>>) -> bool {
    handle.map(JoinHandle::id) == tokio::task::try_id()
}
