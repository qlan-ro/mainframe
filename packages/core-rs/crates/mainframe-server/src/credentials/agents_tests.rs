//! An agent's request, from asking the person to the answer of the server.

use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::response::{IntoResponse as _, Response};
use mainframe_automations::credentials::KeychainState;
use mainframe_chat::credential_waits::CredentialWaits as _;
use mainframe_orchestration::errors::{ErrorCode, PortError};
use mainframe_orchestration::ports::{Approval, CredentialCall, CredentialUse, Sent};
use mainframe_types::credential::{CredentialAccess, CredentialPurpose, GrantDuration, Grantee};

use super::test_support::{HOST, SECRET, World, bot, create, files_containing, project};
use super::*;
use crate::credential_http::test_support::{Server, call};
use crate::orchestration_deps::DaemonCredentialUse;

struct Agent {
    world: World,
    server: Server,
    tools: DaemonCredentialUse,
}

impl Agent {
    async fn new() -> Self {
        let world = World::new().await;
        world.credential("Example").await;
        let server = Server::start(|got| -> Response {
            format!("you sent {}", got.headers["authorization"]).into_response()
        })
        .await;
        let tools = DaemonCredentialUse::over(world.service.clone(), server.outbound());
        Self {
            world,
            server,
            tools,
        }
    }

    fn call(method: &str) -> CredentialCall {
        call(method, &format!("https://{HOST}/v1/items"))
    }

    /// Whether the call went out for `chat`.
    async fn sends(&self, chat: &str, method: &str) -> bool {
        let sent = self.tools.send(chat, Self::call(method)).await.unwrap();
        sent != Sent::NeedsApproval
    }

    async fn asks(&self, chat: &str, method: &str) -> Approval {
        self.tools.ask(chat, &Self::call(method)).await.unwrap()
    }

    /// Signs the one waiting request and returns what it was for.
    async fn approve(&self) -> CheckedGrant {
        let [request] = &self.world.service.requests()[..] else {
            panic!("one request waits")
        };
        let approval = self.world.app.sign(request, None);
        let service = &self.world.service;
        service.approve(&request.id, approval).await.unwrap();
        request.fields.grant.clone().unwrap()
    }

    async fn refusal(&self, chat: &str, call: CredentialCall) -> ErrorCode {
        match self.tools.send(chat, call).await.unwrap_err() {
            PortError::Public(err) => err.code,
            PortError::Internal(err) => panic!("{err}"),
        }
    }
}

#[tokio::test]
async fn a_chat_asks_once_and_sends_after_the_approval() {
    let agent = Agent::new().await;
    let (chat, waiting) = (agent.world.chat.clone(), Approval::Waiting);
    assert!(!agent.sends(&chat, "GET").await);
    assert_eq!(agent.asks(&chat, "GET").await, waiting);
    assert_eq!(agent.asks(&chat, "HEAD").await, waiting);
    assert_eq!(agent.world.service.requests().len(), 1);
    assert!(agent.server.got().is_empty());

    let grant = agent.approve().await;
    assert_eq!(grant.grantee, project(&agent.world.project));
    assert_eq!(grant.chat_id.as_deref(), Some(chat.as_str()));
    assert_eq!(
        (grant.access, grant.duration),
        (CredentialAccess::Read, GrantDuration::Chat)
    );
    assert_eq!(agent.asks(&chat, "GET").await, Approval::Approved);
    let sent = agent.tools.send(&chat, Agent::call("GET")).await.unwrap();
    let Sent::Answer(answer) = sent else {
        panic!("the grant covers it")
    };
    assert_eq!(
        answer.body.as_deref(),
        Some("you sent Bearer [credential removed]")
    );
    let got = agent.server.got();
    assert_eq!(got[0].headers["authorization"], format!("Bearer {SECRET}"));
    assert!(files_containing(agent.world.dir.path(), SECRET).is_empty());
}

