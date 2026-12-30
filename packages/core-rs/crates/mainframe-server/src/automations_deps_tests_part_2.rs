use crate::routes::expo_test_support::Expo;

#[test]
fn automation_events_map_onto_daemon_events_one_to_one() {
    let run = RunSummary {
        late: None,
        id: "run_1".to_string(),
        automation_id: "auto_1".to_string(),
        status: AutomationRunStatus::Running,
        trigger: RunTriggerSummary {
            kind: AutomationTriggerKind::Manual,
            tokens: None,
        },
        started_at: 1,
        finished_at: None,
        error: None,
    };
    let mapped = map_automation_event(AutomationEvent::RunUpdated { run: run.clone() });
    assert_eq!(mapped, DaemonEvent::AutomationRunUpdated { run });

    let mapped = map_automation_event(AutomationEvent::InteractionResolved {
        interaction_id: "int_1".to_string(),
        run_id: "run_1".to_string(),
    });
    assert_eq!(
        serde_json::to_value(&mapped).unwrap()["type"],
        "automation.interaction.resolved"
    );
    // The engine's own serde tag must agree with the DaemonEvent tag for
    // every variant — drift here would split the wire.
    let engine_event = AutomationEvent::Completed {
        automation_id: "a".to_string(),
        automation_name: "n".to_string(),
        run_id: "r".to_string(),
        status: mainframe_types::automation::AutomationCompletedStatus::Failed,
        result: "boom".to_string(),
    };
    let daemon_json = serde_json::to_value(map_automation_event(engine_event.clone())).unwrap();
    let engine_json = serde_json::to_value(&engine_event).unwrap();
    assert_eq!(daemon_json, engine_json);
}

fn notification(chat_ids: &[&str]) -> Notification {
    Notification {
        run_id: "run_1".to_string(),
        automation_id: "auto_1".to_string(),
        title: "Daily".to_string(),
        body: "done".to_string(),
        links: NotificationLinks {
            run_id: "run_1".to_string(),
            chat_ids: chat_ids.iter().map(ToString::to_string).collect(),
        },
    }
}

#[tokio::test]
async fn notifier_broadcasts_the_ws_notification() {
    let (tx, mut rx) = broadcast::channel(16);
    let notifier = DaemonNotifier::new(tx, Arc::new(PushService::new()));
    notifier.notify(notification(&["chat_1"])).await.unwrap();
    match rx.recv().await.unwrap() {
        DaemonEvent::AutomationNotification { run_id, links, .. } => {
            assert_eq!(run_id, "run_1");
            assert_eq!(links.chat_ids, vec!["chat_1"]);
        }
        other => panic!("unexpected event: {other:?}"),
    }
}

#[tokio::test]
async fn a_tap_on_the_push_opens_the_first_agent_chat_of_the_run() {
    let mut expo = Expo::start().await;
    let dir = tempfile::tempdir().unwrap();
    let (tx, _rx) = broadcast::channel(16);
    let notifier = DaemonNotifier::new(tx, expo.services(dir.path()).push);
    for (chats, data) in [
        (
            &["chat_1", "chat_2"][..],
            serde_json::json!({ "runId": "run_1", "chatId": "chat_1" }),
        ),
        (&[][..], serde_json::json!({ "runId": "run_1" })),
    ] {
        notifier.notify(notification(chats)).await.unwrap();
        assert_eq!(expo.next().await["data"], data);
    }
}

#[tokio::test]
async fn a_long_report_reaches_the_desktop_whole_and_the_phone_cut_to_fit_one_push() {
    let mut expo = Expo::start().await;
    let dir = tempfile::tempdir().unwrap();
    let (tx, mut rx) = broadcast::channel(16);
    let notifier = DaemonNotifier::new(tx, expo.services(dir.path()).push);
    let mut long = notification(&[]);
    long.body = "\u{1F4C8}".repeat(5_000);
    notifier.notify(long.clone()).await.unwrap();

    let push = expo.next().await;
    assert!(push["body"].as_str().unwrap().ends_with('…'));
    assert!(push.to_string().len() < 4096, "Expo's limit for one push");
    let DaemonEvent::AutomationNotification { body, .. } = rx.recv().await.unwrap() else {
        panic!("the desktop is told")
    };
    assert_eq!(body, long.body);
}

#[tokio::test]
async fn event_sink_forwards_run_updates_to_the_bus() {
    let (tx, mut rx) = broadcast::channel(16);
    let sink = DaemonEventSink::new(tx);
    let run = sample_run_summary();
    sink.emit(AutomationEvent::RunUpdated { run: run.clone() });
    assert_eq!(
        rx.recv().await.unwrap(),
        DaemonEvent::AutomationRunUpdated { run }
    );
}

fn sample_run_summary() -> RunSummary {
    RunSummary {
        late: None,
        id: "run_9".to_string(),
        automation_id: "auto_9".to_string(),
        status: AutomationRunStatus::Waiting,
        trigger: RunTriggerSummary {
            kind: AutomationTriggerKind::Schedule,
            tokens: None,
        },
        started_at: 9,
        finished_at: None,
        error: None,
    }
}

#[tokio::test]
async fn event_source_projects_terminal_chat_updates_only() {
    let (tx, _rx) = broadcast::channel(16);
    let source = DaemonEventSource::spawn(tx.subscribe());
    let mut curated = source.subscribe();

    tx.send(updated("chat_1", None)).unwrap();
    tx.send(updated("chat_2", Some(ChatUpdatedReason::Error)))
        .unwrap();

    let event = tokio::time::timeout(Duration::from_secs(1), curated.recv())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        event,
        CuratedEvent::SessionFinished {
            project_id: "p1".into(),
            chat_id: "chat_2".to_string(),
            reason: "error".to_string(),
        }
    );
}

