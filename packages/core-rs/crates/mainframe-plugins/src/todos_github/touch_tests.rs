//! Which local writes count as a recent edit of `title`, `body` or `state`.

use serde_json::{Value, json};

use crate::test_support::Harness;

#[tokio::test]
async fn only_a_changed_title_or_body_and_crossing_done_count_as_an_edit() {
    let h = Harness::new().await;
    let todo = h.create_todo(json!({ "title": "T", "body": "B" })).await;
    let id = todo["id"].as_str().unwrap();
    let edited = "SELECT json_quote(field) FROM github_touch WHERE changed_at != 'old' ORDER BY 1";
    assert_eq!(
        h.sql(edited, &[]).await,
        ["body", "state", "title"],
        "a new task"
    );

    let untracked = json!({
        "labels": ["x"], "priority": "critical", "milestone": "v2", "assignees": ["dora"],
    });
    let steps: [(&str, Value, &[&str]); 8] = [
        ("", json!({ "title": "T2" }), &["title"]),
        ("", json!({ "body": "B2" }), &["body"]),
        (
            "",
            json!({ "title": "T2", "body": "B2", "status": "open" }),
            &[],
        ),
        ("", untracked, &[]),
        ("", json!({ "status": "done" }), &["state"]),
        ("/move", json!({ "status": "in_progress" }), &["state"]),
        ("/move", json!({ "status": "open" }), &[]),
        ("/move", json!({ "status": "done" }), &["state"]),
    ];
    for (route, body, expected) in steps {
        h.sql("UPDATE github_touch SET changed_at = 'old'", &[])
            .await;
        let request = format!("PATCH /todos/{id}{route}");
        assert_eq!(
            h.call(&request, body.clone()).await.0,
            200,
            "{request} {body}"
        );
        assert_eq!(h.sql(edited, &[]).await, expected, "{request} {body}");
    }
}
