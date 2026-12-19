//! What a sync run does when the board changes while it waits on GitHub.

use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::test_support::Harness;

const TASK: &str = "SELECT json_object('title', title, 'body', body, 'labels', json(labels))
    FROM todos WHERE id = 't1'";
const BASELINE: &str = "SELECT json_array(base_title, json(base_labels), pair_state)
    FROM github_pairs";
const STATE: &str = "SELECT json_quote(base_state) FROM github_pairs WHERE todo_id = ?";
const PAIRS: &str = "SELECT json_array(issue_number, base_title) FROM github_pairs";

/// Pair 1 has a title dispute GitHub wins (renamed there after the local
/// rename) and a label added on each side.
/// While the run waits on GitHub, the board renames the task, drops its
/// label and adds a workflow label.
#[tokio::test]
async fn an_edit_made_during_a_run_is_kept_and_synced_by_the_next_run() {
    let h = Harness::new().await;
    h.link().await;
    let base = json!({ "title": "T", "body": "B", "state": "open", "labels": [] });
    let local = json!({ "title": "Local", "body": "B", "state": "open", "labels": ["ui"] });
    h.add_pair(1, &base, &local).await;
    let remote = json!({ "title": "Remote", "body": "B", "state": "open", "labels": ["bug"] });
    h.github.put_issue(1, &remote);
    h.github.set_renamed_at(1, "2026-06-01T00:00:00Z");
    let touched = "INSERT INTO github_touch VALUES ('t1', 'title', '2026-01-01T00:00:00Z')";
    h.sql(touched, &[]).await;
    let (reached, resume) = h.github.pause_next_get();
    let edit_meanwhile = async {
        reached.await.unwrap();
        let edit = json!({ "title": "Mine", "labels": ["route:full"] });
        let (status, body) = h.call("PATCH /todos/t1", edit).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        resume.send(()).unwrap();
    };

    let (run, ()) = tokio::join!(h.sync(), edit_meanwhile);

    assert_eq!(run["overwrites"], 0, "the title GitHub won was not written");
    assert_eq!(updates(&h), [json!({ "labels": ["ui", "bug"] })]);
    let task = json!({ "title": "Mine", "body": "B", "labels": ["bug", "route:full"] });
    assert_eq!(h.sql(TASK, &[]).await, std::slice::from_ref(&task));
    let pair = json!(["Remote", ["ui", "bug"], "clean"]);
    assert_eq!(
        h.sql(BASELINE, &[]).await,
        [pair],
        "the baseline is GitHub's"
    );

    h.sync().await;

    let sent = json!({ "title": "Mine", "labels": ["bug"] });
    assert_eq!(updates(&h), [sent], "the edit is sent, with no dispute");
    assert_eq!(h.sql(TASK, &[]).await, [task]);
}

fn updates(h: &Harness) -> Vec<Value> {
    let calls = h.github.take_calls().into_iter();
    calls
        .filter(|c| c[0] == "update")
        .map(|c| c[2].clone())
        .collect()
}

#[tokio::test]
async fn a_pair_removed_or_replaced_during_a_run_is_neither_sent_nor_written() {
    for (local_edit, republish) in [(false, false), (true, false), (false, true)] {
        let case = format!("local edit {local_edit}, republished {republish}");
        let h = Harness::new().await;
        h.link().await;
        let base = json!({ "title": "T", "body": "B", "state": "open", "labels": [] });
        let local = json!({ "title": "T", "body": "Local", "state": "open", "labels": [] });
        h.add_pair(1, &base, if local_edit { &local } else { &base })
            .await;
        let remote = json!({ "title": "Remote", "body": "B", "state": "open", "labels": [] });
        h.github.put_issue(1, &remote);
        let before = h.sql(TASK, &[]).await;
        let (reached, resume) = h.github.pause_next_get();
        let unpair_meanwhile = async {
            reached.await.unwrap();
            let (status, body) = h.call("DELETE /github/pairs/t1", Value::Null).await;
            assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
            if republish {
                let publish = json!({ "projectId": h.project, "todoId": "t1" });
                let (status, body) = h.call("POST /github/publish", publish).await;
                assert_eq!(status, StatusCode::OK, "{body}");
            }
            resume.send(()).unwrap();
        };

        let (run, ()) = tokio::join!(h.sync(), unpair_meanwhile);

        let calls = h.github.take_calls();
        assert!(calls.iter().all(|c| c[0] != "update"), "{case}: {calls:?}");
        assert_eq!(h.sql(TASK, &[]).await, before, "{case}");
        assert_eq!(run["pairsReconciled"], 0, "{case}");
        let pairs = h.sql(PAIRS, &[]).await;
        let expected = if republish {
            vec![json!([2, "T"])]
        } else {
            vec![]
        };
        assert_eq!(pairs, expected, "{case}");
    }
}

