//! Who learns what a shared session is called, and for how long Cloud keeps it.
use axum::http::StatusCode;
use rusqlite::OptionalExtension;
use serde_json::{Value, json};

use super::{SHARES, SOURCE, grant, selected};
use crate::access::Ids;
use crate::support::{Client, Harness, NORTHWIND, Reply, Team, person, team};
use crate::workers::{WORKERS, grant as give, registration};

const TITLE: &str = "Quarterly pricing";
const RENAMED: &str = "Autumn pricing";

struct Titled {
    h: Harness,
    t: Team,
    sam: Client,
    sam_id: String,
    id: String,
    path: String,
    ticket: String,
}

impl Titled {
    async fn new(mut share: Value) -> Self {
        let h = Harness::new();
        let t = team(&h).await;
        let sam = h.client(&person("Sam"));
        let link = t.james.invite().await;
        let sam_id = sam.accept(&link).await.str("membershipId");
        share["title"] = json!(TITLE);
        if share["membershipIds"].is_array() {
            share["membershipIds"] = json!([t.olivia_membership]);
        }
        let id = t.james.post(SHARES, share).await.str("id");
        let path = format!("{SHARES}/{id}");
        let ticket = t.james.post(&format!("{path}/source"), json!({})).await;
        let ticket = ticket.str("ticket");
        Self {
            h,
            t,
            sam,
            sam_id,
            id,
            path,
            ticket,
        }
    }

    async fn worker(&self, action: Value) -> Reply {
        let mut body = json!({"ticket":self.ticket, "sourceId":SOURCE});
        let action = action.as_object().unwrap().clone();
        body.as_object_mut().unwrap().extend(action);
        self.h.anonymous().post("/v1/branch-source", body).await
    }

    async fn rename(&self, title: &str) -> Reply {
        self.worker(json!({"action":"title", "title":title})).await
    }

    /// What the database holds, whoever may read it.
    fn stored(&self) -> Option<String> {
        let db = rusqlite::Connection::open(self.h.db_path()).unwrap();
        let read = "SELECT title FROM shares WHERE id = ?1";
        db.query_row(read, [&self.id], |row| row.get(0))
            .optional()
            .unwrap()
            .flatten()
    }

    /// Asks `client` everything a member can ask, and expects no answer to name the session.
    async fn hears_nothing(&self, client: &Client, who: &str) {
        let mut ids = Ids::new(&self.t).await;
        ids.set("$share", &self.id);
        let mut answers = ids.every_answer(client).await;
        for path in ["/v1/workspace", "/v1/workspace?since=0"] {
            answers.push((path.into(), client.get(path).await.body));
        }
        for (route, body) in answers {
            let body = body.to_string();
            for title in [TITLE, RENAMED] {
                assert!(!body.contains(title), "{who}: {route}: {body}");
            }
        }
    }
}

#[tokio::test]
async fn the_audience_reads_the_title_in_lists_and_follows_a_rename() {
    let s = Titled::new(grant()).await;
    for client in [&s.t.james, &s.t.olivia, &s.sam] {
        assert_eq!(client.list(SHARES).await[0]["title"], TITLE);
    }
    let revision = async || {
        let read = s.t.olivia.get("/v1/workspace").await;
        read.data()["projectRevisions"]["northwind"].clone()
    };
    let before = revision().await;
    s.rename(RENAMED).await.data();
    let renamed = s.t.olivia.get(&s.path).await;
    assert_eq!(renamed.str("title"), RENAMED);
    assert_eq!(renamed.data()["revision"], 1, "the audience is the same");
    let after = revision().await;
    assert_ne!(before, after, "the apps read the list again");
    s.rename(RENAMED).await.data();
    assert_eq!(after, revision().await, "nothing changed");
}

