use axum::http::StatusCode;
use serde_json::{Value, json};

use super::{BOTS, Setup, create, setup};
use crate::support::{Client, Harness, NORTHWIND, Reply, Team, person, team};
use crate::workers::grant;

const CHECK: &str = "/v1/bot-access/check";

struct Bot {
    h: Harness,
    t: Team,
    s: Setup,
    id: String,
    sam: Client,
    sam_id: String,
}

fn edit(revision: i64) -> Value {
    json!({"revision":revision, "name":"Brand Designer","purpose":"Review designs", "instructions":"Check the logo.",
        "model":"opus", "audience":"project"})
}

impl Bot {
    /// James owns the bot. Olivia and Sam can use its worker.
    async fn new() -> Self {
        let h = Harness::new();
        let t = team(&h).await;
        let s = setup(&t).await;
        let sam = h.client(&person("Sam"));
        let joined = sam.accept(&t.james.invite().await).await;
        let sam_id = joined.str("membershipId");
        for (revision, member) in [(1, &t.olivia_membership), (2, &sam_id)] {
            let given = grant(&t.james, &s.worker, member, revision, true).await;
            given.data();
        }
        let id = create(&t.james, &s).await.str("id");
        Self {
            h,
            t,
            s,
            id,
            sam,
            sam_id,
        }
    }

    fn path(&self) -> String {
        format!("{BOTS}/{}", self.id)
    }

    async fn edit(&self, body: Value) -> Reply {
        self.t.james.put(&self.path(), body).await
    }

    async fn ticket(&self, member: &Client) -> Value {
        let path = format!("{}/access", self.path());
        let ticket = member.post(&path, json!({}));
        json!({"projectId":"northwind", "workerId":self.s.worker, "botId":self.id,
            "ticket":ticket.await.str("ticket")})
    }

    /// What the worker hears about `ticket`.
    async fn check(&self, ticket: &Value) -> Value {
        let reply = self.h.anonymous().post(CHECK, ticket.clone()).await;
        reply.data().clone()
    }
}

#[tokio::test]
async fn the_owner_edits_a_bot_and_an_open_ticket_already_sees_the_change() {
    let b = Bot::new().await;
    let ticket = b.ticket(&b.t.olivia).await;
    let before = b.t.james.get(&b.path()).await;
    assert_eq!(before.data()["instructions"], "Review contrast.");
    assert_eq!(before.data()["revision"], 1);

    let saved = b.edit(edit(1)).await;
    for (key, value) in edit(2).as_object().unwrap() {
        assert_eq!(&saved.data()[key], value, "{key}");
    }
    assert_eq!(b.t.james.get(&b.path()).await.data(), saved.data());
    assert_eq!(
        saved.data()["audienceRevision"],
        before.data()["audienceRevision"],
        "the same people read it"
    );
    let bot = b.check(&ticket).await["bot"].clone();
    assert_eq!(
        (&bot["name"], &bot["instructions"], &bot["model"]),
        (
            &json!("Brand Designer"),
            &json!("Check the logo."),
            &json!("opus")
        )
    );
    let listed = &b.t.olivia.list(BOTS).await[0];
    assert_eq!(listed["purpose"], "Review designs");
    assert_eq!(listed["name"], "Brand Designer");
    assert!(listed.get("instructions").is_none());

    b.edit(edit(1))
        .await
        .fails(StatusCode::CONFLICT, "stale_revision");
    for (field, value) in [
        ("name", json!("/Users/james")),
        ("name", json!(" ")),
        ("instructions", json!("x".repeat(50_001))),
        ("model", json!("x".repeat(201))),
    ] {
        let mut wrong = edit(2);
        wrong[field] = value;
        b.edit(wrong)
            .await
            .fails(StatusCode::BAD_REQUEST, "invalid_request");
    }
    assert_eq!(b.t.james.get(&b.path()).await.data(), saved.data());
    assert_eq!(create(&b.t.james, &b.s).await.str("id"), b.id, "a retry");
}

#[tokio::test]
async fn only_the_current_owner_reads_the_settings_edits_or_removes() {
    let b = Bot::new().await;
    let (path, gone) = (b.path(), format!("{}?revision=1", b.path()));
    let attempts = async |who: &Client, status, code| {
        who.get(&path).await.fails(status, code);
        who.put(&path, edit(1)).await.fails(status, code);
        who.delete(&gone).await.fails(status, code);
    };
    let stranger = b.h.client(&person("Mallory"));
    attempts(&b.t.olivia, StatusCode::FORBIDDEN, "owner_required").await;
    attempts(&stranger, StatusCode::NOT_FOUND, "project_not_found").await;
    attempts(
        &b.h.anonymous(),
        StatusCode::UNAUTHORIZED,
        "unauthenticated",
    )
    .await;
    let transfer = json!({"membershipId":b.t.olivia_membership});
    let to = format!("{NORTHWIND}/transfer");
    b.t.james.post(&to, transfer).await.data();
    attempts(&b.t.james, StatusCode::FORBIDDEN, "owner_required").await;
    let member = format!("{NORTHWIND}/members/{}", b.t.james_membership);
    b.t.olivia.delete(&member).await.data();
    attempts(&b.t.james, StatusCode::NOT_FOUND, "project_not_found").await;
    b.t.olivia.put(&path, edit(1)).await.data();
    b.t.olivia
        .put(&format!("{BOTS}/other"), edit(1))
        .await
        .fails(StatusCode::NOT_FOUND, "bot_not_found");
}

