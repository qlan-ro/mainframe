//! What Home says about the night.

use serde_json::json;

use crate::store::{
    MissReason, MissedRun, RunTriggerContext, RunTriggerKind, TerminalStatus, epoch_ms_now,
};
use mainframe_types::automation::AutomationNewsKind as Kind;

use super::AutomationsEngine;
use super::service_tests::{engine, notify_input};

async fn create(engine: &AutomationsEngine, name: &str) -> String {
    engine.create(notify_input(name)).await.unwrap().id
}

async fn ran(engine: &AutomationsEngine, id: &str, kind: RunTriggerKind, error: Option<&str>) {
    let trigger = RunTriggerContext {
        kind,
        ..RunTriggerContext::manual()
    };
    let definition = notify_input("a").definition;
    let run = engine.runs.create_run(id, definition, trigger, None).await;
    let run = run.unwrap();
    let entry = json!({
        "stepId": "s1", "kind": "ask_agent", "status": "succeeded", "finishedAt": 1,
        "outputs": { "chatId": "c1", "result": "## 2 remarks, none serious\n\nThe rest." },
    });
    let entry = serde_json::from_value(entry).unwrap();
    let answered = engine.runs.patch_checkpoint(&run.id, |cp| {
        cp.steps.insert("s1".into(), entry);
    });
    answered.await.unwrap();
    let status = match error {
        Some(_) => TerminalStatus::Failed,
        None => TerminalStatus::Succeeded,
    };
    let finished = engine.runs.finalize(&run.id, status, error.map(Into::into));
    finished.await.unwrap();
}

#[tokio::test]
async fn news_lists_failures_then_missed_runs_then_results_until_they_are_seen() {
    let (engine, _sink, _dir) = engine().await;
    let review = create(&engine, "Review").await;
    let backup = create(&engine, "Back up").await;
    let update = create(&engine, "Update").await;
    let by_hand = create(&engine, "By hand").await;
    ran(&engine, &review, RunTriggerKind::Schedule, None).await;
    ran(&engine, &by_hand, RunTriggerKind::Manual, None).await;
    let missed = MissedRun {
        due_at: epoch_ms_now(),
        reason: Some(MissReason::Asleep),
    };
    let let_go = engine
        .automations
        .let_go(&backup, vec!["t|1".into()], Some(missed));
    let_go.await.unwrap();
    let error = Some("3 tests broke\nstack");
    ran(&engine, &update, RunTriggerKind::Schedule, error).await;

    let rows = engine.news().await.unwrap();
    let rows: Vec<_> = rows
        .iter()
        .map(|row| (row.kind, row.automation_name.as_str(), row.text.as_deref()))
        .collect();
    assert_eq!(
        rows,
        [
            (Kind::Failed, "Update", Some("3 tests broke")),
            (Kind::Missed, "Back up", None),
            (Kind::Done, "Review", Some("2 remarks, none serious")),
        ]
    );

    engine.mark_news_seen(&update).await.unwrap();
    engine.mark_news_seen(&backup).await.unwrap();
    let left = engine.news().await.unwrap();
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].automation_id, review);
}

#[tokio::test]
async fn a_run_started_by_hand_settles_the_failure_before_it() {
    let (engine, _sink, _dir) = engine().await;
    let id = create(&engine, "Update").await;
    ran(&engine, &id, RunTriggerKind::Schedule, Some("broke")).await;
    assert_eq!(engine.news().await.unwrap().len(), 1);
    ran(&engine, &id, RunTriggerKind::Manual, None).await;
    assert!(engine.news().await.unwrap().is_empty());
}

#[tokio::test]
async fn a_failure_by_hand_does_not_hide_the_run_missed_after_it() {
    let (engine, _sink, _dir) = engine().await;
    let id = create(&engine, "Back up").await;
    ran(&engine, &id, RunTriggerKind::Manual, Some("broke")).await;
    let missed = MissedRun {
        due_at: epoch_ms_now() + 1,
        reason: Some(MissReason::Asleep),
    };
    let let_go = engine
        .automations
        .let_go(&id, vec!["t|1".into()], Some(missed));
    let_go.await.unwrap();
    let rows = engine.news().await.unwrap();
    let kinds: Vec<_> = rows.iter().map(|row| row.kind).collect();
    assert_eq!(kinds, [Kind::Missed]);
}
