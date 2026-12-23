use super::support::World;
use reqwest::StatusCode;
use serde_json::{Value, json};

async fn confirm(worker: &crate::routes::route_test_support::RouteClient) -> Value {
    let listed = worker.data("GET /api/relay/unverified", "").await;
    let item = listed[0].clone();
    let peer = json!({"userId":item["userId"],"membershipId":item["membershipId"],
        "publicKey":item["publicKey"]});
    let request = worker
        .request("POST /api/relay/trust")
        .header("content-type", "application/json");
    let sent = request.body(peer.to_string()).send().await.unwrap();
    assert_eq!(sent.status(), StatusCode::OK);
    item
}

#[tokio::test]
async fn nothing_is_sent_until_both_people_confirmed_a_new_device() {
    for personal in [true, false] {
        let world = World::strangers(personal).await;
        let offer = world.offer().await;
        world.accept(&offer).await;
        assert_eq!(world.prepare(&offer).await["state"], "ready");
        let (sent, received) = world.open(&offer).await;
        assert_eq!(
            (sent.0, received.0),
            (StatusCode::CONFLICT, StatusCode::CONFLICT)
        );
        assert_eq!(received.1["reason"], "unverified");
        assert_eq!(sent.1["code"], received.1["code"], "one code to compare");
        assert_eq!(received.1["peer"]["membershipId"], json!(world.ana));
        assert_eq!(world.arrival(&offer).await, Value::Null);

        let seen = confirm(&world.recipient).await;
        assert_eq!(
            (&seen["role"], &seen["sourceId"]),
            (&json!("owner"), &Value::Null)
        );
        let (_, received) = world.open(&offer).await;
        assert_eq!(received.1["reason"], "waiting-for-owner");
        let seen = confirm(&world.owner).await;
        assert_eq!(seen["handoffId"], offer.id());
        assert_eq!(world.transfer(&offer).await["state"], "arrived");
    }
}

#[tokio::test]
async fn only_the_member_who_was_chosen_gets_the_chat() {
    let world = World::trusted().await;
    let offer = world.offer().await;
    world.accept(&offer).await;
    assert_eq!(world.prepare(&offer).await["state"], "ready");
    let eve = world.join("eve").await;
    let relay = format!("/v1/projects/northwind/handoffs/{}/relay", offer.id());
    let owner = world.owner.data("GET /api/projects/handoffs", "").await;
    let key = json!({"publicKey": owner["publicKey"]});
    let (status, _) = world.cloud("eve", "POST", &relay, key).await;
    assert!(status.is_client_error());

    let grant = world.recipient_grant(&offer).await;
    let source = world.grants(&offer).await[0].clone();
    let reason = "This connection belongs to another hand-off.";
    let refused = (
        StatusCode::CONFLICT,
        json!({"success":false,"error":reason}),
    );
    for (field, value) in [
        ("/binding/viewer/membershipId", eve.as_str()),
        ("/binding/resourceId", "another_offer_12345678901"),
        ("/binding/revision", "earlier"),
        ("/binding/projectId", "southwind"),
        ("/binding/kind", "share"),
    ] {
        let mut forged = source.clone();
        *forged.pointer_mut(field).unwrap() = json!(value);
        let (sent, _) = world.open_with(&offer, &forged, &json!(null)).await;
        assert_eq!(sent, refused, "{field}");
        let mut forged = grant.clone();
        *forged.pointer_mut(field).unwrap() = json!(value);
        let (_, received) = world.open_with(&offer, &json!(null), &forged).await;
        assert_eq!(received, refused, "{field}");
    }
    assert_eq!(world.arrival(&offer).await, Value::Null);
}
