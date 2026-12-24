#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]
//! A server started from a session that has not sent its first message, so no
//! saved chat speaks for it.

use std::sync::Arc;

use mainframe_server::{ctx::AppCtx, db::Db};
use mainframe_types::{chat::NewChat, launch::LaunchProcessStatus};
use serde_json::json;

async fn create_chat(ctx: &AppCtx, project: &str) -> String {
    let project_id = project.to_owned();
    ctx.core
        .db
        .call(move |db| {
            db.chats.create(&NewChat {
                project_id,
                adapter_id: "claude".into(),
                ..Default::default()
            })
        })
        .await
        .unwrap()
        .id
}

async fn archive(ctx: &AppCtx, chat: &str) {
    let manager = &ctx.chat.chat_manager;
    manager.try_archive_chat(chat, false).await.unwrap();
}

async fn serve(ctx: &Arc<AppCtx>) -> String {
    let http = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", http.local_addr().unwrap());
    let app = mainframe_server::build_app(ctx.clone());
    tokio::spawn(async move {
        axum::serve(
            http,
            app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
        )
        .await
        .unwrap();
    });
    url
}

async fn start_web(url: &str, project: &str, query: &str) {
    let started = reqwest::Client::new()
        .post(format!(
            "{url}/api/projects/{project}/launch/web/start{query}"
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(started.status(), 200);
}

#[tokio::test]
async fn archiving_the_last_chat_spares_a_server_an_unsent_session_started() {
    let data = tempfile::tempdir().unwrap();
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().to_string_lossy().into_owned();
    std::fs::create_dir(folder.path().join(".mainframe")).unwrap();
    std::fs::write(
        folder.path().join(".mainframe/launch.json"),
        json!({"version": "1", "configurations": [{
            "name": "web", "runtimeExecutable": "/bin/sh", "runtimeArgs": ["-c", "exec sleep 100"]
        }]})
        .to_string(),
    )
    .unwrap();
    let db = Db::spawn(|| mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:")))
        .unwrap();
    let ctx = Arc::new(
        AppCtx::test_builder(db, data.path().into())
            .build()
            .unwrap(),
    );
    let root = path.clone();
    let project = ctx
        .core
        .db
        .call(move |db| db.projects.create(&root, None))
        .await
        .unwrap()
        .id;
    let old = create_chat(&ctx, &project).await;
    let url = serve(&ctx).await;
    start_web(&url, &project, "?unsentSession=true").await;
    // Starting what already runs, as the phone can, leaves it the unsent session's.
    start_web(&url, &project, "").await;
    let launches = ctx.infra.launch_registry.get(&project, &path).unwrap();

    archive(&ctx, &old).await;
    assert_eq!(launches.get_status("web"), LaunchProcessStatus::Running);

    let sent = create_chat(&ctx, &project).await;
    archive(&ctx, &sent).await;
    assert_eq!(launches.get_status("web"), LaunchProcessStatus::Stopped);

    // The phone names no chat either, but its server belongs to no unsent session.
    let last = create_chat(&ctx, &project).await;
    start_web(&url, &project, "").await;
    assert_eq!(launches.get_status("web"), LaunchProcessStatus::Running);
    archive(&ctx, &last).await;
    assert_eq!(launches.get_status("web"), LaunchProcessStatus::Stopped);
}
