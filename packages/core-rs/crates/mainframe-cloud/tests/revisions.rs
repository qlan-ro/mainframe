//! The per-project revisions in the workspace answer.
use serde_json::json;

use crate::notices::{offer, publish, share};
use crate::support::{Client, Harness, ISSUES, NORTHWIND, Team, team};
use crate::workers::{WORKERS, grant, registration};

const URL: &str = "/v1/workspace";
const SHARES: &str = "/v1/projects/northwind/shares";

/// Olivia's project revisions, one of a project in which nothing happens included.
struct Revisions<'a> {
    member: &'a Client,
    northwind: String,
    other: String,
}

impl Revisions<'_> {
    async fn read(member: &Client) -> (String, String) {
        let revision = member.get(URL).await.str("revision");
        let same = member.get(&format!("{URL}?revision={revision}")).await;
        assert_eq!(same.data()["unchanged"], true);
        let revisions = &same.data()["projectRevisions"];
        let of = |id: &str| revisions[id].as_str().unwrap().to_owned();
        (of("northwind"), of("other"))
    }

    async fn of(member: &Client) -> Revisions<'_> {
        let (northwind, other) = Revisions::read(member).await;
        Revisions {
            member,
            northwind,
            other,
        }
    }

    async fn moved(&mut self, what: &str) {
        let (next, other) = Self::read(self.member).await;
        assert_ne!(next, self.northwind, "{what}");
        assert_eq!(other, self.other, "{what}");
        self.northwind = next;
    }
}

async fn with_other_project(t: &Team) -> Revisions<'_> {
    let other = json!({"id":"other", "name":"Other"});
    t.olivia.post("/v1/projects", other).await.data();
    Revisions::of(&t.olivia).await
}

#[tokio::test]
async fn a_projects_revision_moves_with_its_people_workers_and_shares_and_only_there() {
    let h = Harness::new();
    let t = team(&h).await;
    let mut seen = with_other_project(&t).await;
    let issue = json!({"title":"Review", "requestId":"r"});
    t.james.post(ISSUES, issue).await.data();
    let (after_issue, _) = Revisions::read(&t.olivia).await;
    assert_eq!(
        after_issue, seen.northwind,
        "issues have their own revision"
    );

    let worker = t.james.post(WORKERS, registration()).await.str("id");
    seen.moved("worker").await;
    let olivia = &t.olivia_membership;
    grant(&t.james, &worker, olivia, 1, true).await.data();
    seen.moved("worker access").await;
    let session = share(&t, 'a', json!({"audience":"project"})).await;
    seen.moved("share").await;
    let path = format!("{SHARES}/{session}");
    let audience = json!({"revision":1, "audience":"selected", "membershipIds":[olivia]});
    t.james.patch(&path, audience).await.data();
    seen.moved("share audience").await;
    t.james.delete(&path).await.data();
    seen.moved("share end").await;
    h.sql("UPDATE users SET name = 'Jim' WHERE name = 'James'", &[]);
    seen.moved("member name").await;
    let path = format!("{NORTHWIND}/members/{olivia}");
    t.james.delete(&path).await.data();
    let left = t.olivia.get(URL).await;
    assert!(left.data()["projectRevisions"].get("northwind").is_none());
}

#[tokio::test]
async fn a_projects_revision_moves_with_its_artifacts_reviews_bots_and_hand_offs() {
    let h = Harness::new();
    let t = team(&h).await;
    let mut seen = with_other_project(&t).await;
    let artifact = publish(&t, "brief").await;
    seen.moved("artifact").await;
    let review = json!({"requestId":"ask", "reviewerId":t.olivia_membership, "note":""});
    let path = format!("{NORTHWIND}/artifacts/{artifact}/versions/1/reviews");
    t.james.post(&path, review).await.data();
    seen.moved("review").await;
    let setup = crate::bots::setup(&t).await;
    seen.moved("worker").await;
    crate::bots::create(&t.james, &setup).await.data();
    seen.moved("shared bot").await;
    let offer = offer(&t).await;
    seen.moved("hand-off").await;
    assert!(seen.northwind.ends_with(".0"));
    let expiry = "UPDATE handoff_offers SET expires_at = '2020-01-01T00:00:00Z' WHERE id = ?1";
    h.sql(expiry, &[&offer]);
    seen.moved("expired hand-off").await;
    assert!(seen.northwind.ends_with(".1"));
}
