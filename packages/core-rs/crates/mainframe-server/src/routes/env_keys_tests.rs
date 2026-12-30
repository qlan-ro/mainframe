//! A key for a program: it goes from the request into one file, nowhere else.

use std::sync::Arc;

use mainframe_orchestration::ports::CredentialUse as _;
use serde_json::{Value, json};

use crate::credentials::test_support::{World, files_containing};
use crate::ctx::AppCtx;
use crate::orchestration_deps::DaemonCredentialUse;
use crate::routes::route_test_support::RouteClient;

const KEY: &str = "made-up-value-7431";

struct Desk {
    world: World,
    client: RouteClient,
    folder: tempfile::TempDir,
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
        let moved = world.db.call(move |db| {
            let set = "UPDATE projects SET path = ?1 WHERE id = ?2";
            Ok::<_, mainframe_db::DbError>(db.connection().execute(set, [path, project])?)
        });
        moved.await.unwrap();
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
    let answer = answer.to_string();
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
