//! Who reaches which project route: every route of the project API against everyone it is closed to.

use axum::http::{Method, StatusCode};
use mainframe_cloud::VerifiedMember;
use serde_json::{Value, json};

use crate::bots::{BOTS, TEMPLATES, create, setup};
use crate::notices::{offer, publish, share};
use crate::support::{Client, Harness, ISSUES, NORTHWIND, Team, person, team};

/// Method, path under the project and body. `$name` stands for the ID of something that exists.
type Route = (&'static str, &'static str, &'static str);

#[rustfmt::skip]
const MEMBERS: [Route; 54] = [
    ("GET", "", ""),
    ("GET", "/members", ""),
    ("GET", "/members/$member/keys", ""),
    ("GET", "/coordinator", ""),
    ("GET", "/settings", ""),
    ("GET", "/issues", ""),
    ("POST", "/issues", r#"{"title":"T","requestId":"r"}"#),
    ("GET", "/issues/$issue", ""),
    ("PATCH", "/issues/$issue", r#"{"revision":1}"#),
    ("GET", "/issues/$issue/comments", ""),
    ("POST", "/issues/$issue/comments", r#"{"body":"Hi","requestId":"r"}"#),
    ("GET", "/knowledge", ""),
    ("GET", "/knowledge/revisions", ""),
    ("POST", "/knowledge/entries", r#"{"text":"T","requestId":"r"}"#),
    ("GET", "/artifact-folders", ""),
    ("POST", "/artifact-folders", r#"{"name":"F"}"#),
    ("GET", "/artifacts", ""),
    ("POST", "/artifacts", r#"{"expectedVersion":0,"requestId":"r","bundle":{"title":"T","entrypoint":"a","files":[]}}"#),
    ("GET", "/artifacts/reviews", ""),
    ("GET", "/artifacts/$artifact", ""),
    ("PATCH", "/artifacts/$artifact", r#"{"title":"T"}"#),
    ("GET", "/artifacts/$artifact/versions", ""),
    ("GET", "/artifacts/$artifact/versions/1", ""),
    ("POST", "/artifacts/$artifact/versions/1/issues", r#"{"issueId":"$issue"}"#),
    ("POST", "/artifacts/$artifact/versions/1/comments", r#"{"body":"Hi","requestId":"r"}"#),
    ("POST", "/artifacts/$artifact/versions/1/comments/c/resolve", ""),
    ("POST", "/artifacts/$artifact/versions/1/comments/c/reopen", ""),
    ("POST", "/artifacts/$artifact/versions/1/reviews", r#"{"reviewerId":"$member","requestId":"r"}"#),
    ("POST", "/artifacts/$artifact/versions/1/reviews/r/complete", ""),
    ("GET", "/bot-templates", ""),
    ("GET", "/workers", ""),
    ("GET", "/workers/$worker", ""),
    ("POST", "/workers/$worker/access", "{}"),
    ("POST", "/workers/$worker/access/release", r#"{"ticket":"t"}"#),
    ("GET", "/shared-bots", ""),
    ("GET", "/shared-bots?removed=true", ""),
    ("POST", "/shared-bots/$bot/access", "{}"),
    ("POST", "/shared-bots/$bot/access/release", r#"{"ticket":"t"}"#),
    ("GET", "/shares", ""),
    ("POST", "/shares", r#"{"requestId":"r","sourceId":"branch_zzzzzzzzzzzzzzzzzzzzz","audience":"project"}"#),
    ("GET", "/shares/$share", ""),
    ("PATCH", "/shares/$share", r#"{"revision":1,"audience":"project"}"#),
    ("DELETE", "/shares/$share", ""),
    ("POST", "/shares/$share/source", ""),
    ("POST", "/shares/$share/relay", r#"{"publicKey":"k"}"#),
    ("GET", "/handoffs", ""),
    ("POST", "/handoffs", r#"{"requestId":"r","sourceId":"c","recipientId":"$member","title":"T"}"#),
    ("POST", "/handoffs/$offer/accept", ""),
    ("POST", "/handoffs/$offer/decline", ""),
    ("POST", "/handoffs/$offer/withdraw", ""),
    ("POST", "/handoffs/$offer/complete", r#"{"publicKey":"k"}"#),
    ("GET", "/handoffs/$offer/source", ""),
    ("POST", "/handoffs/$offer/source", r#"{"publicKey":"k"}"#),
    ("POST", "/handoffs/$offer/relay", r#"{"publicKey":"k"}"#),
];

#[rustfmt::skip]
const OWNER: [Route; 18] = [
    ("DELETE", "", ""),
    ("DELETE", "/members/$owner", ""),
    ("POST", "/transfer", r#"{"membershipId":"$member"}"#),
    ("PUT", "/coordinator", r#"{"name":"Mira","revision":0}"#),
    ("PUT", "/settings", r#"{"sharedBotVoice":true,"revision":0}"#),
    ("PUT", "/knowledge/instructions", r#"{"revision":0,"instructions":"I"}"#),
    ("GET", "/invitations", ""),
    ("POST", "/invitations", r#"{"publicKey":"k","proof":"p"}"#),
    ("DELETE", "/invitations/i", ""),
    ("POST", "/bot-templates", r#"{"name":"T","requestId":"r"}"#),
    ("PATCH", "/bot-templates/$template", r#"{"revision":1,"name":"T"}"#),
    ("POST", "/workers", r#"{"requestId":"r","name":"W","publicId":"w"}"#),
    ("PUT", "/workers/$worker/grants/$member", r#"{"revision":1,"requestId":"r","granted":true}"#),
    ("POST", "/workers/$worker/retire", r#"{"revision":1,"requestId":"r"}"#),
    ("POST", "/shared-bots", r#"{"workerId":"$worker","name":"B","instructions":"I","skills":[],"requestId":"r"}"#),
    ("GET", "/shared-bots/$bot", ""),
    ("PUT", "/shared-bots/$bot", r#"{"revision":1,"name":"B","instructions":"","model":null,"audience":"project"}"#),
    ("DELETE", "/shared-bots/$bot?revision=1", ""),
];

pub(crate) struct Ids(Vec<(&'static str, String)>);

impl Ids {
    /// One of everything a project holds, made by its owner.
    pub(crate) async fn new(t: &Team) -> Self {
        let s = setup(t).await;
        let issue = json!({"title":"Review", "requestId":"issue"});
        let template = json!({"name":"Designer", "requestId":"designer"});
        Self(vec![
            ("$issue", t.james.post(ISSUES, issue).await.str("id")),
            ("$artifact", publish(t, "brief").await),
            ("$bot", create(&t.james, &s).await.str("id")),
            ("$share", share(t, 'a', json!({"audience":"project"})).await),
            ("$offer", offer(t).await),
            ("$member", t.olivia_membership.clone()),
            ("$owner", t.james_membership.clone()),
            (
                "$template",
                t.james.post(TEMPLATES, template).await.str("id"),
            ),
            ("$worker", s.worker),
        ])
    }

    fn fill(&self, text: &str) -> String {
        let filled = self.0.iter();
        filled.fold(text.to_owned(), |text, (name, id)| text.replace(name, id))
    }

    pub(crate) fn set(&mut self, name: &str, id: &str) {
        let slot = self.0.iter_mut().find(|(known, _)| *known == name);
        slot.unwrap().1 = id.to_owned();
    }

    /// What `client` hears from each route a member may use, whether it is refused or not.
    pub(crate) async fn every_answer(&self, client: &Client) -> Vec<(String, Value)> {
        let mut answers = Vec::new();
        for (method, path, body) in &MEMBERS {
            let path = self.fill(&format!("{NORTHWIND}{path}"));
            let body = serde_json::from_str(&self.fill(body)).ok();
            let reply = client.send(method.parse().unwrap(), &path, body, &[]).await;
            answers.push((format!("{method} {path}"), reply.body));
        }
        answers
    }

    async fn refused(
        &self,
        (who, client): (&str, &Client),
        (method, path, body): &Route,
        status: StatusCode,
        code: &str,
    ) {
        let body: Option<Value> = serde_json::from_str(&self.fill(body)).ok();
        let path = self.fill(&format!("{NORTHWIND}{path}"));
        let method: Method = method.parse().unwrap();
        let reply = client.send(method.clone(), &path, body, &[]).await;
        let got = (reply.status, reply.body["code"].as_str());
        assert_eq!(got, (status, Some(code)), "{who}: {method} {path}");
    }
}

/// Somebody whose app signed in and out again.
async fn signed_out(h: &Harness, name: &str) -> Client {
    let grant = h.store.sign_in(person(name)).await.unwrap();
    let session = VerifiedMember {
        session_id: Some(grant.session().to_owned()),
        ..person(name)
    };
    h.store.sign_out(session.clone(), false).await.unwrap();
    h.client(&session)
}

#[tokio::test]
async fn every_project_route_is_closed_without_a_live_membership_and_owner_routes_to_members() {
    let h = Harness::new();
    let t = team(&h).await;
    let ids = Ids::new(&t).await;
    for route in &OWNER {
        let member = ("a member", &t.olivia);
        ids.refused(member, route, StatusCode::FORBIDDEN, "owner_required")
            .await;
    }
    let olivia = format!("{NORTHWIND}/members/{}", t.olivia_membership);
    t.james.delete(&olivia).await.data();
    let holder = h.client(&person("Sam"));
    let link = json!({"link":t.james.invite().await});
    holder.post("/v1/invitations/preview", link).await.data();
    let (owner, nobody) = (signed_out(&h, "James").await, h.anonymous());
    for route in MEMBERS.iter().chain(&OWNER) {
        for who in [("a removed member", &t.olivia), ("holds a link", &holder)] {
            ids.refused(who, route, StatusCode::NOT_FOUND, "project_not_found")
                .await;
        }
        for who in [("the owner, signed out", &owner), ("no account", &nobody)] {
            ids.refused(who, route, StatusCode::UNAUTHORIZED, "unauthenticated")
                .await;
        }
    }
    assert_eq!(t.james.list(BOTS).await.len(), 1, "nothing changed");
}
