use mainframe_types::time::now_iso8601;

use crate::db_context::test_sql::{RawSql as _, text};
use crate::todos_github::store::{self, Run as StoreRun};

use super::{sample_link, setup};

#[tokio::test]
async fn eleven_runs_prune_to_ten() {
    let h = setup().await;
    let original = sample_link("p1");
    store::insert_link(&h.ctx, &original).await.unwrap();
    for i in 0..11 {
        let run = StoreRun {
            id: format!("run-{i}"),
            project_id: "p1".to_string(),
            started_at: now_iso8601(),
            finished_at: now_iso8601(),
            pairs_reconciled: 0,
            reached: 0,
            total: 0,
            failure_kind: None,
            failure_message: None,
        };
        store::finish_run(&h.ctx, &original.instance_id, &run, &[], 10)
            .await
            .unwrap();
    }
    let rows = h
        .ctx
        .raw_query_all(
            "SELECT id FROM github_runs WHERE project_id = ?",
            vec![text("p1".to_string())],
        )
        .await
        .unwrap();
    assert_eq!(rows.len(), 10);
    let ids: Vec<String> = rows
        .into_iter()
        .filter_map(|r| r.get("id").and_then(|v| v.as_str().map(str::to_string)))
        .collect();
    assert!(
        !ids.contains(&"run-0".to_string()),
        "the oldest run is pruned"
    );
    assert!(ids.contains(&"run-10".to_string()));
}
