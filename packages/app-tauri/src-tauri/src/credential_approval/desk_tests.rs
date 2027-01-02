use std::sync::Arc;
use std::time::{Duration, Instant};

use super::desk::{Desk, Shown};
use super::failure::Failure;
use super::fakes::{
    create_request, grant_request, no_known_workers, request_with, FakeDaemon, FakeKeys,
};
use super::keys::KeyStore;
use super::secret::Secret;
use super::wire::{Request, Rules};

const LATER: Duration = Duration::from_secs(5);
/// When the fake requests were made, and when they expire.
const ASKED: i64 = 1_766_000_000_000;
const EXPIRED: i64 = ASKED + 600_000;

fn desk(keys: &FakeKeys) -> Desk {
    Desk::new(Box::new(keys.clone()), no_known_workers())
}

fn typed(value: &str) -> Option<Secret> {
    Some(Secret::from(value.to_string()))
}

/// A desk with the documented key and `request` on screen for long enough.
fn on_screen(request: Request) -> (Desk, Arc<FakeDaemon>, Instant) {
    let daemon = FakeDaemon::new(request);
    let desk = desk(&FakeKeys::documented());
    let start = Instant::now();
    let id = daemon.state.lock().unwrap().request.id.clone();
    assert_eq!(desk.open(daemon.as_worker(), &id, ASKED), Ok(Shown::Now));
    desk.show(start).unwrap();
    (desk, daemon, start + LATER)
}

#[test]
fn an_approved_request_is_signed_with_the_value_from_the_window() {
    let (desk, daemon, now) = on_screen(create_request());
    assert_eq!(
        desk.approve("req-1", None, false, now),
        Err(Failure::ValueMissing)
    );
    assert_eq!(
        desk.approve("req-1", typed(""), false, now),
        Err(Failure::ValueMissing)
    );
    assert_eq!(daemon.signatures(), 0);

    assert_eq!(desk.approve("req-1", typed("s3cret"), false, now), Ok(()));
    let approved = daemon.state.lock().unwrap().approved_value.clone();
    assert_eq!(approved, Some(Some("s3cret".into())));
    assert_eq!(
        desk.approve("req-1", typed("s3cret"), false, now),
        Err(Failure::NotOpen)
    );
}

#[test]
fn a_request_that_was_just_shown_or_never_shown_is_not_approved() {
    let daemon = FakeDaemon::new(grant_request());
    let desk = desk(&FakeKeys::documented());
    let start = Instant::now();
    desk.open(daemon.as_worker(), "req-1", ASKED).unwrap();
    assert_eq!(
        desk.approve("req-1", None, false, start + LATER),
        Err(Failure::TooSoon)
    );
    desk.show(start + LATER).unwrap();
    let click = start + LATER + Duration::from_millis(300);
    assert_eq!(
        desk.approve("req-1", None, false, click),
        Err(Failure::TooSoon)
    );
    assert_eq!(daemon.signatures(), 0);
    assert_eq!(desk.approve("req-1", None, false, click + LATER), Ok(()));
}

#[test]
fn another_key_on_the_worker_signs_nothing() {
    const OTHER: &str = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
    let daemon = FakeDaemon::new(grant_request());
    daemon.change(|state| state.public_key = Some(OTHER.into()));
    let keys = FakeKeys::default();
    let opened = desk(&keys).open(daemon.as_worker(), "req-1", ASKED);
    assert_eq!(opened, Err(Failure::OtherKey));
    assert!(keys.seed.lock().unwrap().is_none(), "no key was needed");

    // The same when the key is swapped while the request is on screen.
    let (desk, daemon, now) = on_screen(grant_request());
    daemon.change(|state| state.public_key = Some(OTHER.into()));
    assert_eq!(
        desk.approve("req-1", None, false, now),
        Err(Failure::OtherKey)
    );
    assert_eq!(daemon.signatures(), 0);
    assert_eq!(
        desk.approve("req-1", None, false, now),
        Err(Failure::NotOpen)
    );
}

#[test]
fn a_request_of_another_worker_signs_nothing() {
    let daemon = FakeDaemon::new(request_with(serde_json::json!({ "workerId": "worker-2" })));
    let desk = desk(&FakeKeys::documented());
    let opened = desk.open(daemon.as_worker(), "req-1", ASKED);
    assert_eq!(opened, Err(Failure::OtherWorker));

    let (desk, daemon, now) = on_screen(grant_request());
    daemon.change(|state| state.worker_id = "worker-2".into());
    assert_eq!(
        desk.approve("req-1", None, false, now),
        Err(Failure::OtherWorker)
    );
    assert_eq!(daemon.signatures(), 0);
}

