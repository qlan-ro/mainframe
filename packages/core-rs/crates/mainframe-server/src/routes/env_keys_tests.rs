//! A key for a program: it goes from the request into one file, nowhere else.

use std::sync::Arc;

use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission};
use mainframe_chat::credential_waits::CredentialWaits as _;
use mainframe_orchestration::ports::CredentialUse as _;
use serde_json::{Value, json};

use crate::chat_test_support::StubAdapter;
use crate::credential_http::test_support::call;
use crate::credentials::test_support::{HOST, World, files_containing};
use crate::ctx::AppCtx;
use crate::orchestration_deps::DaemonCredentialUse;
use crate::routes::route_test_support::RouteClient;

const KEY: &str = "made-up-value-7431";

struct Desk {
    world: World,
    client: RouteClient,
    folder: tempfile::TempDir,
}

async fn store(world: &World, sql: String, values: [String; 2]) {
    let stored = world
        .db
        .call(move |db| Ok::<_, mainframe_db::DbError>(db.connection().execute(&sql, values)?));
    assert_eq!(stored.await.unwrap(), 1);
}

impl Desk {
    async fn new() -> Self {
        let (world, folder) = (World::new().await, tempfile::tempdir().unwrap());
        let git = std::process::Command::new("git")
            .args(["init", "-q"])
            .current_dir(&folder)
            .status();
        assert!(git.unwrap().success());
        let (path, project) = (
            folder.path().to_str().unwrap().to_string(),
            world.project.clone(),
        );
        let set = "UPDATE projects SET path = ?1 WHERE id = ?2";
        store(&world, set.into(), [path, project]).await;
        let ctx = AppCtx::test_builder(world.db.clone(), world.dir.path().to_path_buf())
            .credentials(world.service.clone())
            .build()
            .unwrap();
        let client = RouteClient::start(Arc::new(ctx)).await;
        Self {
            world,
            client,
            folder,
        }
    }

    /// Asks as the agent does, and answers with the request's route.
    async fn asked(&self) -> String {
        let tools = DaemonCredentialUse::new(self.world.service.clone());
        for _ in 0..2 {
            tools
                .ask_env_key(&self.world.chat, "POSTBOX_KEY")
                .await
                .unwrap();
        }
        let waiting = self.waiting().await;
        let [one] = &waiting.as_array().unwrap()[..] else {
            panic!("asked once: {waiting}")
        };
        assert_eq!(
            (&one["name"], &one["git"]),
            (&json!("POSTBOX_KEY"), &json!(true))
        );
        assert_eq!(self.status().await, "waiting");
        format!("/api/env-keys/{}", one["id"].as_str().unwrap())
    }

    async fn person_writes(&self) -> bool {
        let submission = PromptSubmission {
            text: "I set it myself".into(),
            content: Vec::new(),
            attachment_ids: None,
            invocation: None,
            route: PromptRoute::Hold,
            message_id: None,
            turn_context: None,
            read_only: false,
        };
        let chats = &self.client.ctx.chat.chat_manager;
        let sent = chats.submit_prompt(&self.world.chat, submission);
        sent.await.is_ok()
    }

    async fn waiting(&self) -> Value {
        let route = format!("GET /api/env-keys?chatId={}", self.world.chat);
        self.client.data(&route, "").await
    }

    async fn status(&self) -> String {
        let rows = self.client.data("GET /api/chats?recent=100", "").await;
        let mut rows = rows.as_array().unwrap().iter();
        let row = rows.find(|row| row["id"] == self.world.chat).unwrap();
        row["displayStatus"].as_str().unwrap().to_string()
    }

    fn file(&self) -> Option<String> {
        std::fs::read_to_string(self.folder.path().join(".env.local")).ok()
    }
}

#[tokio::test]
async fn a_typed_key_reaches_the_file_and_nothing_else() {
    let desk = Desk::new().await;
    let route = desk.asked().await;
    std::fs::write(desk.folder.path().join(".env.local"), "OTHER=stays-here\n").unwrap();

    let (_, answer) = desk
        .client
        .send(&format!("POST {route}"), json!({ "value": KEY }))
        .await;
    // The test daemon has no agent to tell.
    assert_eq!(answer["code"], "agent_not_told");
    let answer = answer.to_string();
    assert!(
        answer.contains("The key is saved in .env.local"),
        "{answer}"
    );
    assert!(
        !answer.contains(KEY) && !answer.contains("stays-here"),
        "{answer}"
    );
    assert_eq!(
        desk.file().unwrap(),
        format!("OTHER=stays-here\nPOSTBOX_KEY={KEY}\n")
    );
    assert_eq!(desk.waiting().await, json!([]));
    assert_eq!(desk.status().await, "idle");
    let kept = files_containing(desk.world.dir.path(), KEY);
    assert!(kept.is_empty(), "{kept:?}");
    let again = desk
        .client
        .send(&format!("POST {route}"), json!({ "value": KEY }))
        .await;
    assert_eq!(again.1["code"], "request_not_found");
}

