use crate::{
    chat_test_support::StubAdapter,
    ctx::AppCtx,
    routes::route_test_support::{RouteClient, answer, create_chat, new_chat},
};
use reqwest::StatusCode;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tempfile::TempDir;

const MOVE_ID: &str = "move_123456789012345678901";

pub(super) fn git(dir: &Path, args: &[&str]) -> String {
    let out = std::process::Command::new("git")
        .current_dir(dir)
        .args([
            "-c",
            "user.name=James",
            "-c",
            "user.email=james@example.com",
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "commit.gpgsign=false",
        ])
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "{:?}", out.stderr);
    String::from_utf8(out.stdout).unwrap()
}

pub(super) fn repos(dir: &TempDir) -> (PathBuf, PathBuf) {
    let root = dir.path().canonicalize().unwrap();
    git(&root, &["init", "-q", "mac"]);
    let mac = root.join("mac");
    std::fs::write(mac.join("file.txt"), "base").unwrap();
    git(&mac, &["add", "."]);
    git(&mac, &["commit", "-qm", "first commit"]);
    git(&root, &["clone", "-q", "--bare", "mac", "origin.git"]);
    git(&root, &["clone", "-q", "origin.git", "server"]);
    std::fs::write(mac.join("file.txt"), "second").unwrap();
    git(&mac, &["commit", "-qam", "unpushed change"]);
    std::fs::write(mac.join("file.txt"), "third").unwrap();
    git(&mac, &["add", "."]);
    std::fs::write(mac.join("file.txt"), "fourth").unwrap();
    (mac, root.join("server"))
}

pub(super) async fn worker(dir: &Path) -> (RouteClient, String) {
    let db = dir.with_extension("db");
    let store = crate::Db::spawn(move || mainframe_db::DatabaseManager::open(&db)).unwrap();
    let ctx = std::sync::Arc::new(
        AppCtx::test_builder(store, dir.with_extension("data"))
            .build()
            .unwrap(),
    );
    ctx.core
        .adapter_registry
        .register(StubAdapter::live("claude"));
    let client = RouteClient::start(ctx).await;
    let path = dir.to_str().unwrap().to_owned();
    let project = client
        .ctx
        .core
        .db
        .call(move |db| {
            if let Some(p) = db.projects.get_by_path(&path)? {
                return Ok(p);
            }
            db.projects.create(&path, None)
        })
        .await
        .unwrap();
    (client, project.id)
}

struct Pair {
    _dir: TempDir,
    source: RouteClient,
    dest: RouteClient,
    mac: PathBuf,
    server: PathBuf,
    id: String,
    project: String,
    origin: String,
    target: String,
    check: Value,
    staged: Value,
}

impl Pair {
    async fn start() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let (mac, server) = repos(&dir);
        let (source, local) = worker(&mac).await;
        let (dest, project) = worker(&server).await;
        let id = create_chat(&source.ctx, new_chat(&local)).await.id;
        let origin = format!("/api/chats/{id}/move");
        let target = format!("/api/projects/{project}/continuations");
        let advert = dest.data(&format!("GET {target}"), "").await;
        let review = source.data(&format!("POST {origin}/review"), &advert).await;
        assert_eq!(review["git"]["commits"]["total"], 1);
        assert_eq!(review["git"]["staged"]["items"][0]["path"], "file.txt");
        assert_eq!(review["git"]["unstaged"]["items"][0]["path"], "file.txt");
        let check = json!({"advert":advert,"fingerprint":review["git"]["manifest"]["fingerprint"],"updatedAt":review["updatedAt"]});
        let staged = json!({"adapterId":"claude","title":"Review","rows":[
            {"role":"user","text":"Review the update","complete":true},
            {"role":"assistant","text":"All clear","complete":true}
        ],"manifest":review["git"]["manifest"],"moveId":MOVE_ID});
        Self {
            _dir: dir,
            source,
            dest,
            mac,
            server,
            id,
            project,
            origin,
            target,
            check,
            staged,
        }
    }

    fn link(&self) -> Value {
        json!({"workerId":"server","projectId":self.project,"moveId":MOVE_ID,"fingerprint":self.check["fingerprint"]})
    }
    async fn send_files(&self) {
        let (status, refusal) = upload(self, download(self).await).await;
        assert_eq!(status, StatusCode::OK, "{refusal}");
    }
    async fn stage(&self) -> Value {
        self.send_files().await;
        self.dest
            .data(&format!("POST {}/stage", self.target), &self.staged)
            .await
    }
    fn moved(&self) -> PathBuf {
        self.server.join(format!(".worktrees/move-{MOVE_ID}"))
    }
}

async fn download(pair: &Pair) -> Vec<u8> {
    let route = format!("POST {}/export-stream", pair.origin);
    let request = pair.source.request(&route).json(&pair.check);
    let response = request
        .header("accept-encoding", "gzip, br")
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert!(response.headers().get("content-encoding").is_none());
    let length = response.content_length().unwrap();
    let bytes = response.bytes().await.unwrap().to_vec();
    assert_eq!(bytes.len() as u64, length);
    bytes
}

