use super::*;

#[tokio::test]
async fn finalize_emits_completed_and_fires_the_finished_selector_with_result() {
    let ports = FakePorts {
        run_action: Box::new(|_, _| {
            let mut outputs = Map::new();
            outputs.insert("output".to_string(), json!("42"));
            StepOutcome::Completed { outputs }
        }),
        ..Default::default()
    };
    let h = harness(ports, None).await;

    let source = create(
        &h,
        "source",
        vec![],
        vec![run_action_step("s1", "run_command", false)],
    )
    .await;
    let on_success = create(
        &h,
        "on-success",
        vec![event_trigger(
            "c1",
            AutomationEventName::AutomationFinished,
            Some(&source),
        )],
        vec![],
    )
    .await;
    let on_failure = create(
        &h,
        "on-failure",
        vec![event_trigger(
            "c2",
            AutomationEventName::AutomationFailed,
            Some(&source),
        )],
        vec![],
    )
    .await;
    let other_filter = create(
        &h,
        "other-filter",
        vec![event_trigger(
            "c3",
            AutomationEventName::AutomationFinished,
            Some("someone-else"),
        )],
        vec![],
    )
    .await;
    let any_source = create(
        &h,
        "any-source",
        vec![event_trigger(
            "c4",
            AutomationEventName::AutomationFinished,
            None,
        )],
        vec![],
    )
    .await;

    let source_def = h
        .automations
        .get(&source)
        .await
        .unwrap()
        .unwrap()
        .definition;
    let run = h
        .interpreter
        .start_run(&source, source_def, RunTriggerContext::manual(), None)
        .await
        .unwrap();
    h.interpreter.advance(&run.id).await.unwrap();

    let completed = completed_events(&h.sink);
    assert_eq!(completed.len(), 1, "exactly one automation.completed");
    match &completed[0] {
        AutomationEvent::Completed {
            automation_id,
            automation_name,
            run_id,
            status,
            result,
        } => {
            assert_eq!(automation_id, &source);
            assert_eq!(automation_name, "source");
            assert_eq!(run_id, &run.id);
            assert_eq!(*status, CompletedStatus::Succeeded);
            assert_eq!(result, "42", "⟨its result⟩ is the last step's output");
        }
        other => panic!("not a completed event: {other:?}"),
    }

    let chained = h.runs.list_runs(&on_success, 10).await.unwrap();
    assert_eq!(chained.len(), 1, "finished selector fired");
    assert_eq!(
        chained[0].checkpoint.trigger.payload,
        Some(json!({"result": "42"}))
    );
    assert!(h.runs.list_runs(&on_failure, 10).await.unwrap().is_empty());
    assert!(
        h.runs
            .list_runs(&other_filter, 10)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(h.runs.list_runs(&any_source, 10).await.unwrap().len(), 1);

    // A second source run is a fresh dedup source (keyed by run id).
    let source_def = h
        .automations
        .get(&source)
        .await
        .unwrap()
        .unwrap()
        .definition;
    let run2 = h
        .interpreter
        .start_run(&source, source_def, RunTriggerContext::manual(), None)
        .await
        .unwrap();
    h.interpreter.advance(&run2.id).await.unwrap();
    assert_eq!(h.runs.list_runs(&on_success, 10).await.unwrap().len(), 2);
}

#[tokio::test]
async fn failed_runs_fire_the_failed_selector_only() {
    let ports = FakePorts {
        run_action: Box::new(|_, _| StepOutcome::Failed {
            error: "boom".to_string(),
        }),
        ..Default::default()
    };
    let h = harness(ports, None).await;

    let source = create(
        &h,
        "source",
        vec![],
        vec![run_action_step("s1", "run_command", false)],
    )
    .await;
    let on_success = create(
        &h,
        "on-success",
        vec![event_trigger(
            "c1",
            AutomationEventName::AutomationFinished,
            Some(&source),
        )],
        vec![],
    )
    .await;
    let on_failure = create(
        &h,
        "on-failure",
        vec![event_trigger(
            "c2",
            AutomationEventName::AutomationFailed,
            Some(&source),
        )],
        vec![],
    )
    .await;

    let source_def = h
        .automations
        .get(&source)
        .await
        .unwrap()
        .unwrap()
        .definition;
    let run = h
        .interpreter
        .start_run(&source, source_def, RunTriggerContext::manual(), None)
        .await
        .unwrap();
    h.interpreter.advance(&run.id).await.unwrap();

    let source_run = h.runs.get_run(&run.id).await.unwrap().unwrap();
    let run_error = source_run.checkpoint.error.clone().unwrap();

    let completed = completed_events(&h.sink);
    assert_eq!(completed.len(), 1);
    match &completed[0] {
        AutomationEvent::Completed { status, result, .. } => {
            assert_eq!(*status, CompletedStatus::Failed);
            assert_eq!(result, &run_error, "failed result is the run error");
        }
        other => panic!("not a completed event: {other:?}"),
    }

    let chained = h.runs.list_runs(&on_failure, 10).await.unwrap();
    assert_eq!(chained.len(), 1, "failed selector fired");
    assert_eq!(
        chained[0].checkpoint.trigger.payload,
        Some(json!({"result": run_error}))
    );
    assert!(h.runs.list_runs(&on_success, 10).await.unwrap().is_empty());
}

#[tokio::test]
async fn cancelled_runs_emit_no_completion_event() {
    let h = harness(FakePorts::default(), None).await;
    let source = create(&h, "source", vec![], vec![]).await;
    let source_def = h
        .automations
        .get(&source)
        .await
        .unwrap()
        .unwrap()
        .definition;
    let run = h
        .interpreter
        .start_run(&source, source_def, RunTriggerContext::manual(), None)
        .await
        .unwrap();
    h.interpreter.cancel_run(&run.id).await.unwrap();

    assert!(completed_events(&h.sink).is_empty());
}

/// Each run is a fresh dedup source, so only the chain stops two automations from firing each other
/// for good.
#[tokio::test]
async fn automations_that_trigger_each_other_run_once_each() {
    let h = harness(FakePorts::default(), None).await;
    let any = |id| {
        let finished = AutomationEventName::AutomationFinished;
        vec![event_trigger(id, finished, None)]
    };
    let ping = create(&h, "ping", any("t1"), vec![]).await;
    let pong = create(&h, "pong", any("t2"), vec![]).await;

    let definition = h.automations.get(&ping).await.unwrap().unwrap().definition;
    let run = h
        .interpreter
        .start_run(&ping, definition, RunTriggerContext::manual(), None)
        .await
        .unwrap();
    h.interpreter.advance(&run.id).await.unwrap();

    let ponged = h.runs.list_runs(&pong, 10).await.unwrap();
    assert_eq!(ponged.len(), 1);
    // Waits for the walk the trigger started, and for what its ending fires.
    h.interpreter.advance(&ponged[0].id).await.unwrap();
    assert_eq!(ponged[0].checkpoint.trigger.chain, [ping.as_str()]);
    assert_eq!(h.runs.list_runs(&ping, 10).await.unwrap().len(), 1);
}
