//! What an accepted offer carries: the chat at that moment, and nothing its
//! owner has not agreed to.

use super::super::super::tests::bot_exchanges::{deleted, record};
use super::super::super::tests::git;
use super::support::{Offer, World};
use reqwest::StatusCode;
use serde_json::{Value, json};

async fn accepted(world: &World) -> Offer {
    let offer = world.offer().await;
    world.accept(&offer).await;
    offer
}

/// Held up without a trace: nothing is kept and the chat goes on.
async fn held_up(world: &World, offer: &Offer, by: &str) -> Value {
    let answer = world.prepare(offer).await;
    assert_eq!(
        (&answer["state"], &answer["by"]),
        (&json!("blocked"), &json!(by))
    );
    assert_eq!(world.kept_files(), 0, "{by}");
    assert_eq!(world.outgoing().await[0]["prepared"], false, "{by}");
    let manager = &world.owner.ctx.chat.chat_manager;
    assert!(manager.lock_idle_for_move(world.chat()).await.is_ok());
    answer
}

#[tokio::test]
async fn nothing_is_sent_before_the_chat_is_prepared() {
    let world = World::trusted().await;
    let offer = accepted(&world).await;
    let (sent, _) = world.open(&offer).await;
    assert_eq!(sent.0, StatusCode::CONFLICT, "{}", sent.1);
}

#[tokio::test]
async fn what_was_said_changed_and_committed_after_the_offer_goes_along() {
    let world = World::trusted().await;
    let adapter = world.start_session().await;
    world.say("Before the offer").await.unwrap();
    world.answer(&adapter, "Noted");
    let offer = world.offer().await;
    world.say("Also fix sign-out").await.unwrap();
    world.answer(&adapter, "Sign-out is fixed too");
    std::fs::write(world.mac.join("signout.txt"), "committed later").unwrap();
    git(&world.mac, &["add", "signout.txt"]);
    git(&world.mac, &["commit", "-qm", "later"]);
    std::fs::write(world.mac.join("draft.txt"), "not even staged").unwrap();
    world.accept(&offer).await;

    let (checkout, said) = world.received(&offer).await;
    assert!(said.contains("Sign-out is fixed too"), "{said}");
    let read = |name: &str| std::fs::read_to_string(checkout.join(name)).unwrap();
    assert_eq!(read("signout.txt"), "committed later");
    assert_eq!(read("draft.txt"), "not even staged");
}

#[tokio::test]
async fn a_file_that_stayed_behind_goes_only_after_its_owner_says_so() {
    let world = World::trusted().await;
    let offer = accepted(&world).await;
    let exclude = world.mac.join(".git/info/exclude");
    std::fs::write(&exclude, "").unwrap();
    let answer = held_up(&world, &offer, "review").await;
    assert_eq!(answer["unseen"]["excluded"]["items"], json!(["secret.txt"]));
    assert_eq!(answer["unseen"]["secrets"]["total"], 0);

    let stale = world.reviewed().await["check"].clone();
    std::fs::write(world.mac.join("api.env"), "TOKEN=1").unwrap();
    let answer = held_up(&world, &offer, "review").await;
    assert_eq!(answer["unseen"]["secrets"]["items"], json!(["api.env"]));
    let (_, refused) = world.confirm_as(&offer, &stale).await;
    assert_eq!(refused["by"], "review", "it changed since they looked");
    assert_eq!(world.kept_files(), 0);

    let (status, ready) = world.confirm(&offer).await;
    assert_eq!((status, &ready["state"]), (StatusCode::OK, &json!("ready")));
    let (checkout, _) = world.received(&offer).await;
    assert!(checkout.join("secret.txt").exists());
}