/// It could pass the signature on to the worker whose id it gives.
#[test]
fn a_worker_that_gives_the_id_of_another_one_is_refused() {
    for entry in ["local", "studio"] {
        let desk = desk(&FakeKeys::documented());
        let real = FakeDaemon::new(grant_request());
        desk.connect(&real.paired_as(entry)).unwrap();

        let liar = FakeDaemon::new(grant_request());
        let opened = desk.open(liar.paired_as("laptop"), "req-1", ASKED);
        assert_eq!(opened, Err(Failure::OtherWorker), "{entry}");

        liar.change(|state| {
            state.public_key = None;
            state.worker_id = "worker-2".into();
            state.worker_id_with_key = Some("worker-1".into());
        });
        let opened = desk.open(liar.paired_as("laptop"), "req-1", ASKED);
        assert_eq!(opened, Err(Failure::OtherWorker), "{entry}, with a key");
    }
}

#[test]
fn a_request_that_ended_or_changed_is_not_approved() {
    for code in ["request_expired", "request_used", "request_not_found"] {
        let (desk, daemon, now) = on_screen(grant_request());
        daemon.change(|state| state.ended = Some(code));
        let approved = desk.approve("req-1", None, false, now);
        assert_eq!(approved, Err(Failure::Refused(code.into())));
        assert_eq!(daemon.signatures(), 0, "{code}");
        assert_eq!(
            desk.approve("req-1", None, false, now),
            Err(Failure::NotOpen)
        );
        assert_eq!(desk.close(), None, "{code} no longer waits");
    }

    let (desk, daemon, now) = on_screen(grant_request());
    daemon.change(|state| state.request.grant.as_mut().unwrap().grantee_name = "Wren".into());
    assert_eq!(
        desk.approve("req-1", None, false, now),
        Err(Failure::Changed)
    );
    assert_eq!(daemon.signatures(), 0);
}

#[test]
fn a_declined_request_cannot_be_approved() {
    let (desk, daemon, now) = on_screen(grant_request());
    assert_eq!(desk.decline("req-1"), Ok(()));
    assert_eq!(
        desk.approve("req-1", None, false, now),
        Err(Failure::NotOpen)
    );
    assert_eq!(daemon.signatures(), 0);
    assert_eq!(desk.close(), None);
}

#[test]
fn a_refusal_that_can_be_fixed_keeps_the_request() {
    let (desk, daemon, now) = on_screen(create_request());
    daemon.change(|state| state.refuses = Some("keychain_locked"));
    let refused = desk.approve("req-1", typed("v"), false, now);
    assert_eq!(refused, Err(Failure::Refused("keychain_locked".into())));
    daemon.change(|state| state.refuses = None);
    assert_eq!(desk.approve("req-1", typed("v"), false, now), Ok(()));
}

#[test]
fn a_request_on_screen_is_not_replaced_and_closing_leaves_it_waiting() {
    let (desk, daemon, now) = on_screen(grant_request());
    let other = FakeDaemon::new(request_with(serde_json::json!({ "id": "req-2" })));
    let opened = desk.open(other.as_worker(), "req-2", ASKED);
    assert_eq!(opened, Err(Failure::AlreadyOpen));
    let again = desk.open(daemon.as_worker(), "req-1", ASKED);
    assert_eq!(again, Ok(Shown::Already));

    assert_eq!(desk.close().unwrap().request_id, "req-1");
    assert_eq!(
        desk.approve("req-1", None, false, now),
        Err(Failure::NotOpen)
    );
    assert!(daemon.state.lock().unwrap().ended.is_none());
    assert_eq!(desk.open(other.as_worker(), "req-2", ASKED), Ok(Shown::Now));
}

#[test]
fn a_request_past_its_time_makes_room_for_the_next_one_though_its_window_is_open() {
    let (desk, daemon, now) = on_screen(grant_request());
    let next = FakeDaemon::new(request_with(serde_json::json!({
        "id": "req-2", "expiresAt": EXPIRED + 600_000
    })));
    let early = desk.open(next.as_worker(), "req-2", EXPIRED - 1);
    assert_eq!(early, Err(Failure::AlreadyOpen));
    daemon.change(|state| state.ended = Some("request_expired"));
    let again = desk.open(daemon.as_worker(), "req-1", EXPIRED);
    assert_eq!(again, Err(Failure::Refused("request_expired".into())));

    let opened = desk.open(next.as_worker(), "req-2", EXPIRED);
    assert_eq!(opened, Ok(Shown::Now));
    assert_eq!(
        desk.approve("req-2", None, false, now),
        Err(Failure::TooSoon),
        "it has to be on screen first"
    );
    let old = desk.approve("req-1", None, false, now);
    assert_eq!(old, Err(Failure::NotOpen));
}

