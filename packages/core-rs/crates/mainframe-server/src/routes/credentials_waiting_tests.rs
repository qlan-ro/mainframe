//! A chat whose agent waits for a credential shows that like a permission
//! prompt, and the person hears of it wherever they are.

use std::sync::Arc;

use mainframe_orchestration::ports::{Approval, CredentialUse as _};
use mainframe_types::chat::NewChat;
use mainframe_types::credential::{CredentialAccess, GrantDuration, Grantee};
use mainframe_types::events::DaemonEvent;
use serde_json::{Value, json};
use tokio::sync::broadcast::Receiver;

use crate::credential_http::test_support::call;
use crate::credentials::Change;
use crate::credentials::test_support::{HOST, World, bot, project};
use crate::ctx::AppCtx;
use crate::orchestration_deps::DaemonCredentialUse;
use crate::routes::expo_test_support::Expo;
use crate::routes::route_test_support::RouteClient;

struct Desk {
    world: World,
    ctx: Arc<AppCtx>,
    client: RouteClient,
    expo: Expo,
    events: Receiver<DaemonEvent>,
}

impl Desk {
    async fn new() -> Self {
        let world = World::new().await;
        world.credential("Example").await;
        let expo = Expo::start().await;
        let ctx = AppCtx::test_builder(world.db.clone(), world.dir.path().to_path_buf())
            .services(expo.services(world.dir.path()))
            .credentials(world.service.clone())
            .build()
            .unwrap();
        let events = ctx.core.broadcast.subscribe();
        let ctx = Arc::new(ctx);
        let client = RouteClient::start(ctx.clone()).await;
        Self {
            world,
            ctx,
            client,
            expo,
            events,
        }
    }

    /// The first call after a decision only tells the agent about it.
    async fn agent_asks(&self, chat: &str) {
        let tools = DaemonCredentialUse::new(self.world.service.clone());
        let get = call("GET", &format!("https://{HOST}/v1/items"));
        for _ in 0..2 {
            if tools.ask(chat, &get).await.unwrap() == Approval::Waiting {
                return;
            }
        }
        panic!("no request waits");
    }

    async fn row(&self, chat: &str) -> Value {
        let rows = self.client.data("GET /api/chats?recent=100", "").await;
        let mut rows = rows.as_array().unwrap().iter();
        rows.find(|row| row["id"] == chat).unwrap().clone()
    }

    async fn another_chat(&self) -> String {
        let new = NewChat {
            project_id: self.world.project.clone(),
            adapter_id: "claude".into(),
            ..Default::default()
        };
        let created = self.world.db.call(move |db| db.chats.create(&new));
        created.await.unwrap().id
    }

    /// Whether approving `granted` also ends the request for `asked`, and its
    /// chat shows that.
    async fn covers(&mut self, asked: &Change, granted: Change) -> bool {
        let service = self.world.service.clone();
        let request = service.ask(asked.clone(), None).await.unwrap();
        let chat = request.fields.grant.unwrap().chat_id.unwrap();
        self.told("chat.updated", &chat);
        self.world.approved(granted, None).await.unwrap();
        if !service.requests().is_empty() {
            service.decline(&request.id).unwrap();
            return false;
        }
        let shown = self.told("chat.updated", &chat);
        shown.last().unwrap()["chat"]["displayStatus"] == "idle"
    }

    /// The events of `kind` about `chat` since the last look.
    fn told(&mut self, kind: &str, chat: &str) -> Vec<Value> {
        std::iter::from_fn(|| self.events.try_recv().ok())
            .map(|event| serde_json::to_value(event).unwrap())
            .filter(|event| event["type"] == kind)
            .filter(|event| event["chatId"] == chat || event["chat"]["id"] == chat)
            .collect()
    }

    async fn decide(&self, approve: bool) {
        let [request] = &self.world.service.requests()[..] else {
            panic!("one request waits")
        };
        let route = format!("/api/credentials/requests/{}", request.id);
        if approve {
            let approval = self.world.app.sign(request, None);
            let body = json!({ "keyId": approval.key_id, "signature": approval.signature });
            self.client
                .data(&format!("POST {route}/approve"), body)
                .await;
        } else {
            let (status, body) = self.client.send(&format!("DELETE {route}"), "").await;
            assert!(status.is_success(), "{body}");
        }
    }
}