#[tokio::test]
async fn event_source_skips_automation_steps_and_delegated_tasks() {
    let (tx, _rx) = broadcast::channel(16);
    let source = DaemonEventSource::spawn(tx.subscribe());
    let mut curated = source.subscribe();

    let mut step = chat("step");
    step.automation_run_id = Some("run_1".to_string());
    let mut task = chat("task");
    task.parent_chat_id = Some(Some("boss".to_string()));
    task.orchestration.created_by_chat_id = Some("boss".to_string());
    let mut fork = chat("fork");
    fork.parent_chat_id = Some(Some("boss".to_string()));
    let mut launched = chat("launched");
    launched.orchestration.created_by_chat_id = Some("boss".to_string());
    for chat in [step, task, fork, launched] {
        tx.send(DaemonEvent::ChatUpdated {
            chat,
            reason: Some(ChatUpdatedReason::Completed),
        })
        .unwrap();
    }

    for expected in ["fork", "launched"] {
        let event = tokio::time::timeout(Duration::from_secs(1), curated.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            event,
            CuratedEvent::SessionFinished {
                project_id: "p1".into(),
                chat_id: expected.to_string(),
                reason: "completed".to_string(),
            }
        );
    }
}

fn busy_chat() -> Arc<FakeChatPort> {
    Arc::new(FakeChatPort {
        busy: true,
        ..Default::default()
    })
}

const UNWATCHED: &str = "the agent’s session stopped while Mainframe wasn’t watching it, such as during a restart; its result is unknown";

#[tokio::test]
async fn reattached_watch_on_a_chat_that_is_not_running_settles() {
    // After a restart the chat's CLI is gone and boot reset it to idle with a
    // silent DB write: no terminal chat.updated will ever arrive.
    let fake = Arc::new(FakeChatPort::default());
    let (tx, _rx) = broadcast::channel(16);
    let port = agent_port(fake, tx);

    let settled = tokio::time::timeout(Duration::from_secs(2), port.watch("chat_1")).await;
    let outcome = settled.expect("re-attached watch on an idle chat never settled");
    assert_eq!(outcome.unwrap_err().to_string(), UNWATCHED);
}

/// Starts a watch on a bus that holds two frames, then overflows it.
async fn watch_after_overflow(busy: bool, frames: Vec<DaemonEvent>) -> Option<String> {
    let fake = Arc::new(FakeChatPort {
        busy,
        ..Default::default()
    });
    let (tx, _rx) = broadcast::channel(2);
    let port = agent_port(fake, tx.clone());
    port.start(request(Some("p1"))).await.unwrap();
    for frame in frames {
        tx.send(frame).unwrap();
    }
    let settled = tokio::time::timeout(Duration::from_millis(300), port.watch("chat_1")).await;
    Some(match settled.ok()? {
        Ok(outcome) => format!("{outcome:?}"),
        Err(err) => err.to_string(),
    })
}

#[tokio::test]
async fn a_lagged_watch_settles_when_the_terminal_frame_was_dropped() {
    let done = updated("chat_1", Some(ChatUpdatedReason::Completed));
    let frames = vec![done, updated("a", None), updated("b", None)];
    assert_eq!(
        watch_after_overflow(false, frames).await.as_deref(),
        Some(UNWATCHED)
    );
}

#[tokio::test]
async fn a_lagged_watch_still_reads_a_terminal_frame_left_in_the_buffer() {
    let failed = updated("chat_1", Some(ChatUpdatedReason::Error));
    let frames = vec![updated("a", None), updated("b", None), failed];
    assert_eq!(
        watch_after_overflow(false, frames).await.as_deref(),
        Some("Errored")
    );
}

#[tokio::test]
async fn a_lagged_watch_keeps_waiting_while_the_chat_is_busy() {
    let frames = vec![updated("a", None), updated("b", None), updated("c", None)];
    assert_eq!(watch_after_overflow(true, frames).await, None);
}

#[tokio::test]
async fn reattached_watch_reads_a_turn_that_ended_while_it_attached() {
    let (tx, _rx) = broadcast::channel(16);
    let bus = tx.clone();
    let fake = Arc::new(FakeChatPort {
        on_busy_check: Some(Box::new(move || {
            let _ = bus.send(updated("chat_1", Some(ChatUpdatedReason::Interrupted)));
        })),
        ..Default::default()
    });
    let port = agent_port(fake, tx);

    let settled = tokio::time::timeout(Duration::from_secs(2), port.watch("chat_1")).await;
    let outcome = settled.expect("re-attached watch never settled");
    assert_eq!(outcome.unwrap(), AgentOutcome::Interrupted);
}

#[tokio::test]
async fn a_refused_prompt_fails_the_step_unless_a_restart_refused_it() {
    let start = async |refusal: fn() -> SendError| {
        let fake = Arc::new(FakeChatPort {
            refusal: Some(refusal),
            ..Default::default()
        });
        let port = agent_port(fake, broadcast::channel(16).0);
        port.start(request(Some("p1"))).await.unwrap_err()
    };
    let error = start(|| SendError::NotRunning("chat_1".into())).await;
    assert_eq!(error.to_string(), "Chat chat_1 not running");
    let error = start(|| SendError::Restarting).await;
    assert!(matches!(error, AgentStartError::Held));
}
