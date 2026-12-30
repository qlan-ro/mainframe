use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use mainframe_db::artifact_previews::Target;
use rand::Rng;

use super::page::Page;

const TTL: Duration = Duration::from_secs(60);
const CAPACITY: usize = 256;
/// Each ticket holds a whole bundle until its page loads.
const MAX_HELD_BYTES: usize = 64 * 1024 * 1024;

struct Ticket {
    target: Target,
    page: Page,
    expires_at: Instant,
}

#[derive(Default)]
struct Tickets(HashMap<String, Ticket>);

static TICKETS: LazyLock<Mutex<Tickets>> = LazyLock::new(Mutex::default);

impl Tickets {
    fn issue(&mut self, target: Target, page: Page, now: Instant) -> Option<String> {
        self.0.retain(|_, ticket| ticket.expires_at > now);
        let held: usize = self.0.values().map(|ticket| ticket.page.bytes()).sum();
        if self.0.len() >= CAPACITY || held + page.bytes() > MAX_HELD_BYTES {
            return None;
        }
        let mut bytes = [0; 32];
        rand::rng().fill_bytes(&mut bytes);
        let token = URL_SAFE_NO_PAD.encode(bytes);
        let ticket = Ticket {
            target,
            page,
            expires_at: now + TTL,
        };
        self.0.insert(token.clone(), ticket);
        Some(token)
    }

    fn redeem(&mut self, token: &str, now: Instant) -> Option<(Target, Page)> {
        self.0
            .remove(token)
            .filter(|ticket| now < ticket.expires_at)
            .map(|ticket| (ticket.target, ticket.page))
    }
}

pub(super) fn issue(target: Target, page: Page) -> Option<String> {
    TICKETS.lock().ok()?.issue(target, page, Instant::now())
}

pub(super) fn redeem(token: &str) -> Option<(Target, Page)> {
    TICKETS.lock().ok()?.redeem(token, Instant::now())
}

#[cfg(test)]
mod tests {
    use super::*;
    use mainframe_db::artifact_drafts::DraftFile;
    use mainframe_db::artifact_previews::Kind;

    fn page(size: usize) -> Page {
        let file = DraftFile {
            path: "a.html".into(),
            content: vec![b'a'; size],
        };
        Page::new("a.html".into(), vec![file]).ok().unwrap()
    }

    fn target() -> Target {
        Target {
            project: "p".into(),
            kind: Kind::Published,
            id: "a".into(),
            version: 1,
        }
    }

    #[test]
    fn a_ticket_works_once_and_only_before_its_deadline() {
        let (mut tickets, now) = (Tickets::default(), Instant::now());
        let late = tickets.issue(target(), page(1), now).unwrap();
        assert!(tickets.redeem(&late, now + TTL).is_none());
        let once = tickets.issue(target(), page(1), now).unwrap();
        assert!(tickets.redeem(&once, now).is_some());
        assert!(tickets.redeem(&once, now).is_none());
    }

    #[test]
    fn unused_bundles_are_bounded_and_make_room_when_they_expire() {
        let (mut tickets, now) = (Tickets::default(), Instant::now());
        let half = MAX_HELD_BYTES / 2;
        assert!(tickets.issue(target(), page(half), now).is_some());
        assert!(tickets.issue(target(), page(half), now).is_some());
        assert!(tickets.issue(target(), page(1), now).is_none());
        assert!(tickets.issue(target(), page(1), now + TTL).is_some());
    }
}
