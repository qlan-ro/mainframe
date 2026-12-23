use super::*;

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
async fn a_large_first_frame_reports_progress_before_it_is_complete() {
    let live = Live::new().await;
    let (mut a, mut b) = live.pair().await;
    let rows: Vec<_> = (0..20)
        .map(|n| json!({"text":n.to_string().repeat(30_000)}))
        .collect();
    let bytes = serde_json::to_vec(&json!({"revision":"v1","title":"chat","rows":rows})).unwrap();
    let send = async {
        let request = a.request().await.unwrap();
        let mut last = Snapshot::default();
        a.respond(&mut last, request, &bytes).await.unwrap();
    };
    let receive = async {
        let mut last = Snapshot::default();
        let mut parts = 1;
        loop {
            if let Some(frame) = b.next_frame(&mut last).await.unwrap() {
                return (parts, frame);
            }
            parts += 1;
        }
    };
    let ((), (parts, frame)) = tokio::join!(send, receive);
    assert!(parts > 20, "{parts} parts");
    assert_eq!(
        serde_json::from_slice::<Value>(&frame).unwrap(),
        serde_json::from_slice::<Value>(&bytes).unwrap()
    );
}

#[tokio::test]
async fn repeated_polls_write_nothing() {
    let live = Live::new().await;
    let changes = || live.h.store.transact(|tx| Ok(tx.total_changes()));
    let before = changes().await.unwrap();
    for _ in 0..3 {
        live.poll().await;
    }
    assert_eq!(changes().await.unwrap(), before);
}
