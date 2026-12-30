//! Sessions that ended while a desktop was still active. The phone hears of them in one
//! notice once nobody is at a desktop any more.

use tokio::time::Instant;

use super::{PushMessage, PushPriority, PushService, STALENESS, StillWaiting};

/// A session named in the notice before the rest are only counted.
const NAMED: usize = 4;

/// The session an ended run belongs to.
#[derive(Debug, Clone)]
pub struct EndedSession {
    pub chat_id: String,
    pub name: String,
    pub failed: bool,
}

pub(super) struct HeldEnd {
    session: EndedSession,
    message: PushMessage,
    at: Instant,
    still_unread: StillWaiting,
}

impl PushService {
    /// Sends the notice of an ended run, or keeps it while a desktop is active.
    pub async fn send_ended(
        &self,
        message: PushMessage,
        session: EndedSession,
        still_unread: StillWaiting,
    ) {
        {
            let mut inner = self.lock();
            if inner.desktop_active() {
                inner
                    .ended
                    .retain(|held| held.session.chat_id != session.chat_id && is_recent(held));
                inner.ended.push(HeldEnd {
                    session,
                    message,
                    at: Instant::now(),
                    still_unread,
                });
                return;
            }
        }
        if still_unread() {
            self.send_push(message).await;
        }
    }

    pub(super) async fn release_ended(&self, held: Vec<HeldEnd>) {
        let mut unread: Vec<HeldEnd> = held
            .into_iter()
            .filter(|held| is_recent(held) && (held.still_unread)())
            .collect();
        unread.sort_by_key(|held| !held.session.failed);
        let message = match unread.len() {
            0 => return,
            1 => unread.remove(0).message,
            _ => summary(unread.iter().map(|held| &held.session).collect()),
        };
        self.send_push(message).await;
    }
}

/// Whether it ended since the person left. What ended before that they saw in the app's list.
fn is_recent(held: &HeldEnd) -> bool {
    held.at.elapsed() <= STALENESS
}

/// `1 session failed, 1 finished`, then one line for each, the failed ones first.
fn summary(sessions: Vec<&EndedSession>) -> PushMessage {
    let failed = sessions.iter().filter(|session| session.failed).count();
    let finished = sessions.len() - failed;
    let count = |n: usize| {
        if n == 1 {
            "1 session".into()
        } else {
            format!("{n} sessions")
        }
    };
    let title = match (failed, finished) {
        (0, _) => format!("{} finished", count(finished)),
        (_, 0) => format!("{} failed", count(failed)),
        _ => format!("{} failed, {finished} finished", count(failed)),
    };
    let mut lines: Vec<String> = sessions
        .iter()
        .take(NAMED)
        .map(|EndedSession { name, failed, .. }| {
            format!("{}: {name}", if *failed { "Failed" } else { "Finished" })
        })
        .collect();
    if sessions.len() > NAMED {
        lines.push(format!("And {} more", sessions.len() - NAMED));
    }
    PushMessage {
        title,
        body: lines.join("\n"),
        data: serde_json::json!({ "type": "sessions_ended" }),
        priority: if failed > 0 {
            PushPriority::High
        } else {
            PushPriority::Default
        },
    }
}

#[cfg(test)]
#[path = "ended_sessions_tests.rs"]
mod tests;
