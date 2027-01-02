#[tokio::test]
async fn credentials_round_trip_without_exposing_secrets() {
    let (engine, _sink, _dir) = engine().await;
    engine
        .set_credential("github", "tok_123".to_string())
        .await
        .unwrap();
    assert_eq!(engine.credential_labels().await, vec!["github"]);
    let kind = engine.credential_kind("github").await.unwrap().unwrap();
    assert_eq!(
        serde_json::to_value(kind).unwrap(),
        serde_json::json!("token")
    );
    engine.delete_credential("github").await.unwrap();
    assert!(engine.credential_labels().await.is_empty());
}

#[tokio::test]
async fn start_is_idempotent_and_double_start_errors() {
    let (engine, _sink, _dir) = engine().await;
    engine.start().await.unwrap();
    let err = engine.start().await.unwrap_err();
    assert!(matches!(err, StartError::AlreadyStarted));
}

#[tokio::test]
async fn start_reconciles_live_runs_and_reattaches_agent_watches() {
    let dir = tempfile::tempdir().unwrap();
    let db_path = dir.path().join("automations.db");
    let creds = dir.path().join("automation-credentials.json");

    // Engine 1 parks the ask_agent step and is then dropped mid-wait.
    let run_id = {
        let sink = Arc::new(CollectingSink::default());
        let engine1 = build_engine(&db_path, &creds, Arc::new(ParkingAgent), sink).await;
        let created = engine1.create(standup_input("Standup")).await.unwrap();
        let run = engine1.run_manually(&created.id).await.unwrap();
        let waiting = wait_for_status(&engine1, &run.id, RunStatus::Waiting).await;
        // The chat id is durably stamped on the checkpoint entry.
        let entry = waiting.checkpoint.steps.get("agent").unwrap();
        assert_eq!(entry.chat_id.as_deref(), Some("chat-parked"));
        run.id
    };

    // Engine 2 adopts the same store: reconcile re-attaches the watch, the
    // agent completes, and the run finishes WITHOUT starting a second chat.
    let sink = Arc::new(CollectingSink::default());
    let agent = Arc::new(AdoptingAgent::default());
    let engine2 = build_engine(&db_path, &creds, agent.clone(), sink).await;
    engine2.start().await.unwrap();

    let done = wait_for_status(&engine2, &run_id, RunStatus::Succeeded).await;
    assert_eq!(done.status, RunStatus::Succeeded);
    assert_eq!(
        agent.start_calls.load(Ordering::SeqCst),
        0,
        "reconcile must re-attach the existing chat, not open a new one"
    );
}

/// What an older daemon stored: an empty message inside an If without a condition.
fn unfinished_input() -> AutomationCreateInput {
    let mut input = notify_input("Old");
    input.definition = serde_json::from_value(serde_json::json!({ "triggers": [], "steps": [
        { "id": "gate", "kind": "if", "match": "all", "conditions": [], "otherwise": [],
          "then": [{ "id": "n1", "kind": "notify", "message": [] }] }
    ]}))
    .unwrap();
    input
}

fn rejected(result: Result<super::AutomationSummary, EngineError>) -> Vec<String> {
    match result {
        Err(EngineError::Validation { errors }) => errors.into_iter().map(|e| e.message).collect(),
        other => panic!("expected validation errors, got {other:?}"),
    }
}

#[tokio::test]
async fn an_unfinished_automation_cannot_be_created_but_a_stored_one_runs_and_takes_other_changes()
{
    let (engine, _sink, _dir) = engine().await;
    assert_eq!(
        rejected(engine.create(unfinished_input()).await),
        ["Add a condition.", "Write the message to send."]
    );

    let stored = engine.automations.create(unfinished_input()).await.unwrap();
    let run = engine.run_manually(&stored.id).await.unwrap();
    let done = wait_for_status(&engine, &run.id, RunStatus::Succeeded).await;
    assert!(
        done.checkpoint.steps.contains_key("n1"),
        "an If without a condition still passes"
    );

    let mut edited = unfinished_input();
    edited.name = "Renamed".to_string();
    edited
        .definition
        .steps
        .push(notify_step("n2", vec![text("done")]));
    let saved = engine
        .update(&stored.id, stored.updated_at, edited.clone())
        .await
        .unwrap();
    assert_eq!(saved.name, "Renamed");

    edited.definition.steps.push(notify_step("n3", vec![]));
    assert_eq!(
        rejected(engine.update(&stored.id, saved.updated_at, edited).await),
        ["Write the message to send."]
    );
}
