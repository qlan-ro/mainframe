use super::*;
use crate::chat_test_support::{StubAdapter, StubHistory};
use crate::routes::branch_sources::frame;
use axum::{Json, Router, http::StatusCode, routing::post};
use mainframe_types::{
    chat::{ChatMessage, ChatStatus},
    chat_patch::ChatPatch,
};
use serde_json::{Value, json};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

mod reloaded;

type Change = fn(&mainframe_db::DatabaseManager, &str, &str);

#[derive(Default)]
struct Stub {
    actions: Mutex<Vec<String>>,
    outages: AtomicUsize,
    gone: AtomicBool,
}

impl Stub {
    fn actions(&self) -> Vec<String> {
        self.actions.lock().unwrap().clone()
    }

    fn reply(&self, body: &Value) -> (StatusCode, Json<Value>) {
        let action = body["action"].as_str().unwrap_or_default().to_owned();
        self.actions.lock().unwrap().push(action.clone());
        if action == "end" {
            let outage = self
                .outages
                .try_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1));
            if outage.is_ok() {
                return (StatusCode::SERVICE_UNAVAILABLE, Json(json!({})));
            }
            if self.gone.load(Ordering::SeqCst) {
                return (
                    StatusCode::NOT_FOUND,
                    Json(json!({"code":"share_not_found"})),
                );
            }
        }
        let data = if action == "pending" {
            json!([])
        } else {
            Value::Null
        };
        (StatusCode::OK, Json(json!({ "data": data })))
    }
}