#[tokio::test]
async fn a_key_that_cannot_be_saved_is_asked_for_still_and_not_repeated() {
    let desk = Desk::new().await;
    let route = desk.asked().await;
    let two_lines = json!({ "value": format!("{KEY}\n{KEY}") }).to_string();
    let no_text = json!({ "value": [KEY] }).to_string();
    for (sent, code) in [(two_lines, "invalid_env_value"), (no_text, "invalid_body")] {
        let (_, body) = desk.client.send(&format!("POST {route}"), sent).await;
        assert_eq!(body["code"], code);
        assert!(!body.to_string().contains(KEY), "{body}");
        assert_eq!(desk.waiting().await.as_array().unwrap().len(), 1);
    }
    assert_eq!(desk.file(), None);

    desk.client.send(&format!("DELETE {route}"), "").await;
    assert_eq!(desk.waiting().await, json!([]));
    assert_eq!(desk.file(), None);
}

#[tokio::test]
async fn a_key_goes_into_the_folder_the_session_works_in() {
    for column in ["bound_project_path", "scratch_path", "worktree_path"] {
        let desk = Desk::new().await;
        let own = tempfile::tempdir().unwrap();
        let path = own.path().to_str().unwrap().to_string();
        let set = format!("UPDATE chats SET {column} = ?1 WHERE id = ?2");
        store(&desk.world, set, [path, desk.world.chat.clone()]).await;
        let tools = DaemonCredentialUse::new(desk.world.service.clone());
        tools
            .ask_env_key(&desk.world.chat, "POSTBOX_KEY")
            .await
            .unwrap();
        let waiting = desk.waiting().await;
        assert_eq!(waiting[0]["git"], false, "{column}");

        let route = format!("POST /api/env-keys/{}", waiting[0]["id"].as_str().unwrap());
        desk.client.send(&route, json!({ "value": KEY })).await;
        let written = std::fs::read_to_string(own.path().join(".env.local"));
        assert_eq!(written.unwrap(), format!("POSTBOX_KEY={KEY}\n"), "{column}");
        assert_eq!(desk.file(), None, "{column}");
    }
}

#[tokio::test]
async fn a_message_from_the_person_ends_the_wait_once_the_agent_has_it() {
    let desk = Desk::new().await;
    desk.asked().await;
    let ctx = &desk.client.ctx;
    let working = ctx.chat.chat_manager.working_sessions().unwrap();
    assert!(working.is_empty(), "a restart would stop {working:?}");
    assert!(!desk.person_writes().await, "no agent to take it");
    assert_eq!(desk.waiting().await.as_array().unwrap().len(), 1);

    let agent = StubAdapter::live("claude");
    ctx.core.adapter_registry.register(agent);
    let mut events = ctx.core.broadcast.subscribe();
    assert!(desk.person_writes().await);
    assert_eq!(desk.waiting().await, json!([]));
    assert_ne!(desk.status().await, "waiting");
    let told = std::iter::from_fn(|| events.try_recv().ok())
        .map(|event| serde_json::to_value(event).unwrap())
        .filter(|event| event["type"] == "chat.updated")
        .last();
    assert_ne!(told.unwrap()["chat"]["displayStatus"], "waiting");
}

#[tokio::test]
async fn an_answered_key_still_counts_until_the_agent_was_told() {
    let desk = Desk::new().await;
    desk.asked().await;
    let (service, chat) = (&desk.world.service, &desk.world.chat);
    let chats = &desk.client.ctx.chat.chat_manager;
    let id = service.env_keys(chat)[0].id.clone();
    let request = service.answer_env_key(&id, None).await.unwrap();
    assert_eq!(desk.waiting().await, json!([]));
    assert_eq!(desk.status().await, "waiting");
    assert!(chats.awaits_env_key(chat));

    service.env_key_told(&request);
    assert_eq!(desk.status().await, "idle");
    assert!(!chats.awaits_env_key(chat));
}

#[tokio::test]
async fn a_crashed_agent_s_chat_waits_for_its_key_and_for_no_approval() {
    let desk = Desk::new().await;
    desk.world.credential("Example").await;
    desk.asked().await;
    let (service, chat) = (&desk.world.service, &desk.world.chat);
    let tools = DaemonCredentialUse::new(service.clone());
    let get = call("GET", &format!("https://{HOST}/v1/items"));
    tools.ask_once(chat, &get).await.unwrap();
    service.withdraw_approvals(chat);
    assert!(service.requests().is_empty());
    assert_eq!(desk.waiting().await.as_array().unwrap().len(), 1);
    assert_eq!(desk.status().await, "waiting");
}
