//! Desktop activity suppresses pushes. A push about something that waits for
//! the user is held meanwhile, and sent once every desktop is idle or stale.

use std::sync::Arc;

use tokio::task::JoinHandle;

use super::{HeldEnd, Inner, PushMessage, PushService, RequestNotice, STALENESS};

/// Whether what a push asks for still waits for the user.
pub type StillWaiting = Box<dyn Fn() -> bool + Send + Sync>;

pub(super) struct HeldPush {
    message: PushMessage,
    notice: Option<RequestNotice>,
    still_waiting: StillWaiting,
}

#[derive(Default)]
struct Due {
    requests: Vec<HeldPush>,
    ended: Vec<HeldEnd>,
}

impl Inner {
    pub(super) fn desktop_active(&self) -> bool {
        !self.active_desktops.is_empty()
    }

    /// The held pushes once nobody is at a desktop any more.
    fn take_due(&mut self) -> Due {
        if self.desktop_active() {
            return Due::default();
        }
        Due {
            requests: std::mem::take(&mut self.held),
            ended: std::mem::take(&mut self.ended),
        }
    }
}

impl PushService {
    /// Record the activity of one `desktop`. An active report suppresses
    /// pushes and restarts its staleness timer; the timer is replaced under
    /// the same lock so concurrent reports cannot leave an orphaned one behind.
    pub fn set_desktop_active(self: &Arc<Self>, desktop: &str, active: bool) {
        let held = {
            let mut inner = self.lock();
            if let Some(handle) = inner.active_desktops.remove(desktop).flatten() {
                handle.abort();
            }
            if active {
                let timer = self.spawn_staleness_timer(desktop.to_owned());
                inner.active_desktops.insert(desktop.to_owned(), timer);
            }
            inner.take_due()
        };
        self.release(held);
        tracing::info!(desktop, active, "desktop active state changed");
    }

    /// Like `send_push`, but an active desktop only delays the push. It goes
    /// out when the last desktop turns idle or stale, if `still_waiting` holds then.
    pub async fn send_push_while_waiting(&self, message: PushMessage, still_waiting: StillWaiting) {
        self.send_waiting(message, still_waiting, None).await;
    }

    pub async fn send_waiting(
        &self,
        message: PushMessage,
        still_waiting: StillWaiting,
        notice: Option<RequestNotice>,
    ) {
        {
            let mut inner = self.lock();
            if inner.desktop_active() {
                tracing::debug!("push held — desktop is active");
                inner.held.retain(|held| (held.still_waiting)());
                inner.held.push(HeldPush {
                    message,
                    notice,
                    still_waiting,
                });
                return;
            }
        }
        if still_waiting() {
            self.send_notice(message, notice).await;
        }
    }

    fn spawn_staleness_timer(self: &Arc<Self>, desktop: String) -> Option<JoinHandle<()>> {
        let service = Arc::clone(self);
        let rt = self.rt.as_ref()?;
        Some(rt.spawn(async move {
            tokio::time::sleep(STALENESS).await;
            let held = {
                let mut inner = service.lock();
                // A timer past its sleep outlives its abort; a newer report replaced it.
                let timer = inner.active_desktops.get(&desktop);
                if !is_current(timer.and_then(Option::as_ref)) {
                    return;
                }
                inner.active_desktops.remove(&desktop);
                inner.take_due()
            };
            tracing::info!(desktop, "desktop staleness timeout — resuming push");
            service.release(held);
        }))
    }

    fn release(self: &Arc<Self>, Due { requests, ended }: Due) {
        let nothing = requests.is_empty() && ended.is_empty();
        let Some(rt) = self.rt.as_ref().filter(|_| !nothing) else {
            return;
        };
        let service = Arc::clone(self);
        rt.spawn(async move {
            for HeldPush {
                message,
                notice,
                still_waiting,
            } in requests
            {
                if still_waiting() {
                    service.send_waiting(message, still_waiting, notice).await;
                }
            }
            service.release_ended(ended).await;
        });
    }
}

/// Whether `handle` is the task this runs in.
fn is_current(handle: Option<&JoinHandle<()>>) -> bool {
    handle.map(JoinHandle::id) == tokio::task::try_id()
}
