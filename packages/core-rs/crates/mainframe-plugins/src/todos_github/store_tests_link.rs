use crate::todos_github::store;

use super::{sample_link, setup};

/// A sync that finishes after its link was deleted must neither bring the
/// link back nor leave a report of the unlinked repo behind.
#[tokio::test]
async fn a_run_finishing_after_its_link_was_deleted_writes_nothing() {
    let h = setup().await;
    let original = sample_link("p1");
    store::insert_link(&h.ctx, &original).await.unwrap();
    let run = store::Run {
        id: "run-1".to_string(),
        project_id: "p1".to_string(),
        started_at: "2026-01-01T00:00:00Z".to_string(),
        finished_at: "2026-01-01T00:00:05Z".to_string(),
        pairs_reconciled: 0,
        reached: 0,
        total: 0,
        failure_kind: None,
        failure_message: None,
    };
    assert!(
        store::finish_run(&h.ctx, &original.instance_id, &run, &[], 10)
            .await
            .unwrap()
    );
    assert_eq!(
        store::read_link(&h.ctx, "p1")
            .await
            .unwrap()
            .unwrap()
            .last_synced_at
            .as_deref(),
        Some("2026-01-01T00:00:05Z")
    );

    store::delete_link(&h.ctx, "p1").await.unwrap();
    let late = store::Run {
        id: "run-2".to_string(),
        ..run
    };
    assert!(
        !store::finish_run(&h.ctx, &original.instance_id, &late, &[], 10)
            .await
            .unwrap()
    );
    assert!(store::read_link(&h.ctx, "p1").await.unwrap().is_none());
    let replacement = sample_link("p1");
    store::insert_link(&h.ctx, &replacement).await.unwrap();
    assert!(
        !store::finish_run(&h.ctx, &original.instance_id, &late, &[], 10)
            .await
            .unwrap()
    );
    assert_eq!(
        store::read_link(&h.ctx, "p1").await.unwrap(),
        Some(replacement)
    );
    assert!(store::latest_run(&h.ctx, "p1").await.unwrap().is_none());
}