#[tokio::test]
async fn a_pair_of_another_repository_is_not_synced() {
    let h = Harness::new().await;
    h.link().await;
    let base = json!({ "title": "T", "body": "B", "state": "open", "labels": [] });
    h.add_pair(
        1,
        &base,
        &json!({ "title": "New", "body": "B", "state": "open", "labels": [] }),
    )
    .await;
    h.sql("UPDATE github_pairs SET repo = 'other'", &[]).await;

    let run = h.sync().await;

    assert_eq!(
        (run["total"].clone(), h.github.take_calls()),
        (json!(0), vec![])
    );
}

#[tokio::test]
async fn a_run_uses_the_baseline_a_pair_has_when_it_reaches_it() {
    let h = Harness::new().await;
    h.link().await;
    let open = json!({ "title": "T", "body": "B", "state": "open", "labels": [] });
    h.add_pair(1, &open, &open).await;
    let todo = h
        .create_todo(json!({ "title": "U", "status": "done" }))
        .await;
    let id = todo["id"].as_str().unwrap().to_string();
    let (closing, close) = h.github.pause_next_update();
    let publish = h.call(
        "POST /github/publish",
        json!({ "projectId": h.project, "todoId": id }),
    );
    let reopen_meanwhile = async {
        closing.await.unwrap();
        let (reading, read) = h.github.pause_next_get();
        let sync = h.sync();
        let finish_publish_then_reopen = async {
            reading.await.unwrap();
            close.send(()).unwrap();
            for _ in 0..1000 {
                if h.sql(STATE, &[&id]).await == [json!("closed")] {
                    break;
                }
                tokio::task::yield_now().await;
            }
            let (status, body) = h
                .call(
                    &format!("PATCH /todos/{id}/move"),
                    json!({ "status": "open" }),
                )
                .await;
            assert_eq!(status, StatusCode::OK, "{body}");
            read.send(()).unwrap();
        };
        tokio::join!(sync, finish_publish_then_reopen)
    };

    let ((status, body), _) = tokio::join!(publish, reopen_meanwhile);

    assert_eq!(status, StatusCode::OK, "{body}");
    let task = h
        .sql("SELECT json_quote(status) FROM todos WHERE id = ?", &[&id])
        .await;
    assert_eq!(task, [json!("open")], "the reopen survives the run");
    let reopen = json!(["update", 2, { "state": "open" }]);
    assert!(
        h.github.take_calls().contains(&reopen),
        "and reaches GitHub"
    );
}

#[tokio::test]
async fn an_overwrite_sent_before_the_pair_was_removed_is_still_reported() {
    let h = Harness::new().await;
    h.link().await;
    let base = json!({ "title": "T", "body": "B", "state": "open", "labels": [] });
    let local = json!({ "title": "Local", "body": "B", "state": "open", "labels": [] });
    h.add_pair(1, &base, &local).await;
    let remote = json!({ "title": "Remote", "body": "B", "state": "open", "labels": [] });
    h.github.put_issue(1, &remote);
    h.github.set_renamed_at(1, "2026-01-01T00:00:00Z");
    let touched = "INSERT INTO github_touch VALUES ('t1', 'title', '2026-06-01T00:00:00Z')";
    h.sql(touched, &[]).await;
    let (sending, sent) = h.github.pause_next_update();
    let unpair_meanwhile = async {
        sending.await.unwrap();
        h.call("DELETE /github/pairs/t1", Value::Null).await;
        sent.send(()).unwrap();
    };

    let (run, ()) = tokio::join!(h.sync(), unpair_meanwhile);

    assert_eq!(
        (run["pairsReconciled"].clone(), run["overwrites"].clone()),
        (json!(0), json!(1))
    );
}
