//! A chat whose agent waits for a credential shows that like a permission
//! prompt, and the person hears of it wherever they are.

use std::sync::Arc;

use mainframe_orchestration::ports::{Approval, CredentialUse as _};
use mainframe_types::events::DaemonEvent;
use serde_json::{Value, json};
use tokio::sync::broadcast::Receiver;

use crate::credential_http::test_support::call;
use crate::credentials::test_support::{HOST, World};
use crate::ctx::AppCtx;
use crate::orchestration_deps::DaemonCredentialUse;
use crate::routes::expo_test_support::Expo;
use crate::routes::route_test_support::RouteClient;

struct Desk {
    world: World,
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
        let client = RouteClient::start(Arc::new(ctx)).await;
        Self {
            world,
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
async fn a_new_request_is_announced_once_and_names_the_mac() {
    let mut desk = Desk::new().await;
    let chat = desk.world.chat.clone();
    desk.agent_asks(&chat).await;
    desk.agent_asks(&chat).await;
    let body = "An agent wants to use a stored credential. Approve it in Mainframe on your Mac.";
    let banners = desk.told("chat.notification", &chat);
    assert_eq!(banners.len(), 1, "a repeated call is not new");
    assert_eq!(banners[0]["kind"], "attention_request");
    assert_eq!(banners[0]["body"], body);
    let push = desk.expo.next().await;
    assert_eq!(push["title"], "Approval needed on your Mac");
    assert_eq!(push["body"], body);
    let data = json!({ "chatId": chat, "type": "credential_request" });
    assert_eq!(push["data"], data);
}

#[tokio::test]
async fn a_delegated_chat_waits_on_its_parent_and_its_push_names_both() {
    let mut desk = Desk::new().await;
    let (parent, child) = (desk.world.atlas.1.clone(), desk.world.chat.clone());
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
    assert!(body.contains("(task of"), "{body}");
    assert!(body.ends_with("in Mainframe on your Mac"), "{body}");
}
