use super::*;
fn sdp(setup: &str) -> String {
    let fingerprint = ["AB"; 32].join(":");
    [
        "v=0", "o=- 12345 2 IN IP4 127.0.0.1", "s=-", "t=0 0",
        "a=group:BUNDLE 0", "a=extmap-allow-mixed", "a=msid-semantic: WMS",
        "m=application 45678 UDP/DTLS/SCTP webrtc-datachannel", "c=IN IP4 192.0.2.1",
        "a=candidate:100 1 udp 2122260223 192.0.2.1 45678 typ host generation 0 ufrag abcd network-cost 999",
        "a=ice-ufrag:abcd", "a=ice-pwd:abcdefghijklmnopqrstuvwxyz", "a=ice-options:trickle",
        &format!("a=fingerprint:sha-256 {fingerprint}"), &format!("a=setup:{setup}"),
        "a=mid:0", "a=sctp-port:5000", "a=max-message-size:262144", "",
    ].join("\r\n")
}

#[tokio::test]
async fn no_address_exchange() {
    let live = Live::new().await;
    let path = format!("{}/signals", live.base);
    let sdp = sdp("actpass");
    assert_eq!(
        live.team
            .olivia
            .post(&path, json!({"sdp":sdp}))
            .await
            .status,
        StatusCode::NOT_FOUND
    );
    live.team
        .olivia
        .post(&format!("{}/relay", live.base), json!({"sdp":sdp}))
        .await
        .fails(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body");
}

#[tokio::test]
async fn source_rotation_ends_the_old_stream_and_rejects_the_previous_credential() {
    let live = Live::new().await;
    let (mut owner, _viewer) = live.pair().await;
    let path = format!("{}/source", live.base);
    live.team
        .olivia
        .post(&path, json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    let ticket = live.team.james.post(&path, json!({})).await.str("ticket");
    assert!(
        timeout(Duration::from_secs(1), owner.request())
            .await
            .unwrap()
            .is_err()
    );
    let app = live.h.anonymous();
    for (token, source) in [(&live.ticket, SOURCE), (&ticket, "branch_wrong")] {
        let body = json!({"ticket":token,"action":"end","sourceId":source});
        app.post("/v1/branch-source", body)
            .await
            .fails(StatusCode::NOT_FOUND, "share_not_found");
    }
    live.team.olivia.get(&live.base).await.data();
    app.post(
        "/v1/branch-source",
        json!({"ticket":ticket,"action":"end","sourceId":SOURCE}),
    )
    .await
    .data();
    live.team
        .olivia
        .get(&live.base)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
}

#[tokio::test]
async fn verified_inviter_blocks_a_changed_directory_key_even_on_the_first_stream() {
    let live = Live::new().await;
    let mut grant = live.grant().await;
    let inviter = &mut grant.binding.owner;
    let directory = format!("{NORTHWIND}/members/{}/keys", inviter.membership_id);
    assert!(
        live.team
            .olivia
            .list(&directory)
            .await
            .contains(&json!(inviter.public_key))
    );
    let expected = Device::fingerprint(&inviter.public_key).unwrap();
    live.viewer.invite(inviter, &expected).await.unwrap();
    inviter.public_key = live.viewer.public_key();
    assert!(matches!(
        live.viewer.invite(inviter, &expected).await,
        Err(Error::KeyChanged)
    ));
    assert!(matches!(
        live.viewer
            .connect(&live.endpoint, &grant, Side::Viewer)
            .await,
        Err(Error::KeyChanged)
    ));
}

#[tokio::test]
async fn same_ticket_cannot_join_a_second_stream() {
    let live = Live::new().await;
    let g = live.grant().await;
    let (owner, viewer) = live.connect(g.clone()).await;
    let (mut a, mut b) = (owner.unwrap(), viewer.unwrap());
    assert!(
        timeout(
            Duration::from_secs(1),
            live.viewer.connect(&live.endpoint, &g, Side::Viewer)
        )
        .await
        .unwrap()
        .is_err()
    );
    frame(&mut a, &mut b).await;
}

#[tokio::test]
async fn the_author_can_watch_from_another_device() {
    let live = Live::new().await;
    let path = format!("{}/relay", live.base);
    let response = live
        .team
        .james
        .post(&path, json!({"publicKey":live.viewer.public_key()}))
        .await;
    let (a, b) = live
        .connect(serde_json::from_value(response.data().clone()).unwrap())
        .await;
    frame(&mut a.unwrap(), &mut b.unwrap()).await;
}
