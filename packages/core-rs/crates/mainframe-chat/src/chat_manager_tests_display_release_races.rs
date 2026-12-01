//! Viewers that arrive or leave while the idle display release runs: the last
//! viewer check is made under the cache lock the release decides under, and a
//! revision log a viewer kept is dropped on a later idle pass even though the
//! chat has no projection left to release.

use super::*;

/// The socket thread published the viewer after the release's state checks
/// but has not touched the chat yet, so the activity did not move. The last
/// viewer check, under the cache lock, still sees it.
#[tokio::test]
async fn a_viewer_attached_after_the_state_checks_keeps_the_display() {
    let f = fixture();
    let viewers = f.viewers.clone();
    // Check 0 is part of the state checks; check 1 is the release decision.
    f.viewers.at_check(1, move || {
        viewers.0.lock().unwrap().insert("c1".to_string());
    });

    releaser(&f.mgr).release("c1", now_ms() - 10 * MINUTE).await;

    assert!(projected(&f.mgr));
    assert_eq!(f.surface.released(), 0);
}

/// A reconnect lands between the release and its notice, so the hub keeps the
/// revision log; its resume then fails and it detaches before the projection
/// is rebuilt. Attach and detach both touched the chat, so the next idle pass
/// sends the notice again, with no projection to release.
#[tokio::test]
async fn a_log_a_viewer_kept_and_left_behind_goes_on_a_later_idle_pass() {
    let f = fixture();
    scan(&f.mgr).await;
    assert_eq!(f.surface.released(), 1);

    f.mgr.note_viewing("c1");
    f.mgr.note_viewing("c1");
    scan(&f.mgr).await;
    assert_eq!(f.surface.released(), 1, "it waits out the idle time first");

    f.mgr
        .set_last_used_at_for_test("c1", now_ms() - 60 * MINUTE);
    scan(&f.mgr).await;
    assert_eq!(f.surface.released(), 2);
    assert!(!projected(&f.mgr), "nothing was rebuilt");

    scan(&f.mgr).await;
    assert_eq!(f.surface.released(), 2, "and nothing is owed after that");
}

#[tokio::test]
async fn a_released_chat_nobody_returns_to_gets_one_notice() {
    let f = fixture();

    scan(&f.mgr).await;
    scan(&f.mgr).await;

    assert_eq!(f.surface.released(), 1);
}

#[tokio::test]
async fn a_log_stays_while_its_viewer_is_attached() {
    let f = fixture();
    scan(&f.mgr).await;
    f.mgr.note_viewing("c1");
    f.viewers.0.lock().unwrap().insert("c1".to_string());
    f.mgr
        .set_last_used_at_for_test("c1", now_ms() - 60 * MINUTE);

    scan(&f.mgr).await;
    assert_eq!(f.surface.released(), 1, "the viewer may still use it");

    f.mgr.note_viewing("c1");
    f.viewers.0.lock().unwrap().remove("c1");
    f.mgr
        .set_last_used_at_for_test("c1", now_ms() - 60 * MINUTE);
    scan(&f.mgr).await;
    assert_eq!(f.surface.released(), 2, "dropped once the viewer left");
}

#[tokio::test]
async fn viewing_codex_prevents_offload_until_the_viewer_detaches() {
    let f = fixture_with(IDLE_THRESHOLD_MS + MINUTE, true, |chat| {
        chat.adapter_id = "codex".into();
    });
    f.viewers.0.lock().unwrap().insert("c1".into());
    scan(&f.mgr).await;
    assert!(f.mgr.shared.active_chats.contains_key("c1"));

    f.viewers.0.lock().unwrap().remove("c1");
    scan(&f.mgr).await;
    assert!(!f.mgr.shared.active_chats.contains_key("c1"));
}

#[tokio::test]
async fn codex_stays_live_when_view_activity_arrives_before_the_subscription() {
    let f = fixture_with(IDLE_THRESHOLD_MS + MINUTE, true, |chat| {
        chat.adapter_id = "codex".into();
    });
    let cell = f.mgr.get_active("c1").unwrap();
    f.viewers.at_check(0, move || {
        cell.lock().unwrap().last_viewed_at = Some(now_ms());
    });

    scan(&f.mgr).await;

    assert!(f.mgr.shared.active_chats.contains_key("c1"));
}
