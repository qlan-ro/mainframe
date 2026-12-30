use super::*;

#[tokio::test]
async fn rejected_mode_writes_preserve_base_mode() {
    let s = session();
    spawned_with_stdin(&s);
    s.set_stdin_for_test(None);
    assert!(matches!(
        s.set_plan_mode(true).await,
        Err(AdapterError::NotSpawned(_))
    ));
    let (tx, mut rx) = StdinTx::channel(1);
    tx.try_write(b"backlog".to_vec()).unwrap();
    s.set_stdin_for_test(Some(tx));
    assert!(matches!(
        s.set_permission_mode(ExecutionMode::Yolo).await,
        Err(AdapterError::StdinFull(_))
    ));
    assert!(matches!(
        s.set_plan_mode(true).await,
        Err(AdapterError::StdinFull(_))
    ));
    rx.try_recv().unwrap();
    s.set_plan_mode(false).await.unwrap();
    assert_eq!(read_json(&mut rx)["request"]["mode"], "default");
    drop(rx);
    assert!(matches!(
        s.set_permission_mode(ExecutionMode::Yolo).await,
        Err(AdapterError::NotSpawned(_))
    ));
}