#[tokio::test]
async fn a_chat_waits_like_at_a_permission_prompt_until_its_request_is_decided() {
    let mut desk = Desk::new().await;
    let chat = desk.world.chat.clone();
    assert_eq!(desk.row(&chat).await["displayStatus"], "idle");
    for approve in [false, true] {
        desk.agent_asks(&chat).await;
        assert_eq!(desk.row(&chat).await["displayStatus"], "waiting");
        let shown = desk.told("chat.updated", &chat);
        assert_eq!(shown.last().unwrap()["chat"]["displayStatus"], "waiting");

        desk.decide(approve).await;
        let shown = desk.told("chat.updated", &chat);
        let last = &shown.last().expect("nobody was told")["chat"];
        assert_eq!(last["displayStatus"], "idle", "approved: {approve}");
        assert_eq!(desk.row(&chat).await["displayStatus"], "idle");
    }
}

#[tokio::test]
async fn a_stopped_chat_stops_waiting_and_its_next_turn_asks_afresh() {
    for way in ["stop", "archive", "delete", "discard", "project", "move"] {
        let mut desk = Desk::new().await;
        let chat = desk.world.chat.clone();
        desk.agent_asks(&chat).await;
        desk.told("chat.updated", &chat);
        let manager = &desk.ctx.chat.chat_manager;
        match way {
            "stop" => drop(manager.stop_chat(&chat).await.unwrap()),
            "archive" => drop(manager.try_archive_chat(&chat, false).await.unwrap()),
            "delete" => assert!(manager.delete_chat(&chat, async {}).await.unwrap()),
            "discard" => manager.discard_chat(&chat).await.unwrap(),
            "project" => manager.remove_project(&desk.world.project).await.unwrap(),
            _ => {
                let held = manager.lock_moved_source(&chat).await;
                manager.stop_resting_source(&chat, &held).await;
            }
        }
        assert!(desk.world.service.requests().is_empty(), "{way}");
        if way == "stop" {
            let shown = desk.told("chat.updated", &chat);
            assert_eq!(shown.last().unwrap()["chat"]["displayStatus"], "idle");
            let tools = DaemonCredentialUse::new(desk.world.service.clone());
            let get = call("GET", &format!("https://{HOST}/v1/items"));
            assert_eq!(tools.ask(&chat, &get).await.unwrap(), Approval::Waiting);
        }
    }
}

#[tokio::test]
async fn removing_a_credential_ends_the_requests_about_it_and_no_others() {
    let mut desk = Desk::new().await;
    let service = desk.world.service.clone();
    let example = service.list().await.unwrap()[0].id.clone();
    let other = desk.world.credential("Other").await;
    let (chat, second) = (desk.world.chat.clone(), desk.another_chat().await);
    let home = project(&desk.world.project);
    let (read, lasts) = (CredentialAccess::Read, GrantDuration::Chat);
    let ended = grant(&example, &home, read, lasts, Some(&chat));
    service.ask(ended, None).await.unwrap();
    let kept = grant(&other, &home, read, lasts, Some(&second));
    let kept = service.ask(kept, None).await.unwrap();
    let asked = desk.told("chat.updated", &chat);
    assert_eq!(asked.last().unwrap()["chat"]["displayStatus"], "waiting");

    let route = format!("DELETE /api/credentials/{example}");
    let (status, body) = desk.client.send(&route, "").await;
    assert!(status.is_success(), "{body}");

    let shown = desk.told("chat.updated", &chat);
    let last = &shown.last().expect("nobody was told")["chat"];
    assert_eq!(last["displayStatus"], "idle");
    let left = service.requests();
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].id, kept.id);
}

fn grant(
    credential: &str,
    grantee: &Grantee,
    access: CredentialAccess,
    duration: GrantDuration,
    chat: Option<&str>,
) -> Change {
    Change::Grant {
        credential_id: credential.into(),
        grantee: grantee.clone(),
        access,
        duration,
        chat_id: chat.map(str::to_string),
    }
}