async fn upload(pair: &Pair, bytes: Vec<u8>) -> (StatusCode, Value) {
    let route = format!("PUT {}/{MOVE_ID}/bundle", pair.target);
    let request = pair.dest.request(&route).body(bytes);
    answer(request.header("content-type", super::transfer::MOVE_CONTENT_TYPE)).await
}

#[tokio::test]
async fn one_location_after_lost_replies_and_worker_restart() {
    let pair = Pair::start().await;
    // A personal ignore file that names the folder would hide the regression.
    git(&pair.server, &["config", "core.excludesFile", "/dev/null"]);
    let receipt = pair.stage().await;
    assert_eq!(pair.stage().await, receipt);
    assert_eq!(git(&pair.server, &["status", "--porcelain"]), "");
    assert_no_chat(&pair.dest).await;
    let commit = format!("POST {}/commit", pair.origin);
    let body = json!({"check":pair.check,"link":pair.link()});
    assert_eq!(pair.source.data(&commit, &body).await, pair.link());
    assert_eq!(pair.source.data(&commit, body).await, pair.link());
    assert!(
        pair.source
            .ctx
            .chat
            .chat_manager
            .send_message(&pair.id, "wrong worker", None, None)
            .await
            .is_err()
    );
    let (source, _) = worker(&pair.mac).await;
    assert_eq!(
        source.data(&format!("GET {}", pair.origin), "").await,
        pair.link()
    );
    let activate = format!("POST {}/activate", pair.target);
    let chat = pair.dest.data(&activate, &receipt).await;
    let (dest, _) = worker(&pair.server).await;
    assert_eq!(dest.data(&activate, &receipt).await["id"], chat["id"]);
    assert_eq!(chat["worktreePath"], pair.moved().to_str().unwrap());
    let id = chat["id"].as_str().unwrap();
    let history = dest
        .data(&format!("GET /api/chats/{id}/messages"), "")
        .await;
    assert!(history.to_string().contains("All clear"));
    assert_eq!(
        dest.send(&format!("POST {}/discard", pair.target), receipt)
            .await
            .0,
        409
    );
    assert_eq!(
        std::fs::read_to_string(pair.moved().join("file.txt")).unwrap(),
        "fourth"
    );
    assert_eq!(
        std::fs::read_to_string(pair.server.join("file.txt")).unwrap(),
        "base"
    );
}

#[tokio::test]
async fn changed_checkout_stops_commit_and_only_pristine_staging_can_be_discarded() {
    let pair = Pair::start().await;
    let receipt = pair.stage().await;
    let mut altered = pair.staged.clone();
    altered["rows"][0]["text"] = json!("different");
    assert_eq!(
        pair.dest
            .send(&format!("POST {}/stage", pair.target), altered)
            .await
            .0,
        409
    );
    std::fs::write(pair.mac.join("file.txt"), "changed").unwrap();
    let commit = format!("POST {}/commit", pair.origin);
    let body = json!({"check":pair.check,"link":pair.link()});
    assert_eq!(pair.source.send(&commit, body).await.0, 409);
    assert!(
        pair.source
            .data(&format!("GET {}", pair.origin), "")
            .await
            .is_null()
    );
    let discard = format!("POST {}/discard", pair.target);
    let path = pair.moved().join("later.txt");
    std::fs::write(&path, "keep").unwrap();
    assert_eq!(pair.dest.send(&discard, &receipt).await.0, 409);
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "keep");
    std::fs::remove_file(path).unwrap();
    assert_eq!(pair.dest.data(&discard, &receipt).await, true);
    assert!(!pair.moved().exists());
    assert_eq!(pair.dest.data(&discard, &receipt).await, false);
}

async fn assert_no_chat(dest: &RouteClient) {
    let count = dest
        .ctx
        .core
        .db
        .call(|db| {
            Ok(db
                .connection()
                .query_row("SELECT COUNT(*) FROM chats", [], |row| row.get::<_, i64>(0))?)
        })
        .await
        .unwrap();
    assert_eq!(count, 0);
}

#[path = "bot_exchanges_tests.rs"]
pub(super) mod bot_exchanges;
#[path = "clone_tests.rs"]
mod clone;
#[path = "computer_tests.rs"]
mod computer;
#[path = "recovery_tests.rs"]
mod recovery;
#[path = "source_tests.rs"]
mod source;
#[path = "state_tests.rs"]
mod state;
#[path = "transfer_tests.rs"]
mod transfer;

#[tokio::test]
async fn each_worker_names_itself_the_same_way_across_restarts() {
    const ROUTE: &str = "GET /api/projects/continuation-worker-id";
    let dir = tempfile::tempdir().unwrap();
    let (mac, server) = repos(&dir);
    let id = |v: Value| v["id"].as_str().unwrap().to_owned();
    let first = id(worker(&mac).await.0.data(ROUTE, "").await);
    let (again, _) = worker(&mac).await;
    let response = again.request(ROUTE).send().await.unwrap();
    assert_eq!(response.headers()["cache-control"], "no-store");
    let other = id(worker(&server).await.0.data(ROUTE, "").await);
    assert_eq!(id(again.data(ROUTE, "").await), first);
    assert_ne!(first, other);
}

mod move_losses;
