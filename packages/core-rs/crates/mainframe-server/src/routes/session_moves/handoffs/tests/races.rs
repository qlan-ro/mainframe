//! Two things at once around an acceptance. Whatever wins, the chat has one
//! owner and nothing said or changed is lost.

use super::support::World;
use reqwest::StatusCode;
use serde_json::{Value, json};

const MOVE: &str = "move_123456789012345678901";

#[tokio::test]
async fn a_turn_that_runs_at_acceptance_is_waited_for_and_goes_along() {
    let world = World::trusted().await;
    let adapter = world.start_session().await;
    world.say("Before the offer").await.unwrap();
    world.answer(&adapter, "Noted");
    let offer = world.offer().await;
    world.say("One more thing").await.unwrap();
    world.accept(&offer).await;
    let busy = world.prepare(&offer).await;
    assert_eq!(
        (&busy["by"], &busy["message"]),
        (&json!("busy"), &json!("working"))
    );
    assert_eq!(world.kept_files(), 0);
    world.answer(&adapter, "Done with that too");
    let (_, said) = world.received(&offer).await;
    assert!(said.contains("Done with that too"), "{said}");
}

#[tokio::test]
async fn a_message_sent_while_the_chat_is_prepared_is_carried_or_refused() {
    let world = World::trusted().await;
    let adapter = world.start_session().await;
    world.say("Before the offer").await.unwrap();
    world.answer(&adapter, "Noted");
    let offer = world.offer().await;
    world.accept(&offer).await;
    let (sent, answer) = tokio::join!(world.say("Just in time"), world.prepare(&offer));
    match sent {
        Ok(()) => {
            assert_eq!(answer["by"], "busy");
            world.answer(&adapter, "Got it");
        }
        Err(refused) => {
            assert_eq!(answer["state"], "ready");
            assert!(refused.contains("on its way to a teammate"), "{refused}");
        }
    }
    let carried = sent_is_carried(&world, &offer).await;
    assert_eq!(carried, answer["by"] == "busy");
}

async fn sent_is_carried(world: &World, offer: &super::support::Offer) -> bool {
    world.received(offer).await.1.contains("Just in time")
}

#[tokio::test]
async fn once_prepared_the_copy_is_final_and_the_chat_rests() {
    let mut world = World::trusted().await;
    let offer = world.offer().await;
    world.accept(&offer).await;
    assert_eq!(world.prepare(&offer).await["state"], "ready");
    std::fs::write(world.mac.join("file.txt"), "edited in an editor").unwrap();
    assert_eq!(
        world.prepare(&offer).await["state"],
        "ready",
        "a lost reply"
    );
    let refused = world.say("And another thing").await.unwrap_err();
    assert!(refused.contains("Take it back"), "{refused}");
    world.restart_owner().await;
    assert!(world.say("After a restart").await.is_err());

    let (checkout, _) = world.received(&offer).await;
    let copy = std::fs::read_to_string(checkout.join("file.txt")).unwrap();
    assert_eq!(copy, "fourth");
    let here = std::fs::read_to_string(world.mac.join("file.txt")).unwrap();
    assert_eq!(
        here, "edited in an editor",
        "later edits stay in the folder"
    );
}

#[tokio::test]
async fn taking_a_prepared_chat_back_makes_it_an_ordinary_chat_again() {
    let world = World::trusted().await;
    let adapter = world.start_session().await;
    world.say("Before the offer").await.unwrap();
    world.answer(&adapter, "Noted");
    let offer = world.offer().await;
    world.accept(&offer).await;
    assert_eq!(world.prepare(&offer).await["state"], "ready");
    world.take_back(&offer, "withdraw").await;
    assert_eq!(world.kept_files(), 0);
    world.say("Where were we?").await.unwrap();
    let late = json!({"offerId":offer.id()});
    let (status, _) = world.owner.send(&world.at("prepare"), late).await;
    assert_eq!(status, StatusCode::CONFLICT, "the offer is over");
}

async fn commit(world: &World, check: &Value) -> StatusCode {
    let link =
        json!({"workerId":"w","projectId":"p","moveId":MOVE,"fingerprint":check["fingerprint"]});
    let route = format!("POST {}/commit", world.origin());
    let body = json!({"link":link,"check":check});
    world.owner.send(&route, body).await.0
}

#[tokio::test]
async fn accepting_and_moving_at_once_leaves_one_of_them() {
    let world = World::trusted().await;
    let offer = world.offer().await;
    let check = world.reviewed().await["check"].clone();
    world.accept(&offer).await;
    let supersede = format!("/v1/projects/northwind/handoffs/{}/supersede", offer.id());
    let (status, refused) = world.cloud("james", "POST", &supersede, json!({})).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(refused["code"], "handoff_accepted");
    let (ready, moved) = tokio::join!(world.prepare(&offer), commit(&world, &check));
    assert_eq!(moved, StatusCode::CONFLICT, "it is still offered");
    assert_eq!(ready["state"], "ready");
    assert_eq!(world.transfer(&offer).await["state"], "arrived");
}

#[tokio::test]
async fn a_pending_offer_makes_way_for_a_move() {
    let world = World::trusted().await;
    let offer = world.offer().await;
    let check = world.reviewed().await["check"].clone();
    assert_eq!(commit(&world, &check).await, StatusCode::CONFLICT);
    world.take_back(&offer, "supersede").await;
    let accept = format!("/v1/projects/northwind/handoffs/{}/accept", offer.id());
    let (status, _) = world.cloud("olivia", "POST", &accept, json!({})).await;
    assert_eq!(status, StatusCode::CONFLICT, "too late to accept");
    assert_eq!(commit(&world, &check).await, StatusCode::OK);
}

#[tokio::test]
async fn an_offer_that_ends_while_it_is_prepared_leaves_nothing_resting() {
    let world = World::trusted().await;
    let adapter = world.start_session().await;
    world.say("Before the offer").await.unwrap();
    world.answer(&adapter, "Noted");
    let offer = world.offer().await;
    world.accept(&offer).await;
    let body = json!({"offerId":offer.id()});
    let prepare = world.at("prepare");
    let preparing = world.owner.send(&prepare, &body);
    let (_, ()) = tokio::join!(preparing, world.take_back(&offer, "withdraw"));
    assert_eq!(world.kept_files(), 0);
    assert_eq!(world.outgoing().await, json!([]));
    world.say("Still mine").await.unwrap();
}
