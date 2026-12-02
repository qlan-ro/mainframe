use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use rand::RngCore;

const TTL: Duration = Duration::from_secs(60);
const CAPACITY: usize = 4096;
static TICKETS: LazyLock<Mutex<HashMap<String, Ticket>>> = LazyLock::new(Mutex::default);

struct Ticket {
    chat_id: String,
    call_id: String,
    preview_id: String,
    expires_at: Instant,
}

impl Ticket {
    fn accepts(&self, preview_id: &str, now: Instant) -> bool {
        self.preview_id == preview_id && now < self.expires_at
    }
}

pub(super) fn issue(chat_id: String, call_id: String, preview_id: String) -> Option<String> {
    let mut tickets = TICKETS.lock().ok()?;
    let now = Instant::now();
    tickets.retain(|_, ticket| ticket.expires_at > now);
    if tickets.len() >= CAPACITY {
        return None;
    }
    let mut bytes = [0; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    let token = URL_SAFE_NO_PAD.encode(bytes);
    tickets.insert(
        token.clone(),
        Ticket {
            chat_id,
            call_id,
            preview_id,
            expires_at: now + TTL,
        },
    );
    Some(token)
}

pub(super) fn redeem(token: &str, preview_id: &str) -> Option<(String, String)> {
    let mut tickets = TICKETS.lock().ok()?;
    if !tickets.get(token)?.accepts(preview_id, Instant::now()) {
        return None;
    }
    tickets
        .remove(token)
        .map(|ticket| (ticket.chat_id, ticket.call_id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ticket_expires_at_the_deadline() {
        let expires_at = Instant::now() + TTL;
        let ticket = Ticket {
            chat_id: "chat".into(),
            call_id: "call".into(),
            preview_id: "preview".into(),
            expires_at,
        };
        assert!(ticket.accepts("preview", expires_at - Duration::from_millis(1)));
        assert!(!ticket.accepts("preview", expires_at));
    }
}
