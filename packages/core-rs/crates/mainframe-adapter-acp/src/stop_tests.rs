use super::*;

#[tokio::test]
async fn a_peer_ignoring_cancel_is_ended_as_a_forced_stop() {
    let fixture = Fixture::new();
    let s = fixture.session(false);
    let mut rx = start(s.as_ref()).await;
    s.send_message("stuck".into(), vec![], None).await.unwrap();
    let form = event(&mut rx).await;
    assert_eq!(form["toolName"], "AskUserQuestion");
    s.interrupt().await.unwrap();
    assert_eq!(event(&mut rx).await["cancel"], form["requestId"]);
    let forced = tokio::time::timeout(Duration::from_secs(15), rx.recv())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(forced, "force-stopping");
    assert_eq!(event(&mut rx).await, json!({"exit":null}));
    assert!(!s.is_spawned());
}
