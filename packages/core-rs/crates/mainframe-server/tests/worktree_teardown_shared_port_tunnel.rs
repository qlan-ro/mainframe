//! Removing one worktree releases only that worktree's holders of a shared
//! port tunnel (#438): a tunnel another worktree's chat still shows stays up,
//! and it stops when the last holding worktree goes. A stub `cloudflared`
//! stands in for the real one.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_launch::{PortTunnelRequest, PortTunnelScope, TunnelConfig, TunnelManager};
use mainframe_server::{ctx::AppCtx, db::Db};
use mainframe_types::{chat::NewChat, chat_patch::ChatPatch};
use std::{sync::Arc, time::Duration};

const PORT: u16 = 5173;

fn stub_tunnels(data: &tempfile::TempDir) -> Arc<TunnelManager> {
    let script = data.path().join("cloudflared");
    mainframe_runtime::test_support::write_shell_script(
        &script,
        "#!/bin/sh\necho 'https://shared-port.trycloudflare.com'\necho 'Registered tunnel connection'\nexec sleep 100\n",
    )
    .unwrap();
    Arc::new(
        TunnelManager::with_config(
            None,
            TunnelConfig {
                cloudflared_bin: script.to_string_lossy().into_owned(),
                stop_grace: Duration::from_millis(100),
                ..Default::default()
            },
        )
        .with_dns_lookup(Arc::new(|_| Box::pin(async { true }))),
    )
}

async fn chat_in(ctx: &AppCtx, project: &str, worktree: &tempfile::TempDir) -> String {
    std::fs::write(worktree.path().join(".git"), "gitdir: unused").unwrap();
    let project = project.to_owned();
    let path = worktree.path().to_string_lossy().into_owned();
    ctx.core
        .db
        .call(move |db| {
            let chat = db.chats.create(&NewChat {
                project_id: project,
                adapter_id: "claude".into(),
                ..Default::default()
            })?;
            db.chats.update(
                &chat.id,
                &ChatPatch {
                    worktree_path: Some(Some(path)),
                    ..Default::default()
                },
            )?;
            Ok(chat.id)
        })
        .await
        .unwrap()
}

async fn hold(ctx: &AppCtx, project: &str, chat: &str, consumer: Option<&str>) {
    ctx.infra
        .port_tunnels
        .start_with(
            PORT,
            PortTunnelScope {
                project_id: project.to_owned(),
                chat_id: chat.to_owned(),
            },
            PortTunnelRequest {
                consumer: consumer.map(str::to_owned),
                ..PortTunnelRequest::default()
            },
        )
        .await
        .unwrap();
}

fn tunnel_is_up(ctx: &AppCtx) -> bool {
    ctx.infra
        .tunnel_manager
        .get_url(&format!("port:{PORT}"))
        .is_some()
}

#[tokio::test]
async fn removing_one_worktree_keeps_a_port_tunnel_another_worktree_holds() {
    let data = tempfile::tempdir().unwrap();
    let (tree_a, tree_b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let db = Db::spawn(|| mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:")))
        .unwrap();
    let ctx = Arc::new(
        AppCtx::test_builder(db, data.path().into())
            .tunnel_manager(stub_tunnels(&data))
            .build()
            .unwrap(),
    );
    let project = ctx
        .core
        .db
        .call(|db| db.projects.create("/project", None))
        .await
        .unwrap()
        .id;
    let chat_a = chat_in(&ctx, &project, &tree_a).await;
    let chat_b = chat_in(&ctx, &project, &tree_b).await;

    // Worktree B's tab opens the port; worktree A's chat chip then joins it,
    // making A the last chat to ask.
    hold(&ctx, &project, &chat_b, Some("client:tab-b")).await;
    hold(&ctx, &project, &chat_a, None).await;

    let path_a = tree_a.path().to_string_lossy().into_owned();
    ctx.chat
        .chat_manager
        .stop_worktree_services(&project, &path_a)
        .await
        .unwrap();
    assert!(tunnel_is_up(&ctx), "worktree B still shows the port");

    let path_b = tree_b.path().to_string_lossy().into_owned();
    ctx.chat
        .chat_manager
        .stop_worktree_services(&project, &path_b)
        .await
        .unwrap();
    assert!(!tunnel_is_up(&ctx), "no worktree holds the port any more");
    assert!(ctx.infra.port_tunnels.list().is_empty());
}