#[tokio::test]
async fn a_grant_ends_the_requests_it_covers_and_no_others() {
    use CredentialAccess::{Read, ReadWrite};
    use GrantDuration::{Always, Chat, Once};
    let mut desk = Desk::new().await;
    let example = desk.world.service.list().await.unwrap()[0].id.clone();
    let other = desk.world.credential("Other").await;
    let (second, plain) = (desk.another_chat().await, desk.world.chat.clone());
    let (finch, direct) = (bot(&desk.world.finch.0), desk.world.finch.1.clone());
    let (coordinator, home) = (bot(&desk.world.coordinator.0), project(&desk.world.project));
    let always = |credential, grantee, access| grant(credential, grantee, access, Always, None);
    let finchs = |access, duration| grant(&example, &finch, access, duration, Some(&direct));
    let homes = |access, chat| grant(&example, &home, access, Chat, Some(chat));

    let reads = finchs(Read, Chat);
    let covering = [finchs(ReadWrite, Chat), always(&example, &finch, Read)];
    for granted in covering {
        assert!(desk.covers(&reads, granted.clone()).await, "{granted:?}");
    }
    for (asked, granted) in [
        (&finchs(ReadWrite, Chat), always(&example, &finch, Read)),
        (&reads, finchs(ReadWrite, Once)),
        (&reads, always(&example, &coordinator, ReadWrite)),
        (&reads, always(&other, &finch, ReadWrite)),
        (&homes(Read, &plain), homes(ReadWrite, &second)),
    ] {
        assert!(!desk.covers(asked, granted.clone()).await, "{granted:?}");
    }
}

#[tokio::test]
async fn a_new_request_is_announced_once_and_names_the_mac() {
    let mut desk = Desk::new().await;
    let chat = desk.world.chat.clone();
    desk.agent_asks(&chat).await;
    desk.agent_asks(&chat).await;
    let body = "An agent wants to use a stored credential. Approve it in Mainframe on your Mac.";
    let listed = desk.told("chat.notification", &chat);
    assert!(listed.is_empty(), "the session list tells of the wait");
    let push = desk.expo.next().await;
    assert_eq!(push["title"], "Approval needed on your Mac");
    assert_eq!(push["body"], body);
    let data = json!({ "chatId": chat, "type": "credential_request" });
    assert_eq!(push["data"], data);
    let again = tokio::time::timeout(std::time::Duration::from_millis(300), desk.expo.next());
    assert!(again.await.is_err(), "a repeated call is not new");
}

#[tokio::test]
async fn a_delegated_chat_waits_on_its_parent_and_its_push_names_both() {
    let mut desk = Desk::new().await;
    let (parent, child) = (desk.world.coordinator.1.clone(), desk.world.chat.clone());
    desk.world.delegate(parent.clone(), child.clone()).await;
    let (above, below) = (parent.clone(), child.clone());
    let nested = desk
        .world
        .db
        .call(move |db| db.chats.set_agent_lineage(&below, &above, Some(&above)));
    nested.await.unwrap();
    assert_eq!(desk.row(&parent).await["delegatedWaiting"], false);

    desk.agent_asks(&child).await;
    assert_eq!(desk.row(&parent).await["delegatedWaiting"], true);
    let push = desk.expo.next().await;
    assert_eq!(push["data"]["chatId"], json!(parent));
    let body = push["body"].as_str().unwrap();
    assert!(body.contains("(sub-agent of"), "{body}");
    assert!(body.ends_with("in Mainframe on your Mac"), "{body}");
    desk.world.service.ask_env_key(&child, "KEY").await.unwrap();
    let body = desk.expo.next().await["body"].to_string();
    assert!(body.ends_with("\") needs a key\""), "{body}");
}

#[tokio::test]
async fn only_an_agent_credential_can_be_tried_again() {
    let desk = Desk::new().await;
    let chat = desk.world.chat.clone();
    let id = desk.world.service.list().await.unwrap()[0].id.clone();
    for (id, code) in [("nope", "credential_not_found"), (id.as_str(), "")] {
        let route = format!("POST /api/credentials/{id}/retry/{chat}");
        let (status, body) = desk.client.send(&route, "").await;
        // The test daemon has no agent to start, so a known credential gets as far as that.
        assert_eq!(body["code"].as_str().unwrap_or_default(), code, "{body}");
        assert!(!status.is_success(), "{body}");
    }
}