#[tokio::test]
async fn putting_a_file_out_of_the_way_again_is_enough() {
    let world = World::trusted().await;
    let offer = accepted(&world).await;
    let exclude = world.mac.join(".git/info/exclude");
    std::fs::write(&exclude, "").unwrap();
    held_up(&world, &offer, "review").await;
    std::fs::write(&exclude, "secret.txt\n").unwrap();
    let (checkout, _) = world.received(&offer).await;
    assert!(!checkout.join("secret.txt").exists());
}

#[tokio::test]
async fn a_new_kind_of_loss_waits_for_the_owner() {
    let world = World::trusted().await;
    let offer = accepted(&world).await;
    let asked = vec![deleted("Is it live?", Some("2"))];
    record(&world.owner, world.chat(), asked).await;
    let answer = held_up(&world, &offer, "review").await;
    assert_eq!(answer["unseen"]["losses"], json!(["botAnswer"]));
    let review = format!("POST {}/offer-review", world.origin());
    let review = world.owner.data(&review, "").await;
    assert_eq!(
        review["unseen"], answer["unseen"],
        "the review names it too"
    );
    assert_eq!(world.confirm(&offer).await.1["state"], "ready");
}

#[tokio::test]
async fn what_cannot_travel_holds_the_chat_up_until_it_is_fixed() {
    let world = World::trusted().await;
    let offer = accepted(&world).await;
    let (link, large) = (world.mac.join("link"), world.mac.join("large.bin"));
    let merge = world.mac.join(".git/MERGE_HEAD");

    std::os::unix::fs::symlink("file.txt", &link).unwrap();
    let answer = held_up(&world, &offer, "files").await;
    assert_eq!(answer["code"], "move_symlink");
    assert!(answer["message"].as_str().unwrap().contains("link"));
    std::fs::remove_file(link).unwrap();

    let file = std::fs::File::create(&large).unwrap();
    file.set_len(65 * 1024 * 1024).unwrap();
    assert_eq!(
        held_up(&world, &offer, "size").await["code"],
        "move_too_large"
    );
    std::fs::remove_file(large).unwrap();

    std::fs::write(&merge, "").unwrap();
    held_up(&world, &offer, "git").await;
    std::fs::remove_file(merge).unwrap();

    let origin = world.mac.parent().unwrap().join("origin.git");
    let away = origin.with_extension("away");
    std::fs::rename(&origin, &away).unwrap();
    held_up(&world, &offer, "git").await;
    std::fs::rename(&away, &origin).unwrap();
    assert_eq!(world.transfer(&offer).await["state"], "arrived");
}

#[tokio::test]
async fn a_file_the_owner_left_out_stays_behind_and_both_sides_are_told() {
    let world = World::trusted().await;
    let link = [(world.chat().to_owned(), "issue:p1:i1".to_owned())];
    let db = &world.owner.ctx.core.db;
    let linked = db.call(move |db| db.chats.import_task_keys(&link));
    assert_eq!(linked.await.unwrap().len(), 1);
    std::fs::write(world.mac.join(".env"), "TOKEN=1").unwrap();
    let offer = world.offer_without(&[".env"]).await;
    std::fs::write(world.mac.join(".env"), "TOKEN=2").unwrap();
    world.accept(&offer).await;

    let arrival = world.transfer(&offer).await;
    assert_eq!(arrival["leftOut"], json!([".env"]));
    let taken = world.take_over(&offer).await;
    let checkout = world.checkout(&taken).await;
    assert_eq!(checkout["leftOut"], json!([".env"]));
    let copy = std::path::PathBuf::from(checkout["path"].as_str().unwrap());
    assert!(!copy.join(".env").exists());

    world.decide("olivia", &offer, "complete").await;
    let chat = world.activate(&taken, None).await.1;
    assert_eq!(chat["taskKey"], "issue:p1:i1", "both can open that task");
    let complete = json!({"offerId": offer.id()});
    let link = world.owner.data(&world.at("complete"), complete).await;
    assert_eq!(link["leftOut"], json!([".env"]));
    assert!(world.mac.join(".env").exists());
}
