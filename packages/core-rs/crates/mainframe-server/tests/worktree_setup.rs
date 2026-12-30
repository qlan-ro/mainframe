//! A new worktree through the calls of the form: what it offers, what is
//! copied, and the first message that waits for the commands.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::path::Path;
use std::sync::Arc;

use serde_json::{Value, json};

use crate::support;
use support::facade::{FacadeServer, connect, request, spawn_facade_server};
use support::helpers::{init_repo, run_git};
use support::tool_timing_adapter::ToolTimingAdapter;

struct Shop {
    facade: FacadeServer,
    repo: tempfile::TempDir,
    project: String,
}

impl Shop {
    async fn new() -> Self {
        let facade = spawn_facade_server(Arc::new(ToolTimingAdapter::default())).await;
        let repo = init_repo();
        std::fs::write(repo.path().join(".gitignore"), ".env*\n").unwrap();
        std::fs::write(repo.path().join("pnpm-lock.yaml"), "").unwrap();
        run_git(repo.path(), &["add", "."]);
        let who = ["-c", "user.name=t", "-c", "user.email=t@t"];
        run_git(
            repo.path(),
            &[&who[..], &["commit", "-qm", "files"]].concat(),
        );
        std::fs::write(repo.path().join(".env.local"), "TOKEN=1").unwrap();
        std::fs::write(repo.path().join(".env.test"), "TOKEN=2").unwrap();
        let path = repo.path().to_string_lossy().into_owned();
        let project = facade.server.create_project(&path).await;
        Self {
            facade,
            repo,
            project,
        }
    }

    async fn call(&self, verb: reqwest::Method, path: &str, body: Value) -> Value {
        let url = self.facade.server.http_url(path);
        let sent = reqwest::Client::new().request(verb, url).json(&body);
        let answer = sent.send().await.unwrap();
        let text = answer.text().await.unwrap();
        let mut value: Value = serde_json::from_str(&text).expect(&text);
        assert_eq!(value["success"], true, "{path}: {text}");
        value["data"].take()
    }

    async fn form(&self) -> Value {
        let path = format!("/api/projects/{}/worktree-setup", self.project);
        self.call(reqwest::Method::GET, &path, json!(null)).await
    }

    async fn chat_in_worktree(&self, branch: &str, choice: Value) -> String {
        let chat = self
            .facade
            .add_chat(&self.project, &self.facade.profile, false)
            .await;
        let mut body = json!({ "baseBranch": "main", "branchName": branch });
        body.as_object_mut()
            .unwrap()
            .extend(choice.as_object().unwrap().clone());
        let path = format!("/api/chats/{chat}/enable-worktree");
        self.call(reqwest::Method::POST, &path, body).await;
        chat
    }

    fn tree(&self, branch: &str) -> std::path::PathBuf {
        self.repo.path().join(".worktrees").join(branch)
    }
}

fn has(folder: &Path, file: &str) -> bool {
    folder.join(file).exists()
}

#[tokio::test]
async fn the_form_offers_files_and_an_install_and_only_what_was_named_is_copied() {
    let shop = Shop::new().await;
    let form = shop.form().await;
    let expected = json!({
        "files": [
            { "path": ".env.local", "copied": true },
            { "path": ".env.test", "copied": true },
        ],
        "commands": ["pnpm install"],
        "lockFile": "pnpm-lock.yaml",
    });
    assert_eq!(form, expected);

    let choice = json!({ "copyFiles": [".env.local"], "commands": [] });
    shop.chat_in_worktree("one", choice).await;
    let tree = shop.tree("one");
    assert!(has(&tree, ".env.local") && !has(&tree, ".env.test"));

    let path = format!("/api/projects/{}/worktree-setup", shop.project);
    let kept = json!({ "copyFiles": [".env.test"], "commands": "echo kept > kept\n\n" });
    shop.call(reqwest::Method::PUT, &path, kept).await;
    let form = shop.form().await;
    assert_eq!(form["files"][0]["copied"], false);
    assert_eq!(form["commands"], json!(["echo kept > kept"]));
    assert_eq!(form["lockFile"], Value::Null);

    // A task or an automation opens no form: it gets what was kept.
    let chat = shop.chat_in_worktree("two", json!({})).await;
    shop.facade
        .server
        .ctx
        .chat
        .chat_manager
        .worktree_setups()
        .ready(&chat)
        .await;
    let tree = shop.tree("two");
    assert!(has(&tree, ".env.test") && has(&tree, "kept"));
    assert!(!has(&tree, ".env.local"));
}

#[tokio::test]
async fn the_first_message_waits_for_the_commands_until_someone_starts_anyway() {
    let shop = Shop::new().await;
    let choice = json!({ "copyFiles": [".env.gone"], "commands": ["echo no token; exit 7"] });
    let chat = shop.chat_in_worktree("three", choice).await;
    let path = format!("/api/chats/{chat}/worktree-setup");
    let (mut ws, _) = connect(&shop.facade, json!({})).await;
    let cwd = shop.tree("three");
    let resume = json!({ "sessionId": chat, "cwd": cwd, "mcpServers": [] });
    request(&mut ws, 9, "session/resume", resume).await;
    let failed = async {
        loop {
            let state = shop.call(reqwest::Method::GET, &path, json!(null)).await;
            if state["status"] == "failed" {
                return state;
            }
        }
    };
    let failed = tokio::time::timeout(std::time::Duration::from_secs(20), failed)
        .await
        .unwrap();
    assert_eq!(failed["exitCode"], 7);
    assert_eq!(failed["output"], "$ echo no token; exit 7\nno token");

    let prompt = json!({ "sessionId": chat, "prompt": [{ "type": "text", "text": "Go" }] });
    let mut sent = std::pin::pin!(request(&mut ws, 1, "session/prompt", prompt));
    let early = tokio::time::timeout(std::time::Duration::from_millis(500), &mut sent).await;
    assert!(early.is_err(), "it went out: {early:?}");
    let start = format!("{path}/start");
    shop.call(reqwest::Method::POST, &start, json!(null)).await;
    let sent = tokio::time::timeout(std::time::Duration::from_secs(20), sent).await;
    let sent = sent.expect("the message still waits");
    assert!(sent["error"].is_null(), "{sent}");
    let chats = &shop.facade.server.ctx.chat.chat_manager;
    let shown = chats.get_messages(&chat).await;
    let shown = serde_json::to_string(&*shown).unwrap();
    let failure = "Couldn’t copy .env.gone. It is no longer in your folder.";
    assert!(shown.contains(failure), "{shown}");
}