#[tokio::test]
async fn only_the_worker_that_runs_the_session_renames_it() {
    let s = Titled::new(grant()).await;
    let patch = json!({"revision":1, "audience":"project", "title":"Mine now"});
    for client in [&s.t.olivia, &s.t.james] {
        client
            .patch(&s.path, patch.clone())
            .await
            .fails(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body");
    }
    s.t.olivia
        .post(&format!("{}/source", s.path), json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    let guess = json!({"ticket":"guess", "sourceId":SOURCE, "action":"title", "title":"Mine now"});
    s.h.anonymous()
        .post("/v1/branch-source", guess)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    assert_eq!(s.stored().as_deref(), Some(TITLE));
}

#[tokio::test]
async fn a_title_is_one_short_line_without_control_or_direction_characters() {
    let s = Titled::new(grant()).await;
    let long = "é".repeat(300);
    for (sent, kept) in [
        (
            "  Fix\n\tthe\u{0} build\u{1b}[31m ",
            Some("Fix the build [31m"),
        ),
        ("Invoice \u{202e}gpj.exe\u{2069}", Some("Invoice gpj.exe")),
        ("Ship it 👩‍💻", Some("Ship it 👩‍💻")),
        (&long, Some(&long[..400])),
        ("\u{7}\u{200b} \n", None),
    ] {
        s.rename(sent).await.data();
        assert_eq!(s.stored().as_deref(), kept, "{sent:?}");
    }
    let shared = s.t.james.list(SHARES).await;
    assert!(shared[0].get("title").is_none(), "none rather than empty");
}

#[tokio::test]
async fn members_outside_the_audience_never_get_the_title() {
    let s = Titled::new(selected(&[""])).await;
    assert_eq!(s.t.olivia.list(SHARES).await[0]["title"], TITLE);
    s.rename(RENAMED).await.data();
    s.hears_nothing(&s.sam, "never chosen").await;
}

#[tokio::test]
async fn someone_taken_out_of_the_audience_loses_the_title() {
    let s = Titled::new(grant()).await;
    assert_eq!(s.sam.list(SHARES).await[0]["title"], TITLE);
    let olivia = json!([s.t.olivia_membership]);
    let narrowed = json!({"revision":1, "audience":"selected", "membershipIds":olivia});
    s.t.james.patch(&s.path, narrowed).await.data();
    s.rename(RENAMED).await.data();
    s.hears_nothing(&s.sam, "narrowed out").await;
}

#[tokio::test]
async fn a_removed_member_loses_the_title_and_rejoining_does_not_restore_a_selection() {
    let s = Titled::new(selected(&[""])).await;
    let olivia = format!("{NORTHWIND}/members/{}", s.t.olivia_membership);
    let sam = json!({"revision":1, "audience":"selected",
        "membershipIds":[s.t.olivia_membership, s.sam_id]});
    s.t.james.patch(&s.path, sam).await.data();
    let mut ids = Ids::new(&s.t).await;
    ids.set("$share", &s.id);
    s.t.james.delete(&olivia).await.data();
    for (route, body) in ids.every_answer(&s.t.olivia).await {
        assert!(!body.to_string().contains(TITLE), "removed: {route}");
    }
    let link = s.t.james.invite().await;
    s.t.olivia.accept(&link).await.data();
    for path in [SHARES, &s.path, "/v1/workspace?since=0"] {
        let body = s.t.olivia.get(path).await.body.to_string();
        assert!(!body.contains(TITLE), "joined again: {path}");
    }
    assert_eq!(s.sam.list(SHARES).await[0]["title"], TITLE);
}

#[tokio::test]
async fn a_new_project_owner_outside_the_audience_does_not_get_the_title() {
    let s = Titled::new(selected(&[""])).await;
    let path = format!("{NORTHWIND}/transfer");
    let mut ids = Ids::new(&s.t).await;
    ids.set("$share", &s.id);
    let to = json!({"membershipId":s.sam_id});
    s.t.james.post(&path, to).await.data();
    s.rename(RENAMED).await.data();
    let workspace = s.sam.get("/v1/workspace?since=0").await.body;
    let mut answers = ids.every_answer(&s.sam).await;
    answers.push(("/v1/workspace".into(), workspace));
    for (route, body) in answers {
        assert!(!body.to_string().contains("pricing"), "{route}: {body}");
    }
    assert_eq!(s.t.olivia.list(SHARES).await[0]["title"], RENAMED);
}

#[tokio::test]
async fn the_title_is_deleted_when_the_share_ends() {
    let stopped = Titled::new(grant()).await;
    stopped.t.james.delete(&stopped.path).await.data();
    assert_eq!(stopped.stored(), None, "stopped by its owner");

    let changed = Titled::new(grant()).await;
    let end = json!({"action":"end", "reason":"history_changed"});
    changed.worker(end).await.data();
    assert_eq!(changed.stored(), None, "ended by its worker");
    changed
        .rename(RENAMED)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");

    let left = Titled::new(grant()).await;
    let to = json!({"membershipId":left.t.olivia_membership});
    let transfer = format!("{NORTHWIND}/transfer");
    left.t.james.post(&transfer, to).await.data();
    let me = format!("{NORTHWIND}/members/{}", left.t.james_membership);
    left.t.james.delete(&me).await.data();
    assert_eq!(left.stored(), None, "its owner left the project");
}

#[tokio::test]
async fn losing_the_worker_takes_the_title_away() {
    let h = Harness::new();
    let t = team(&h).await;
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    let olivia = &t.olivia_membership;
    give(&t.james, &worker, olivia, 1, true).await.data();
    let mut share = grant();
    share["workerId"] = json!(worker);
    share["title"] = json!(TITLE);
    t.james.post(SHARES, share).await.data();
    assert_eq!(t.olivia.list(SHARES).await[0]["title"], TITLE);
    give(&t.james, &worker, olivia, 2, false).await.data();
    assert!(t.olivia.list(SHARES).await.is_empty());
    let retire = json!({"revision":3, "requestId":"retire"});
    let path = format!("{WORKERS}/{worker}/retire");
    t.james.post(&path, retire).await.data();
    let db = rusqlite::Connection::open(h.db_path()).unwrap();
    let kept = "SELECT count(*) FROM shares WHERE title IS NOT NULL";
    assert_eq!(db.query_row(kept, [], |row| row.get(0)), Ok(0));
}

#[tokio::test]
async fn a_title_counts_towards_the_project_only_while_it_is_stored() {
    let s = Titled::new(grant()).await;
    let bytes = || -> i64 {
        let db = rusqlite::Connection::open(s.h.db_path()).unwrap();
        let read = "SELECT record_bytes FROM projects";
        db.query_row(read, [], |row| row.get(0)).unwrap()
    };
    let titled = bytes();
    s.rename("é").await.data();
    assert_eq!(titled - bytes(), TITLE.len() as i64 - 2);
    s.t.james.delete(&s.path).await.data();
    assert_eq!(titled - bytes(), TITLE.len() as i64);
}
