//! What is left when a project, a chat or a prepared copy goes away.

use super::support::World;
use mainframe_runtime::test_support::poll_until;
use reqwest::StatusCode;
use serde_json::{Value, json};
use std::time::Duration;

#[tokio::test]
async fn removing_the_project_keeps_the_offer_listed_and_its_files_gone() {
    let world = World::trusted().await;
    let offer = world.offer().await;
    world.accept(&offer).await;
    assert_eq!(world.outgoing().await[0]["chatDeleted"], false);
    assert_eq!(world.prepare(&offer).await["state"], "ready");
    assert_eq!(world.kept_files(), 1);

    world.remove_source_project().await;
    let gone = async || world.kept_files() == 0;
    let (wait, step) = (Duration::from_secs(10), Duration::from_millis(20));
    assert!(poll_until(wait, step, gone).await.is_ok(), "kept files");
    let listed = &world.outgoing().await[0];
    assert_eq!(listed["offerId"], offer.id());
    assert_eq!(listed["chatDeleted"], true);
    let (sent, _) = world.open(&offer).await;
    assert_eq!(sent.0, StatusCode::CONFLICT, "{}", sent.1);

    world.decide("james", &offer, "withdraw").await;
    let ended = json!({"offerId": offer.id()});
    assert_eq!(world.owner.data(&world.at("release"), ended).await, true);
    assert_eq!(world.outgoing().await, json!([]));
}

#[tokio::test]
async fn a_copy_that_could_not_be_prepared_can_go_to_another_project() {
    let world = World::trusted().await;
    world.breaks_imports_here();
    let offer = world.offer().await;
    world.accept(&offer).await;
    world.transfer(&offer).await;
    let first = world.incoming_project();
    let (status, _) = world.take_over_in(first, &offer).await;
    assert_ne!(status, StatusCode::OK);
    assert_eq!(world.incoming().await, json!([]));
    assert_eq!(world.arrival(&offer).await["state"], "arrived");

    let second = world.second_project().await;
    let (status, taken) = world.take_over_in(&second, &offer).await;
    assert_eq!(status, StatusCode::OK, "{taken}");
    assert_eq!(world.incoming().await[0]["localProjectId"], json!(second));
}

#[tokio::test]
async fn a_copy_without_its_worktree_is_not_marked_as_taken() {
    let world = World::trusted().await;
    let offer = world.offer().await;
    world.accept(&offer).await;
    world.transfer(&offer).await;
    let taken = world.take_over(&offer).await;
    let checkout = world.checkout(&taken).await;
    std::fs::remove_dir_all(checkout["path"].as_str().unwrap()).unwrap();
    assert_eq!(world.activate(&taken, None).await.0, StatusCode::CONFLICT);
    assert_eq!(world.incoming().await[0]["completed"], false);

    let (status, _) = world.take_over_in(world.incoming_project(), &offer).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(world.arrival(&offer).await, Value::Null);
    assert_eq!(world.transfer(&offer).await["state"], "arrived");
    world.take_over(&offer).await;
}
