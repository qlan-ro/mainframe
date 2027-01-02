use super::*;

#[tokio::test]
async fn respond_claims_answers_in_one_transaction_and_resumes() {
    let resolved_mood = Arc::new(Mutex::new(None::<String>));
    let seen = resolved_mood.clone();
    let fallback = FakePorts {
        notify: Box::new(move |_, ctx| {
            let mood = ctx
                .scope
                .resolve(&token_ref("form-1", "mood", None))
                .map(|v| v.coerce_to_string());
            *seen.lock().unwrap() = mood;
            completed(empty_outputs())
        }),
        ..FakePorts::default()
    };
    let rig = rig_with(fallback, false).await;
    let mut steps = ask_me_def(form_fields());
    steps.push(notify_step("done", vec![text("x")]));
    let run = rig
        .engine
        .start_run(&rig.h.automation_id, definition(steps), manual(), None)
        .await
        .unwrap();
    rig.engine.advance(&run.id).await.unwrap();
    let interaction = rig.h.interactions.list_pending().await.unwrap().remove(0);

    rig.service
        .respond(
            &interaction.id,
            payload(&[("mood", json!("great")), ("sleep", json!(7.5))]),
        )
        .await
        .unwrap();

    let finished = wait_for_run(&rig.h.store, &run.id, |r| r.status.is_terminal()).await;
    assert_eq!(finished.status, RunStatus::Succeeded);
    let entry = &finished.checkpoint.steps["form-1"];
    assert_eq!(entry.status, StepStatus::Succeeded);
    let outputs = entry.outputs.as_ref().unwrap();
    assert_eq!(outputs["mood"], json!("great"));
    assert_eq!(outputs["sleep"], json!(7.5));

    assert_eq!(
        rig.h
            .interactions
            .get(&interaction.id)
            .await
            .unwrap()
            .unwrap()
            .status,
        InteractionStatus::Answered
    );
    assert_eq!(resolved_mood.lock().unwrap().as_deref(), Some("great"));

    let resolved = rig.h.sink.interactions_resolved();
    assert_eq!(resolved, [(interaction.id, run.id)]);
}

#[tokio::test]
async fn respond_reports_field_level_errors() {
    let rig = rig_with(FakePorts::default(), false).await;
    let run = rig
        .engine
        .start_run(
            &rig.h.automation_id,
            definition(ask_me_def(form_fields())),
            manual(),
            None,
        )
        .await
        .unwrap();
    rig.engine.advance(&run.id).await.unwrap();
    let interaction = rig.h.interactions.list_pending().await.unwrap().remove(0);

    let err = rig
        .service
        .respond(
            &interaction.id,
            payload(&[("mood", json!("meh")), ("sleep", json!("plenty"))]),
        )
        .await
        .unwrap_err();
    let InteractionError::Invalid { errors } = err else {
        panic!("expected Invalid, got {err:?}");
    };
    assert_eq!(
        errors,
        vec![
            "'mood' must be one of [\"great\",\"bad\"]".to_string(),
            "'sleep' must be a number".to_string(),
        ]
    );

    // The claim never happened: still pending, run still waiting.
    assert_eq!(
        rig.h
            .interactions
            .get(&interaction.id)
            .await
            .unwrap()
            .unwrap()
            .status,
        InteractionStatus::Pending
    );
    assert_eq!(
        rig.h.store.get_run(&run.id).await.unwrap().unwrap().status,
        RunStatus::Waiting
    );
}

#[tokio::test]
async fn respond_twice_is_already_answered() {
    let rig = rig_with(FakePorts::default(), false).await;
    let run = rig
        .engine
        .start_run(
            &rig.h.automation_id,
            definition(ask_me_def(vec![field("note", FormFieldType::Text)])),
            manual(),
            None,
        )
        .await
        .unwrap();
    rig.engine.advance(&run.id).await.unwrap();
    let interaction = rig.h.interactions.list_pending().await.unwrap().remove(0);

    rig.service
        .respond(&interaction.id, payload(&[("note", json!("hi"))]))
        .await
        .unwrap();
    let err = rig
        .service
        .respond(&interaction.id, payload(&[("note", json!("again"))]))
        .await
        .unwrap_err();
    assert!(matches!(err, InteractionError::AlreadyAnswered));
}

#[tokio::test]
async fn respond_after_run_cancel_is_already_cancelled() {
    let rig = rig_with(FakePorts::default(), false).await;
    let run = rig
        .engine
        .start_run(
            &rig.h.automation_id,
            definition(ask_me_def(vec![field("note", FormFieldType::Text)])),
            manual(),
            None,
        )
        .await
        .unwrap();
    rig.engine.advance(&run.id).await.unwrap();
    let interaction = rig.h.interactions.list_pending().await.unwrap().remove(0);

    rig.engine.cancel_run(&run.id).await.unwrap();

    let err = rig
        .service
        .respond(&interaction.id, payload(&[("note", json!("late"))]))
        .await
        .unwrap_err();
    assert!(matches!(err, InteractionError::AlreadyCancelled));
}

#[tokio::test]
async fn respond_to_unknown_interaction_is_not_found() {
    let rig = rig_with(FakePorts::default(), false).await;
    let err = rig.service.respond("nope", Map::new()).await.unwrap_err();
    assert!(matches!(err, InteractionError::NotFound(_)));
}
