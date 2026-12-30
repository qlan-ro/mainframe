//! What teammates did with a task or a review request that is this person's.
use serde_json::{Value, json};

use crate::notices::{cursor, kinds, news, publish};
use crate::support::{Client, Harness, ISSUES, NORTHWIND, Team, person, team};

async fn task(t: &Team, request: &str, assignee: Option<&str>) -> String {
    let body =
        json!({"title":"Collect the statements", "requestId":request, "assigneeId":assignee});
    t.james.post(ISSUES, body).await.str("id")
}

async fn set(client: &Client, issue: &str, change: Value) {
    let path = format!("{ISSUES}/{issue}");
    let mut change = change;
    change["revision"] = client.get(&path).await.data()["revision"].clone();
    client.patch(&path, change).await.data();
}

async fn say(client: &Client, issue: &str, request: &str) {
    let body = json!({"body":"The bank answered", "requestId":request});
    let path = format!("{ISSUES}/{issue}/comments");
    client.post(&path, body).await.data();
}

#[tokio::test]
async fn whoever_made_a_task_hears_once_that_a_teammate_finished_it() {
    let h = Harness::new();
    let t = team(&h).await;
    let own = task(&t, "own", None).await;
    set(&t.james, &own, json!({"status":"done"})).await;
    let issue = task(&t, "theirs", None).await;
    set(&t.olivia, &issue, json!({"status":"in_progress"})).await;
    assert_eq!(news(&t.james, 0).await.0, Vec::<Value>::new());

    set(&t.olivia, &issue, json!({"status":"done"})).await;
    let (first, read) = news(&t.james, 0).await;
    assert_eq!(kinds(&first), ["done"]);
    assert_eq!(first[0]["itemId"], issue.as_str());
    assert_eq!(first[0]["from"]["name"], "Olivia");
    set(
        &t.olivia,
        &issue,
        json!({"title":"Collect them all", "status":"done"}),
    )
    .await;
    assert!(news(&t.james, read).await.0.is_empty(), "still done");
    assert!(news(&t.olivia, 0).await.0.is_empty(), "her own work");

    set(&t.james, &issue, json!({"status":"open"})).await;
    assert!(news(&t.james, 0).await.0.is_empty(), "open again");
}

#[tokio::test]
async fn a_comment_reaches_whoever_made_the_task_and_whoever_has_it_but_not_its_author() {
    let h = Harness::new();
    let t = team(&h).await;
    let sam = h.client(&person("Sam"));
    sam.accept(&t.james.invite().await).await.data();
    let issue = task(&t, "shared", Some(&t.olivia_membership)).await;
    say(&sam, &issue, "first").await;
    say(&sam, &issue, "first").await;
    say(&sam, &issue, "second").await;
    for member in [&t.james, &t.olivia] {
        let (notices, _) = news(member, 0).await;
        assert_eq!(kinds(&notices), ["comment"], "one row for one task");
        assert_eq!(notices[0]["from"]["name"], "Sam");
    }
    assert!(news(&sam, 0).await.0.is_empty(), "his own comments");

    let read = cursor(&t.olivia).await;
    say(&t.olivia, &issue, "third").await;
    assert!(news(&t.olivia, read).await.0.is_empty());
    assert_eq!(news(&t.james, 0).await.0[0]["from"]["name"], "Olivia");
}

#[tokio::test]
async fn whoever_asked_for_a_review_hears_once_that_it_is_finished() {
    let h = Harness::new();
    let t = team(&h).await;
    let artifact = publish(&t, "brief").await;
    let reviews = format!("{NORTHWIND}/artifacts/{artifact}/versions/1/reviews");
    let asked = json!({"reviewerId":t.olivia_membership, "requestId":"look"});
    let review = t.james.post(&reviews, asked).await.str("id");
    let path = format!("{reviews}/{review}/complete");
    t.olivia.post(&path, json!({})).await.data();
    let (notices, read) = news(&t.james, 0).await;
    assert_eq!(kinds(&notices), ["review"]);
    assert_eq!(notices[0]["itemId"], review.as_str());
    t.olivia.post(&path, json!({})).await.data();
    assert!(news(&t.james, read).await.0.is_empty(), "said again");
}

#[tokio::test]
async fn nobody_who_left_the_project_hears_of_their_old_tasks() {
    let h = Harness::new();
    let t = team(&h).await;
    let body = json!({"title":"Export", "requestId":"old"});
    let issue = t.olivia.post(ISSUES, body).await.str("id");
    let path = format!("{NORTHWIND}/members/{}", t.olivia_membership);
    t.james.delete(&path).await.data();
    let before = cursor(&t.olivia).await;
    set(&t.james, &issue, json!({"status":"done"})).await;
    assert_eq!(cursor(&t.olivia).await, before);
}
