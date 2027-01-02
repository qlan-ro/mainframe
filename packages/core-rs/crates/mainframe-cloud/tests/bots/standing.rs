//! Whether a bot's worker learns that a member's access ended after their tickets did.
use std::time::Duration;

use serde_json::{Value, json};

use super::{BOTS, Setup, create, setup};
use crate::support::{Client, Harness, NORTHWIND, Team, person, team};
use crate::workers::{WORKERS, grant};

const CHECK: &str = "/v1/bot-access/check";
const STANDING: &str = "/v1/bot-access/standing";

struct Shared {
    h: Harness,
    t: Team,
    s: Setup,
    bot: String,
}

/// James's bot, on a worker Olivia may use too.
async fn shared() -> Shared {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.str("id");
    let olivia = &t.olivia_membership;
    grant(&t.james, &s.worker, olivia, 1, true).await.data();
    Shared { h, t, s, bot }
}

impl Shared {
    /// What the worker gets for a ticket of `member`.
    async fn grant_of(&self, member: &Client) -> Value {
        let ticket = member
            .post(&format!("{BOTS}/{}/access", self.bot), json!({}))
            .await
            .str("ticket");
        let input = json!({"projectId":"northwind", "workerId":self.s.worker, "botId":self.bot,
            "ticket":ticket});
        let reply = self.h.anonymous().post(CHECK, input).await;
        reply.data().clone()
    }

    async fn question(&self, member: &Client) -> Value {
        let receipt = self.grant_of(member).await["receipt"].clone();
        json!({"projectId":"northwind", "workerId":self.s.worker, "botId":self.bot,
            "receipt":receipt})
    }

    async fn standing(&self, question: &Value) -> Value {
        let reply = self.h.anonymous().post(STANDING, question.clone()).await;
        reply.data().clone()
    }

    async fn stands(&self, question: &Value) -> bool {
        let standing = self.standing(question).await;
        let active = standing["active"].as_bool().unwrap();
        assert_eq!(standing, json!({"active":active, "removed":false}));
        active
    }

    /// Shares the bot with a third member only.
    async fn leave_olivia_out(&self) {
        let client = self.h.client(&person("Sam"));
        let joined = client.accept(&self.t.james.invite().await).await;
        let sam = joined.str("membershipId");
        let given = grant(&self.t.james, &self.s.worker, &sam, 2, true).await;
        given.data();
        let edit = json!({"revision":1, "name":"Designer", "instructions":"", "model":null,
            "audience":"selected", "membershipIds":[sam]});
        let path = format!("{BOTS}/{}", self.bot);
        self.t.james.put(&path, edit).await.data();
    }
}

#[tokio::test]
async fn the_ticket_check_names_the_current_project_owner() {
    let x = shared().await;
    assert_eq!(x.grant_of(&x.t.james).await["projectOwner"], true);
    assert_eq!(x.grant_of(&x.t.olivia).await["projectOwner"], false);
    let to = json!({"membershipId":x.t.olivia_membership});
    let transfer = format!("{NORTHWIND}/transfer");
    x.t.james.post(&transfer, to).await.data();
    assert_eq!(x.grant_of(&x.t.james).await["projectOwner"], false);
    assert_eq!(x.grant_of(&x.t.olivia).await["projectOwner"], true);
}

#[tokio::test(start_paused = true)]
async fn a_receipt_outlasts_the_ticket_and_a_restart_while_the_access_lasts() {
    let mut x = shared().await;
    let (olivia, james) = (x.question(&x.t.olivia).await, x.question(&x.t.james).await);
    assert_ne!(olivia["receipt"], james["receipt"]);
    assert_eq!(x.question(&x.t.olivia).await, olivia, "it never changes");
    tokio::time::advance(Duration::from_secs(301)).await;
    assert!(x.stands(&olivia).await);
    x.h = x.h.reopen();
    assert!(x.stands(&olivia).await);
    for field in ["projectId", "workerId", "botId", "receipt"] {
        let mut wrong = olivia.clone();
        wrong[field] = json!("other");
        assert!(!x.stands(&wrong).await, "{field}");
    }
}

#[tokio::test]
async fn every_way_to_lose_the_bot_ends_only_that_members_standing() {
    for case in ["worker access", "membership", "audience"] {
        let x = shared().await;
        let (gone, kept) = (x.question(&x.t.olivia).await, x.question(&x.t.james).await);
        let olivia = &x.t.olivia_membership;
        match case {
            "worker access" => {
                let revoked = grant(&x.t.james, &x.s.worker, olivia, 2, false).await;
                revoked.data();
            }
            "membership" => {
                let path = format!("{NORTHWIND}/members/{olivia}");
                x.t.james.delete(&path).await.data();
            }
            _ => x.leave_olivia_out().await,
        }
        assert!(!x.stands(&gone).await, "{case}");
        assert!(x.stands(&kept).await, "{case}");
    }
}

#[tokio::test]
async fn a_retired_worker_and_a_deleted_project_end_everyones_standing() {
    let x = shared().await;
    let owner = x.question(&x.t.james).await;
    let retire = format!("{WORKERS}/{}/retire", x.s.worker);
    let body = json!({"revision":2, "requestId":"end"});
    x.t.james.post(&retire, body).await.data();
    assert!(!x.stands(&owner).await);
    let x = shared().await;
    let owner = x.question(&x.t.james).await;
    x.t.james.delete(NORTHWIND).await.data();
    assert!(!x.stands(&owner).await);
}

#[tokio::test]
async fn a_removed_bot_is_named_only_to_members_who_can_still_read_it() {
    let x = shared().await;
    let (olivia, james) = (x.question(&x.t.olivia).await, x.question(&x.t.james).await);
    let path = format!("{BOTS}/{}?revision=1", x.bot);
    x.t.james.delete(&path).await.data();
    let removed = json!({"active":true, "removed":true});
    assert_eq!(x.standing(&olivia).await, removed);
    let member = &x.t.olivia_membership;
    grant(&x.t.james, &x.s.worker, member, 2, false)
        .await
        .data();
    assert!(!x.stands(&olivia).await);
    assert_eq!(x.standing(&james).await, removed);
}
