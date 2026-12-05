//! Deleting an automation cancels every live run before its rows drop.

use crate::error::StoreError;
use crate::store::RunStatus;

use super::EngineError;
use super::service_tests::{ask_me_input, engine, wait_for_status};

#[tokio::test]
async fn delete_cancels_active_runs_and_pending_interactions_first() {
    let (engine, sink, _dir) = engine().await;
    let created = engine.create(ask_me_input("Form")).await.unwrap();
    let run = engine.run_manually(&created.id).await.unwrap();
    wait_for_status(&engine, &run.id, RunStatus::Waiting).await;
    assert_eq!(engine.list_pending_interactions().await.unwrap().len(), 1);

    engine.delete(&created.id).await.unwrap();

    assert!(engine.get(&created.id).await.unwrap().is_none());
    // Rows cascade away with the automation; the cancel is observable on the
    // event stream (cancel before dropping rows).
    let cancelled = sink
        .run_updates()
        .into_iter()
        .any(|u| u.id == run.id && u.status == RunStatus::Cancelled);
    assert!(cancelled, "delete must cancel the active run first");
    assert!(engine.list_pending_interactions().await.unwrap().is_empty());
}

#[tokio::test]
async fn delete_cancels_a_live_run_older_than_the_runs_page() {
    let (engine, sink, _dir) = engine().await;
    let created = engine.create(ask_me_input("Form")).await.unwrap();
    let oldest = engine.run_manually(&created.id).await.unwrap();
    wait_for_status(&engine, &oldest.id, RunStatus::Waiting).await;
    // A full page of newer runs pushes the parked one off `list_runs`.
    for _ in 0..50 {
        let newer = engine.run_manually(&created.id).await.unwrap();
        wait_for_status(&engine, &newer.id, RunStatus::Waiting).await;
    }

    engine.delete(&created.id).await.unwrap();

    let cancelled = sink
        .run_updates()
        .into_iter()
        .any(|u| u.id == oldest.id && u.status == RunStatus::Cancelled);
    assert!(cancelled, "delete must cancel every live run, not one page");
}

#[tokio::test]
async fn delete_missing_automation_is_not_found() {
    let (engine, _sink, _dir) = engine().await;
    let err = engine.delete("ghost").await.unwrap_err();
    assert!(matches!(
        err,
        EngineError::Store(StoreError::NotFound { .. })
    ));
}