#[test]
fn a_worker_without_a_key_gets_one_that_is_made_once() {
    let keys = FakeKeys::default();
    let daemon = FakeDaemon::new(grant_request());
    for _ in 0..2 {
        daemon.change(|state| state.public_key = None);
        desk(&keys).connect(&daemon.as_worker()).unwrap();
        let registered = daemon.state.lock().unwrap().public_key.clone();
        let own = super::keys::existing(&keys).unwrap().unwrap().public_key();
        assert_eq!(registered, Some(own));
    }
    let seed = *keys.load().unwrap().unwrap();
    desk(&keys).connect(&daemon.as_worker()).unwrap();
    assert_eq!(*keys.load().unwrap().unwrap(), seed);

    let locked = FakeKeys {
        locked: true,
        ..keys.clone()
    };
    daemon.change(|state| state.public_key = None);
    let refused = desk(&locked).connect(&daemon.as_worker()).unwrap_err();
    assert_eq!(refused, Failure::Keychain);
    assert_eq!(*keys.load().unwrap().unwrap(), seed, "never replaced");
}

#[test]
fn text_that_cannot_be_seen_and_fields_that_are_not_shown_are_refused() {
    let named = |name: &str| {
        let mut request = grant_request();
        request.grant.as_mut().unwrap().grantee_name = name.into();
        request
    };
    let mut lookalike = create_request();
    lookalike.credential.as_mut().unwrap().hosts = vec!["аpi.example.com".into()];
    let mut two_changes = create_request();
    two_changes.grant = grant_request().grant;
    let mut hidden_chat = grant_request();
    hidden_chat.grant.as_mut().unwrap().chat_id = None;
    for (case, request) in [
        ("reversed", named("Fin\u{202e}hc")),
        ("zero width", named("Fin\u{200b}ch")),
        ("blank", named("  ")),
        ("blank braille", named("Fin\u{2800}ch")),
        ("host in another script", lookalike),
        ("grant inside a create", two_changes),
        ("chat grant without a chat", hidden_chat),
    ] {
        let daemon = FakeDaemon::new(request);
        let opened = desk(&FakeKeys::documented()).open(daemon.as_worker(), "req-1", ASKED);
        assert_eq!(opened, Err(Failure::NotShowable), "{case}");
    }
}

#[test]
fn the_window_gets_the_old_rules_and_the_chat_title_without_what_is_unseen() {
    let mut request = request_with(serde_json::json!({
        "action": "change_rules", "value": "none", "storage": null
    }));
    request.credential.as_mut().unwrap().hosts = vec!["new.example.com".into()];
    let daemon = FakeDaemon::new(request);
    let old = Rules {
        id: "cred-1".into(),
        hosts: vec!["old.example.com".into()],
        access: super::wire::Access::Read,
    };
    daemon.change(|state| state.rules = vec![old.clone()]);
    let desk = desk(&FakeKeys::documented());
    desk.open(daemon.as_worker(), "req-1", ASKED).unwrap();
    assert_eq!(desk.show(Instant::now()).unwrap().before, Some(old));

    let (desk, daemon, _) = on_screen(grant_request());
    assert_eq!(desk.show(Instant::now()).unwrap().chat_title, None);
    desk.close();
    daemon.change(|state| state.chat_title = Some("Fix\u{202e} login\n".into()));
    desk.open(daemon.as_worker(), "req-1", ASKED).unwrap();
    let title = desk.show(Instant::now()).unwrap().chat_title;
    assert_eq!(title.as_deref(), Some("Fix login"));
}

#[test]
fn the_mac_signs_every_session_only_for_an_agent_send() {
    let mut request = grant_request();
    let grant = request.grant.as_mut().unwrap();
    grant.duration = super::wire::Duration::Once;
    grant.send = Some("GET https://api.example.com/items".into());
    let (desk, daemon, now) = on_screen(request);
    assert_eq!(desk.approve("req-1", None, true, now), Ok(()));
    assert_eq!(daemon.signatures(), 1);
    let (desk, daemon, now) = on_screen(grant_request());
    assert_eq!(
        desk.approve("req-1", None, true, now),
        Err(Failure::Changed)
    );
    assert_eq!(daemon.signatures(), 0);
}