#[tokio::test]
async fn a_narrower_audience_ends_access_and_asks_the_others_to_review_it() {
    let b = Bot::new().await;
    let (olivia, sam) = (b.ticket(&b.t.olivia).await, b.ticket(&b.sam).await);
    let seen = |data: &Value| data["bot"]["audienceRevision"].as_i64().unwrap();
    let reviewed = seen(&b.check(&olivia).await);
    let mut selected = edit(1);
    selected["audience"] = json!("selected");
    selected["membershipIds"] = json!([b.t.olivia_membership]);
    let saved = b.edit(selected.clone()).await;
    assert_eq!(
        saved.data()["membershipIds"],
        json!([b.t.olivia_membership])
    );

    assert_eq!(b.check(&sam).await, json!({"active":false}));
    assert!(b.sam.list(BOTS).await.is_empty());
    b.sam
        .post(&format!("{}/access", b.path()), json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "bot_not_found");
    assert_eq!(seen(&b.check(&olivia).await), reviewed + 1);
    let listed = &b.t.olivia.list(BOTS).await[0];
    assert_eq!(listed["audienceRevision"], reviewed + 1);
    assert_eq!(listed["membershipIds"], json!([b.t.olivia_membership]));
    b.ticket(&b.t.james).await;

    b.edit(edit(2)).await.data();
    assert_eq!(b.check(&sam).await, json!({"active":false}), "old ticket");
    let fresh = b.ticket(&b.sam).await;
    assert_eq!(b.check(&fresh).await["active"], true);
}

#[tokio::test]
async fn an_audience_names_each_teammate_with_worker_access_once() {
    let b = Bot::new().await;
    let sam = &b.sam_id;
    let revoked = grant(&b.t.james, &b.s.worker, sam, 3, false).await;
    revoked.data();
    let olivia = &b.t.olivia_membership;
    for (audience, members, code) in [
        ("selected", json!([]), "invalid_audience"),
        ("project", json!([olivia]), "invalid_audience"),
        ("everyone", json!([]), "invalid_audience"),
        ("selected", json!([olivia, olivia]), "invalid_recipient"),
        (
            "selected",
            json!([b.t.james_membership]),
            "invalid_recipient",
        ),
        ("selected", json!([sam]), "invalid_recipient"),
    ] {
        let mut body = edit(1);
        body["audience"] = json!(audience);
        body["membershipIds"] = members;
        b.edit(body).await.fails(StatusCode::BAD_REQUEST, code);
    }
    assert_eq!(b.t.james.get(&b.path()).await.data()["revision"], 1);
    for (revision, members) in [(1, json!([olivia])), (2, json!([olivia, olivia]))] {
        let mut body = edit(revision);
        body["audience"] = json!("selected");
        body["membershipIds"] = members;
        assert_eq!(b.edit(body).await.data()["membershipIds"], json!([olivia]));
    }
}

#[tokio::test]
async fn a_new_owner_joins_a_selected_audience_and_the_old_one_leaves_it() {
    let b = Bot::new().await;
    let mut selected = edit(1);
    selected["audience"] = json!("selected");
    selected["membershipIds"] = json!([b.t.olivia_membership]);
    let before = b.edit(selected).await.data()["audienceRevision"].clone();
    let james = b.ticket(&b.t.james).await;
    let transfer = json!({"membershipId":b.sam_id});
    let to = format!("{NORTHWIND}/transfer");
    b.t.james.post(&to, transfer).await.data();
    assert_eq!(b.check(&james).await, json!({"active":false}));
    let after = &b.sam.list(BOTS).await[0]["audienceRevision"];
    assert_eq!(after.as_i64(), before.as_i64().map(|n| n + 1));
}

#[tokio::test]
async fn a_removed_bot_leaves_the_directory_and_its_audience_can_still_read() {
    let b = Bot::new().await;
    let open = b.ticket(&b.t.olivia).await;
    b.edit(edit(1)).await.data();
    let remove = async |query: &str| b.t.james.delete(&format!("{}{query}", b.path())).await;
    remove("?revision=1")
        .await
        .fails(StatusCode::CONFLICT, "stale_revision");
    remove("")
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_request");
    let removed = remove("?revision=2").await;
    assert!(removed.data()["removedAt"].is_string());
    assert_eq!(remove("?revision=2").await.data(), removed.data());

    assert!(b.t.olivia.list(BOTS).await.is_empty());
    let old = format!("{BOTS}?removed=true");
    assert_eq!(b.t.olivia.list(&old).await[0]["id"], json!(b.id));
    let later = b.ticket(&b.sam).await;
    for ticket in [&open, &later] {
        let answer = b.check(ticket).await;
        assert_eq!(answer["active"], true);
        assert_eq!(answer["bot"]["removed"], true);
    }
    b.edit(edit(3))
        .await
        .fails(StatusCode::CONFLICT, "bot_removed");
    let revoked = grant(&b.t.james, &b.s.worker, &b.sam_id, 3, false).await;
    revoked.data();
    assert_eq!(b.check(&later).await, json!({"active":false}));
}

#[tokio::test]
async fn saving_without_someone_who_lost_the_worker_keeps_them_out_for_good() {
    let b = Bot::new().await;
    let mut selected = edit(1);
    selected["audience"] = json!("selected");
    selected["membershipIds"] = json!([b.t.olivia_membership, b.sam_id]);
    b.edit(selected.clone()).await.data();
    let regrant = async |revision, given| {
        let reply = grant(&b.t.james, &b.s.worker, &b.sam_id, revision, given).await;
        reply.data();
    };
    regrant(3, false).await;
    let shown = b.t.james.get(&b.path()).await;
    assert_eq!(
        shown.data()["membershipIds"],
        json!([b.t.olivia_membership])
    );
    selected["revision"] = json!(2);
    selected["membershipIds"] = json!([b.t.olivia_membership]);
    b.edit(selected).await.data();
    regrant(4, true).await;
    assert!(b.sam.list(BOTS).await.is_empty());
}
