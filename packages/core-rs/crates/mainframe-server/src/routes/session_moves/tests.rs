use crate::{
    chat_test_support::StubAdapter,
    ctx::AppCtx,
    routes::route_test_support::{RouteClient, create_chat, new_chat},
};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tempfile::TempDir;

const MOVE_ID: &str = "move_123456789012345678901";

fn git(dir: &Path, args: &[&str]) {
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
}

fn repos(dir: &TempDir) -> (PathBuf, PathBuf) {
    let root = dir.path().canonicalize().unwrap();
    git(&root, &["init", "-q", "mac"]);
    let mac = root.join("mac");
    std::fs::write(mac.join("file.txt"), "base").unwrap();
    git(&mac, &["add", "."]);
    git(&mac, &["commit", "-qm", "first commit"]);
    git(&root, &["clone", "-q", "mac", "server"]);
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
        let payload = source.data(&format!("POST {origin}/export"), &check).await;
        let staged = json!({"adapterId":"claude","title":"Review","rows":[
            {"role":"user","text":"Review the update","complete":true},
            {"role":"assistant","text":"All clear","complete":true}
        ],"manifest":payload["manifest"],"bundle":payload["bundle"],"moveId":MOVE_ID});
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
    async fn stage(&self) -> Value {
        self.dest
            .data(&format!("POST {}/stage", self.target), &self.staged)
            .await
    }
    fn moved(&self) -> PathBuf {
        self.server.join(format!(".worktrees/move-{MOVE_ID}"))
    }
}

#[tokio::test]
async fn one_location_after_lost_replies_and_worker_restart() {
    let pair = Pair::start().await;
    let receipt = pair.stage().await;
    assert_eq!(pair.stage().await, receipt);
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

#[tokio::test]
async fn a_second_desktop_cannot_prepare_or_commit_a_live_session() {
    let pair = Pair::start().await;
    let chat_id = pair.id.clone();
    pair.source
        .ctx
        .core
        .db
        .call(move |db| {
            use mainframe_db::branch_sources::{Source, register};
            register(
                db.connection(),
                &Source {
                    chat_id,
                    source_id: "branch_for_review".into(),
                    title: "Launch".into(),
                    endpoint: "https://cloud.example".into(),
                    ticket: "test credential".into(),
                    prefix: "reviewed".into(),
                    count: 2,
                },
            )
        })
        .await
        .unwrap();
    let review = format!("POST {}/review", pair.origin);
    let response = pair
        .source
        .send(&review, pair.check["advert"].clone())
        .await;
    assert_eq!(response.0, 409);
    assert!(
        response.1["error"]
            .as_str()
            .unwrap()
            .contains("Stop sharing")
    );
    let commit = format!("POST {}/commit", pair.origin);
    let body = json!({"check":pair.check,"link":pair.link()});
    assert_eq!(pair.source.send(&commit, body).await.0, 409);
}

#[path = "recovery_tests.rs"]
mod recovery;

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