#[tokio::test]
async fn a_read_grant_does_not_write_and_the_wider_one_is_asked_for() {
    let agent = Agent::new().await;
    let chat = agent.world.chat.clone();
    agent.asks(&chat, "GET").await;
    agent.approve().await;
    assert!(agent.sends(&chat, "GET").await);
    assert!(!agent.sends(&chat, "DELETE").await);
    assert_eq!(agent.asks(&chat, "DELETE").await, Approval::Waiting);
    assert_eq!(agent.approve().await.access, CredentialAccess::ReadWrite);
    assert!(agent.sends(&chat, "DELETE").await);
}

#[tokio::test]
async fn a_declined_request_is_told_once_and_then_asked_again() {
    let agent = Agent::new().await;
    let chat = agent.world.chat.clone();
    agent.asks(&chat, "GET").await;
    let id = agent.world.service.requests()[0].id.clone();
    agent.world.service.decline(&id).unwrap();
    assert_eq!(agent.asks(&chat, "GET").await, Approval::Declined);
    assert!(!agent.sends(&chat, "GET").await);
    assert!(agent.world.service.requests().is_empty());
    assert_eq!(agent.asks(&chat, "GET").await, Approval::Waiting);
    assert_eq!(agent.world.service.requests().len(), 1);
}

#[derive(Default)]
struct Told(Mutex<Vec<(&'static str, String)>>);

impl ChatAttention for Told {
    fn asked(&self, chat_id: &str) {
        self.0.lock().unwrap().push(("asked", chat_id.into()));
    }

    fn settled(&self, chat_id: &str) {
        self.0.lock().unwrap().push(("settled", chat_id.into()));
    }
}

#[tokio::test]
async fn a_request_nobody_answers_stops_waiting_and_is_told_as_expired() {
    let agent = Agent::new().await;
    let (service, chat) = (&agent.world.service, agent.world.chat.clone());
    let told = Arc::new(Told::default());
    service.attach_attention(told.clone());
    agent.asks(&chat, "GET").await;
    agent.asks(&chat, "HEAD").await;
    assert_eq!(service.waiting_chats(), HashSet::from([chat.clone()]));

    tokio::time::pause();
    tokio::task::yield_now().await;
    tokio::time::advance(Duration::from_secs(600)).await;
    tokio::task::yield_now().await;
    tokio::time::resume();
    assert!(service.waiting_chats().is_empty());
    let events = [("asked", chat.clone()), ("settled", chat.clone())];
    assert_eq!(*told.0.lock().unwrap(), events, "asked once, ended once");
    assert_eq!(agent.asks(&chat, "GET").await, Approval::Expired);
    assert_eq!(agent.asks(&chat, "GET").await, Approval::Waiting);
}

#[tokio::test]
async fn a_bot_asks_for_itself_and_its_grant_reaches_no_other_chat() {
    let agent = Agent::new().await;
    let world = &agent.world;
    let (finch, direct) = world.finch.clone();
    agent.asks(&direct, "GET").await;
    assert_eq!(agent.approve().await.grantee, bot(&finch));
    let id = world.service.list().await.unwrap()[0].id.clone();
    let always = |grantee: Grantee| Change::Grant {
        credential_id: id.clone(),
        grantee,
        access: CredentialAccess::Read,
        duration: GrantDuration::Always,
        chat_id: None,
    };
    world.approved(always(bot(&finch)), None).await.unwrap();
    world.delegate(direct.clone(), world.chat.clone()).await;

    assert!(agent.sends(&direct, "GET").await);
    assert!(!agent.sends(&world.atlas.1, "GET").await, "the coordinator");
    assert!(!agent.sends(&world.chat, "GET").await, "a delegated child");
    agent.asks(&world.chat, "GET").await;
    assert!(agent.approve().await.delegated);
    assert!(agent.sends(&world.chat, "GET").await);
}

#[tokio::test]
async fn a_removed_grant_ends_with_the_next_request() {
    let agent = Agent::new().await;
    let chat = agent.world.chat.clone();
    agent.asks(&chat, "GET").await;
    agent.approve().await;
    assert!(agent.sends(&chat, "GET").await);
    let service = &agent.world.service;
    let id = service.list().await.unwrap()[0].id.clone();
    let grant = service.grants(&id).await.unwrap()[0].id.clone();
    service.remove_grant(&id, &grant).await.unwrap();
    assert!(!agent.sends(&chat, "GET").await);
    assert_eq!(agent.server.got().len(), 1);
}

#[tokio::test]
async fn a_call_nobody_can_approve_is_refused_without_asking() {
    let agent = Agent::new().await;
    let world = &agent.world;
    let voice = Change::Create {
        name: "OpenAI voice".into(),
        purpose: CredentialPurpose::Voice,
        hosts: vec![HOST.into()],
        access: CredentialAccess::ReadWrite,
    };
    let key = Some("sk-voice-0123456789abcdef");
    world.approved(voice, key).await.unwrap();
    let Change::Create { hosts, .. } = create("Reader", CredentialPurpose::Agent) else {
        unreachable!()
    };
    let reader = Change::Create {
        name: "Reader".into(),
        purpose: CredentialPurpose::Agent,
        hosts,
        access: CredentialAccess::Read,
    };
    world.approved(reader, Some(SECRET)).await.unwrap();
    let named = |name: &str, method: &str| CredentialCall {
        credential: name.into(),
        ..Agent::call(method)
    };
    let chat = world.chat.as_str();
    for (chat, call, code) in [
        (chat, named("nothing", "GET"), ErrorCode::CredentialNotFound),
        (
            chat,
            named("OpenAI voice", "GET"),
            ErrorCode::CredentialNotFound,
        ),
        (chat, named("Reader", "POST"), ErrorCode::CredentialRefused),
        (
            chat,
            call("GET", "https://evil.example.com/"),
            ErrorCode::CredentialRefused,
        ),
        ("unknown", Agent::call("GET"), ErrorCode::CredentialRefused),
    ] {
        assert_eq!(agent.refusal(chat, call.clone()).await, code, "{call:?}");
    }
    assert!(agent.server.got().is_empty());
}

#[tokio::test]
async fn an_agent_on_a_server_without_a_key_learns_how_a_mac_gets_control() {
    let world = World::unregistered(KeychainState::Available).await;
    let tools = DaemonCredentialUse::new(world.service.clone());
    let get = Agent::call("GET");
    let insert = world.db.call(|db| {
        let new = mainframe_db::credentials::NewCredential {
            id: "cred-1".into(),
            name: "Example".into(),
            purpose: CredentialPurpose::Agent,
            hosts: vec![HOST.into()],
            access: CredentialAccess::Read,
            label: "credential:cred-1".into(),
        };
        mainframe_db::credentials::insert(db.connection(), &new)
    });
    insert.await.unwrap();
    let PortError::Public(refused) = tools.ask(&world.chat, &get).await.unwrap_err() else {
        panic!("the agent may read this")
    };
    assert_eq!(refused.code, ErrorCode::CredentialRefused);
    for way in ["over SSH", "MAINFRAME_STRICT_AUTH=1"] {
        assert!(refused.message.contains(way), "{}", refused.message);
    }
}

#[tokio::test]
async fn the_list_says_what_this_chat_may_already_do() {
    let agent = Agent::new().await;
    let chat = agent.world.chat.clone();
    let approved = async || {
        let list = agent.tools.list(&chat).await.unwrap();
        assert_eq!((list.len(), list[0].name.as_str()), (1, "Example"));
        assert_eq!(list[0].hosts, [HOST]);
        list[0].approved
    };
    assert_eq!(approved().await, None);
    agent.asks(&chat, "GET").await;
    agent.approve().await;
    assert_eq!(approved().await, Some(CredentialAccess::Read));
    agent.asks(&chat, "PUT").await;
    agent.approve().await;
    assert_eq!(approved().await, Some(CredentialAccess::ReadWrite));
}
