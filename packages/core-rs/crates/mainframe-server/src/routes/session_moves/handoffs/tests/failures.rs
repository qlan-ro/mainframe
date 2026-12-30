use super::support::World;
use mainframe_branch_channel::{Device, Grant, Side};
use rand::Rng as _;
use reqwest::StatusCode;
use serde_json::{Value, json};

#[tokio::test]
async fn a_worker_without_a_cloud_address_offers_nothing() {
    let mut world = World::trusted().await;
    let input = world.reviewed().await;
    world.restart_owner_without_cloud().await;
    let review = format!("POST {}/offer-review", world.origin());
    for (route, body) in [(review, json!("")), (world.at(""), input)] {
        let (status, refusal) = world.owner.send(&route, body).await;
        assert_eq!(
            status,
            StatusCode::SERVICE_UNAVAILABLE,
            "{route}: {refusal}"
        );
        let expected = "This worker needs a Mainframe Cloud connection to hand sessions over.";
        assert_eq!(refusal["error"], expected, "{route}");
    }
    assert_eq!(world.kept_files(), 0);
}

#[tokio::test]
async fn taking_the_chat_back_during_the_transfer_leaves_nothing() {
    let world = World::trusted().await;
    let mut big = vec![0; 30_000_000];
    rand::rng().fill_bytes(&mut big);
    std::fs::write(world.mac.join("big.bin"), big).unwrap();
    let offer = world.offer().await;
    world.accept(&offer).await;
    assert_eq!(world.prepare(&offer).await["state"], "ready");
    let (sent, received) = world.open(&offer).await;
    assert_eq!((sent.0, received.0), (StatusCode::OK, StatusCode::OK));
    assert_eq!(world.arrival(&offer).await["state"], "receiving");

    world.decide("james", &offer, "withdraw").await;
    assert_eq!(world.settled(&offer).await["state"], "failed");
    let discard = format!("POST /api/projects/handoffs/{}/discard", offer.id());
    world.recipient.data(&discard, "").await;
    assert_eq!(world.arrival(&offer).await, Value::Null);
    assert_eq!(world.arrived_files(), 0);
}

#[tokio::test]
async fn taking_the_chat_back_during_the_review_discards_the_copy() {
    let world = World::trusted().await;
    let offer = world.offer().await;
    world.accept(&offer).await;
    world.transfer(&offer).await;
    let taken = world.take_over(&offer).await;
    assert_eq!(world.worktrees(), 1);
    assert_eq!(world.incoming().await[0]["completed"], false);

    world.decide("james", &offer, "withdraw").await;
    let complete = format!("/v1/projects/northwind/handoffs/{}/complete", offer.id());
    let key = world.recipient_key().await;
    let (status, _) = world.cloud("olivia", "POST", &complete, key).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let discard = format!("POST /api/projects/handoffs/{}/discard", offer.id());
    assert_eq!(world.recipient.data(&discard, "").await, true);
    assert_eq!(world.recipient.data(&discard, "").await, false);
    assert_eq!((world.worktrees(), world.arrived_files()), (0, 0));
    assert_eq!(world.incoming().await, json!([]));
    assert_eq!(world.activate(&taken, None).await.0, StatusCode::CONFLICT);
}

#[tokio::test]
async fn a_broken_stream_starts_over_and_an_arrived_chat_needs_no_new_one() {
    let world = World::trusted().await;
    let offer = world.offer().await;
    world.accept(&offer).await;
    let grant = world.recipient_grant(&offer).await;
    let source: Grant = serde_json::from_value(world.grants(&offer).await[0].clone()).unwrap();
    let device = Device::load(&world.owner.ctx.core.data_dir).await.unwrap();
    let endpoint = world.endpoint().to_owned();
    let hang_up = async {
        drop(
            device
                .connect(&endpoint, &source, Side::Owner)
                .await
                .unwrap(),
        );
    };
    let nobody = json!(null);
    let (_, (_, received)) = tokio::join!(hang_up, world.open_with(&offer, &nobody, &grant));
    assert_eq!(received.0, StatusCode::OK, "{}", received.1);
    assert_eq!(world.settled(&offer).await["state"], "failed");

    let arrived = world.transfer(&offer).await;
    assert_eq!(arrived["state"], "arrived");
    let used = world.open_with(&offer, &nobody, &grant).await.1;
    assert_eq!(used.1["data"], arrived, "the reply was lost, not the chat");
}

#[tokio::test]
async fn a_chat_taken_over_before_a_crash_can_be_opened_later() {
    let mut world = World::trusted().await;
    let offer = world.offer().await;
    world.accept(&offer).await;
    world.transfer(&offer).await;
    let taken = world.take_over(&offer).await;
    world.decide("olivia", &offer, "complete").await;
    world.restart_recipient().await;

    let waiting = &world.incoming().await[0];
    assert_eq!(waiting["offerId"], offer.id());
    assert_eq!(waiting["localProjectId"], taken["projectId"]);
    let checkout = world.checkout(&taken).await;
    let path = std::path::PathBuf::from(checkout["path"].as_str().unwrap());
    std::fs::write(path.join("file.txt"), "looked and edited").unwrap();
    let (status, _) = world.activate(&taken, None).await;
    assert_eq!(
        status,
        StatusCode::CONFLICT,
        "it changed since the transfer"
    );
    assert_eq!(world.incoming().await[0]["completed"], true);

    world.restart_recipient().await;
    let checkout = world.checkout(&taken).await;
    let (status, chat) = world.activate(&taken, Some(&checkout)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(chat["worktreePath"], checkout["path"]);
    assert_eq!(world.incoming().await, json!([]));
}