async fn cloud(stub: Arc<Stub>) -> Cloud {
    let app = Router::new().route(
        "/v1/branch-source",
        post(move |Json(body): Json<Value>| async move { stub.reply(&body) }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    Cloud::new(&address).unwrap()
}

fn said(id: &str, kind: &str, text: &str) -> ChatMessage {
    serde_json::from_value(json!({"id":id,"chatId":"c","type":kind,
        "content":[{"type":"text","text":text}],"timestamp":"now"}))
    .unwrap()
}

struct Worker {
    ctx: Arc<AppCtx>,
    history: Arc<StubHistory>,
    chat: String,
    project: String,
}

impl Worker {
    async fn start(messages: Vec<ChatMessage>) -> Self {
        let directory = tempfile::tempdir().unwrap().keep();
        let db = crate::Db::spawn(|| {
            mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"))
        })
        .unwrap();
        let ctx = Arc::new(
            AppCtx::test_builder(db, directory.join("data"))
                .build()
                .unwrap(),
        );
        let history = Arc::new(StubHistory::new(vec![messages]));
        ctx.core
            .adapter_registry
            .register(StubAdapter::with_history("claude", Arc::clone(&history)));
        let path = directory.to_string_lossy().into_owned();
        let (chat, project) = ctx
            .core
            .db
            .call(move |db| {
                let project = db.projects.create(&path, None)?;
                let chat = db.chats.create(&mainframe_types::chat::NewChat {
                    project_id: project.id.clone(),
                    adapter_id: "claude".into(),
                    ..Default::default()
                })?;
                let session = Some("native".into());
                db.chats.update(
                    &chat.id,
                    &ChatPatch {
                        vendor_session_id: session,
                        ..Default::default()
                    },
                )?;
                Ok((chat.id, project.id))
            })
            .await
            .unwrap();
        Self {
            ctx,
            history,
            chat,
            project,
        }
    }

    async fn anchor(&self) -> String {
        let manager = &self.ctx.chat.chat_manager;
        let chat = manager.try_get_chat(&self.chat).unwrap().unwrap();
        let messages = manager.try_get_messages(&self.chat, false).await.unwrap();
        let reviewed = frame::assemble(&chat, &messages, false, None).unwrap();
        reviewed.anchor(1).unwrap()
    }

    async fn share(&self, endpoint: &str, prefix: Option<&str>) -> Source {
        let prefix = match prefix {
            Some(prefix) => prefix.to_owned(),
            None => self.anchor().await,
        };
        let source = Source {
            source_id: "branch_review".into(),
            chat_id: self.chat.clone(),
            title: "Launch".into(),
            endpoint: endpoint.into(),
            ticket: "issued".into(),
            prefix,
            count: 1,
        };
        let saved = source.clone();
        self.ctx
            .core
            .db
            .call(move |db| branch_sources::register(db.connection(), &saved))
            .await
            .unwrap();
        source
    }

    async fn rows(&self) -> (usize, usize) {
        self.ctx
            .core
            .db
            .call(|db| {
                let conn = db.connection();
                Ok((
                    branch_sources::list(conn)?.len(),
                    branch_sources::ending(conn)?.len(),
                ))
            })
            .await
            .unwrap()
    }

    async fn patch(
        &self,
        change: impl FnOnce(&mainframe_db::DatabaseManager, &str, &str) + Send + 'static,
    ) {
        let (chat, project) = (self.chat.clone(), self.project.clone());
        self.ctx
            .core
            .db
            .call(move |db| {
                change(db, &chat, &project);
                Ok(())
            })
            .await
            .unwrap();
    }
}

fn reviewed() -> Vec<ChatMessage> {
    vec![said("q", "user", "Hello"), said("a", "assistant", "Hi")]
}

async fn until(what: &str, check: impl Fn() -> bool) {
    use mainframe_runtime::test_support::poll_until;
    let interval = Duration::from_millis(50);
    poll_until(Duration::from_secs(10), interval, async || check())
        .await
        .unwrap_or_else(|_| panic!("timed out waiting for {what}"));
}

fn sharing(w: &Worker, cloud: Cloud, source: Source) -> tokio::task::JoinHandle<()> {
    let ctx = Arc::downgrade(&w.ctx);
    tokio::spawn(serve(ctx, cloud, Arc::new(source), false))
}

#[tokio::test]
async fn an_archived_share_ends_after_a_cloud_outage() {
    let stub = Arc::new(Stub {
        outages: AtomicUsize::new(1),
        ..Default::default()
    });
    let cloud = cloud(Arc::clone(&stub)).await;
    let w = Worker::start(reviewed()).await;
    let source = w.share(&cloud.endpoint, None).await;
    let task = sharing(&w, cloud, source);
    until("a poll", || !stub.actions().is_empty()).await;
    w.patch(|db, chat, _| {
        let archived = ChatPatch {
            status: Some(ChatStatus::Archived),
            ..Default::default()
        };
        db.chats.update(chat, &archived).unwrap();
    })
    .await;
    until("the first end", || {
        stub.actions().contains(&"end".to_owned())
    })
    .await;
    assert_eq!(w.rows().await, (0, 1), "the decision survives the outage");
    tokio::time::timeout(Duration::from_secs(10), task)
        .await
        .unwrap()
        .unwrap();
    let actions = stub.actions();
    let first = actions.iter().position(|a| a == "end").unwrap();
    assert_eq!(actions[first..], ["end", "end"]);
    assert_eq!(w.rows().await, (0, 0));
}

#[tokio::test]
async fn a_share_ends_before_any_poll_once_its_session_cannot_be_shared() {
    let crowded = (0..=5000)
        .map(|i| said(&i.to_string(), "user", "Again"))
        .collect();
    let cases: [(&str, Vec<ChatMessage>, Option<&str>, Change); 4] = [
        (
            "rewritten history",
            reviewed(),
            Some("rewritten"),
            |_, _, _| {},
        ),
        ("over the fork row limit", crowded, None, |_, _, _| {}),
        ("deleted session", reviewed(), None, |db, chat, _| {
            db.chats.mark_deleted(chat).unwrap();
        }),
        ("removed project", reviewed(), None, |db, _, project| {
            db.projects.remove(project).unwrap();
        }),
    ];
    for (case, messages, prefix, change) in cases {
        let stub = Arc::new(Stub::default());
        stub.gone.store(case == "removed project", Ordering::SeqCst);
        let cloud = cloud(Arc::clone(&stub)).await;
        let w = Worker::start(messages).await;
        let source = w.share(&cloud.endpoint, prefix).await;
        w.patch(change).await;
        let task = sharing(&w, cloud, source);
        tokio::time::timeout(Duration::from_secs(10), task)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(stub.actions(), ["end"], "{case}");
        assert_eq!(w.rows().await, (0, 0), "{case}");
    }
}

#[tokio::test]
async fn an_unreadable_history_neither_ends_nor_offers_the_share() {
    let stub = Arc::new(Stub::default());
    let cloud = cloud(Arc::clone(&stub)).await;
    let w = Worker::start(reviewed()).await;
    let source = w.share(&cloud.endpoint, Some("rewritten")).await;
    w.history.fail.store(true, Ordering::SeqCst);
    let task = sharing(&w, cloud, source);
    until("a second failed read", || {
        w.history.loads.load(Ordering::SeqCst) >= 2
    })
    .await;
    assert!(stub.actions().is_empty());
    assert_eq!(w.rows().await, (1, 0));
    w.history.fail.store(false, Ordering::SeqCst);
    tokio::time::timeout(Duration::from_secs(10), task)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(stub.actions(), ["end"]);
}

mod stop;
mod stranger;
