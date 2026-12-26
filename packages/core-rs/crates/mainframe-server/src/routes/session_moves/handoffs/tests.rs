//! Two daemons, one Cloud and its relay, all real and on loopback.

mod endings;
mod failures;
mod latest;
mod races;
mod support;
mod trust;

use super::super::tests::bot_exchanges::{deleted, record};
use mainframe_db::DatabaseManager;
use mainframe_types::{chat_patch::ChatPatch, settings::ExecutionMode};
use reqwest::StatusCode;
use serde_json::json;
use std::sync::atomic::Ordering;
use support::{DONE, World};

impl World {
    /// The owner's chat is pinned and Unattended; the recipient's chats start on Auto-Edits.
    async fn own_settings(&self) {
        let defaults = |db: &DatabaseManager| {
            let set = |field, value| db.settings.set("provider", field, value);
            set("claude.defaultMode", "acceptEdits")?;
            set("claude.defaultModel", "sonnet")
        };
        self.recipient.ctx.core.db.call(defaults).await.unwrap();
        let id = self.chat().to_owned();
        let patch = ChatPatch {
            pinned: Some(true),
            model: Some("opus".into()),
            permission_mode: Some(ExecutionMode::Yolo),
            ..Default::default()
        };
        let db = &self.owner.ctx.core.db;
        db.call(move |db| {
            db.chats
                .import_task_keys(&[(id.clone(), "todo:private".into())])?;
            db.chats.update(&id, &patch)
        })
        .await
        .unwrap();
    }
}

#[tokio::test]
async fn an_offered_chat_reaches_its_recipient_and_leaves_its_owner_read_only() {
    let world = World::trusted().await;
    world.own_settings().await;
    let offer = world.offer().await;
    assert!(!world.online(&offer).await);
    assert_eq!(world.grants(&offer).await, json!([]), "still pending");
    assert!(world.online(&offer).await, "the source answered");
    std::fs::write(world.mac.join("file.txt"), "after the offer").unwrap();

    assert_eq!(
        world.kept_files(),
        0,
        "nothing is kept before it is accepted"
    );
    world.accept(&offer).await;
    let arrival = world.transfer(&offer).await;
    assert_eq!(arrival["state"], "arrived");
    assert_eq!(arrival["title"], "Session");
    let taken = world.take_over(&offer).await;
    assert_eq!(world.take_over(&offer).await, taken, "a lost reply");
    let checkout = world.checkout(&taken).await;
    let copy = std::path::PathBuf::from(checkout["path"].as_str().unwrap());
    let text = std::fs::read_to_string(copy.join("file.txt")).unwrap();
    assert_eq!(text, "after the offer", "as it was when it was accepted");
    assert_eq!(checkout["git"]["staged"]["total"], 1);
    assert!(!copy.join("secret.txt").exists(), "ignored files stay");

    world.decide("olivia", &offer, "complete").await;
    let chat = world.activate(&taken, None).await.1;
    assert_eq!(world.activate(&taken, None).await.1["id"], chat["id"]);
    assert!(chat.get("nextStep").is_none());
    assert!(chat["taskKey"].is_null(), "the task is the owner's alone");
    assert_eq!(chat["permissionMode"], "acceptEdits", "the recipient's own");
    assert_eq!(
        (&chat["model"], &chat["pinned"]),
        (&json!("sonnet"), &json!(false))
    );
    assert_eq!(world.incoming().await, json!([]));

    let complete = json!({"offerId": offer.id()});
    let route = world.at("complete");
    let link = world.owner.data(&route, &complete).await;
    assert_eq!(link["workerId"], json!(format!("member:{}", world.bo)));
    assert_eq!(world.owner.data(&route, &complete).await, link);
    let review = format!("POST {}/offer-review", world.origin());
    let (status, _) = world.owner.send(&review, "").await;
    assert_eq!(status, StatusCode::CONFLICT, "the original is read-only");
    assert_eq!(world.kept_files(), 0);
}

#[tokio::test]
async fn cloud_never_stores_what_was_said_or_changed() {
    let world = World::trusted().await;
    let offer = world.offer().await;
    world.accept(&offer).await;
    world.transfer(&offer).await;
    let stored = world.cloud_bytes();
    for private in [DONE, "fourth", "file.txt"] {
        let found = stored
            .windows(private.len())
            .any(|bytes| bytes == private.as_bytes());
        assert!(!found, "{private}");
    }
}

#[tokio::test]
async fn a_chat_has_one_open_offer_and_cannot_also_move() {
    let world = World::trusted().await;
    let offer = world.offer().await;
    let input = world.reviewed().await;
    let (status, _) = world.owner.send(&world.at(""), &input).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let other = json!({"offerId": "another_offer_12345678901"});
    let (status, _) = world.owner.send(&world.at("sent"), &other).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let link = json!({"workerId":"w","projectId":"p","moveId":"move_123456789012345678901",
        "fingerprint":input["check"]["fingerprint"]});
    let commit = format!("POST {}/commit", world.origin());
    let body = json!({"link":link,"check":input["check"]});
    let (status, refused) = world.owner.send(&commit, body).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert!(refused["error"].as_str().unwrap().contains("Take it back"));

    world.decide("james", &offer, "withdraw").await;
    let ended = json!({"offerId": offer.id()});
    assert_eq!(world.owner.data(&world.at("release"), ended).await, true);
    assert_eq!(world.kept_files(), 0);
    world.owner.data(&world.at(""), &input).await;
}

#[tokio::test]
async fn the_review_names_a_bot_answer_that_stays_behind() {
    let world = World::trusted().await;
    let origin = world.origin();
    let chat = origin.split('/').nth(3).unwrap();
    record(&world.owner, chat, vec![deleted("Is it live?", Some("2"))]).await;
    let review = format!("POST {origin}/offer-review");
    let review = world.owner.data(&review, "").await;
    assert_eq!(
        review["unseen"]["losses"],
        json!([]),
        "nothing was agreed yet"
    );
    let loss =
        json!({"kind":"botAnswer","bot":"Finch","question":"Is it live?","reason":"unavailable"});
    assert_eq!(review["losses"], json!([loss]));
}

#[tokio::test]
async fn completing_a_hand_off_ends_the_owners_session_also_on_a_later_try() {
    let world = World::trusted().await;
    let offer = world.offer().await;
    let adapter = world.start_session().await;
    let live = adapter.live.as_ref().unwrap();
    live.refuse_kill.store(true, Ordering::SeqCst);
    world.accept(&offer).await;
    world.transfer(&offer).await;
    world.take_over(&offer).await;
    world.decide("olivia", &offer, "complete").await;
    let complete = json!({"offerId": offer.id()});
    let route = world.at("complete");

    let before = adapter.kills.load(Ordering::SeqCst);
    let link = world.owner.data(&route, &complete).await;
    assert_eq!(adapter.kills.load(Ordering::SeqCst), before + 1);
    live.refuse_kill.store(false, Ordering::SeqCst);
    assert_eq!(world.owner.data(&route, &complete).await, link);
    assert_eq!(adapter.kills.load(Ordering::SeqCst), before + 2);
}
