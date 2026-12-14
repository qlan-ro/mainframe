use std::path::{Path, PathBuf};
use std::sync::Arc;

use mainframe_adapter_api::AdapterError;
use mainframe_chat::chat_manager::{ForkChatError, ForkPoint, UnarchiveNativeSessionError};
use mainframe_db::VendorStore;
use mainframe_types::chat::NewChat;
use mainframe_types::chat_patch::ChatPatch;

use crate::chat_test_support::StubAdapter;
use crate::ctx::AppCtx;
use crate::routes::route_test_support::create_project;

struct Case {
    name: &'static str,
    credentials: &'static str,
    initial: VendorStore,
    stored: VendorStore,
    session_home: Option<Option<PathBuf>>,
}

async fn start_codex_chat(ctx: &AppCtx, project_id: &str, initial: VendorStore) -> String {
    let new_chat = NewChat {
        project_id: project_id.into(),
        adapter_id: "codex".into(),
        ..Default::default()
    };
    let chat = ctx.chat.chat_manager.create_chat(new_chat).await.unwrap();
    let id = chat.id.clone();
    ctx.core
        .db
        .call(move |db| db.chats.select_vendor_store(&id, initial))
        .await
        .unwrap();
    ctx.chat.chat_manager.start_chat(&chat.id).await;
    chat.id
}

#[tokio::test]
async fn a_codex_chat_first_spawn_picks_its_home() {
    let ctx = AppCtx::test_ctx();
    let data_dir = ctx.core.data_dir.clone();
    let owner = data_dir.join("codex-owner");
    std::fs::create_dir_all(&owner).unwrap();
    let adapter = StubAdapter::new("codex", false);
    ctx.core.adapter_registry.register(adapter.clone());
    let project = create_project(&ctx, "codex-home").await;
    let isolated = Some(Some(data_dir.join("codex-home")));

    let cases = [
        Case {
            name: "new chat, file credentials",
            credentials: "file",
            initial: VendorStore::Pending,
            stored: VendorStore::Mainframe,
            session_home: isolated.clone(),
        },
        Case {
            name: "existing chat",
            credentials: "file",
            initial: VendorStore::Owner,
            stored: VendorStore::Owner,
            session_home: Some(None),
        },
        Case {
            name: "new chat, keyring credentials",
            credentials: "keyring",
            initial: VendorStore::Pending,
            stored: VendorStore::Owner,
            session_home: Some(None),
        },
        Case {
            name: "isolated chat, keyring credentials",
            credentials: "keyring",
            initial: VendorStore::Mainframe,
            stored: VendorStore::Mainframe,
            session_home: None,
        },
    ];
    for case in cases {
        let config = format!("cli_auth_credentials_store = '{}'", case.credentials);
        std::fs::write(owner.join("config.toml"), config).unwrap();
        let id = start_codex_chat(&ctx, &project.id, case.initial).await;
        let lookup = id.clone();
        let stored = ctx.core.db.call(move |db| db.chats.vendor_store(&lookup));
        assert_eq!(stored.await.unwrap(), case.stored, "{}", case.name);
        let session_home = adapter.codex_homes.lock().unwrap().get(&id).cloned();
        assert_eq!(session_home, case.session_home, "{}", case.name);
    }
    ctx.chat.chat_manager.dispose();
    let _ = std::fs::remove_dir_all(data_dir);
}

#[derive(Clone, Copy, Debug)]
enum Launch {
    ColdHistory,
    ForkPin,
    Unarchive,
}

/// An isolated Codex chat with a thread, created straight in the database so nothing has loaded it.
async fn isolated_chat(ctx: &AppCtx, project_id: &str) -> String {
    let new_chat = NewChat {
        project_id: project_id.into(),
        adapter_id: "codex".into(),
        ..Default::default()
    };
    let created = ctx.core.db.call(move |db| {
        let chat = db.chats.create(&new_chat)?;
        let thread = ChatPatch {
            vendor_session_id: Some("thread-1".into()),
            ..Default::default()
        };
        db.chats.update(&chat.id, &thread)?;
        db.chats
            .select_vendor_store(&chat.id, VendorStore::Mainframe)?;
        Ok(chat.id)
    });
    created.await.unwrap()
}

/// Runs the path's temporary launch and reports whether it reached the adapter.
async fn reaches_adapter(ctx: &AppCtx, adapter: &StubAdapter, chat_id: &str, path: Launch) -> bool {
    let chats = &ctx.chat.chat_manager;
    match path {
        Launch::ColdHistory => {
            chats.load_chat(chat_id).await;
            adapter.codex_homes.lock().unwrap().contains_key(chat_id)
        }
        Launch::ForkPin => matches!(
            chats.fork_chat(chat_id, ForkPoint::Current).await,
            Err(ForkChatError::Unsupported(_))
        ),
        Launch::Unarchive => matches!(
            chats.unarchive_native_session(chat_id).await,
            Err(UnarchiveNativeSessionError::Adapter(
                AdapterError::Unsupported(_)
            ))
        ),
    }
}

fn write_owner(owner: &Path, with_agents: bool) {
    std::fs::create_dir_all(owner).unwrap();
    std::fs::write(owner.join("config.toml"), "").unwrap();
    std::fs::write(owner.join("auth.json"), "{}").unwrap();
    if with_agents {
        std::fs::write(owner.join("AGENTS.md"), "").unwrap();
    }
}

fn switch_owner(link: &Path, owner: &Path) {
    let _ = std::fs::remove_file(link);
    std::os::unix::fs::symlink(owner, link).unwrap();
}

#[tokio::test]
async fn temporary_codex_launches_relink_the_home_to_the_current_owner() {
    let ctx = AppCtx::test_ctx();
    let data_dir = ctx.core.data_dir.clone();
    std::fs::create_dir_all(&data_dir).unwrap();
    let (owner_a, owner_b) = (data_dir.join("owner-a"), data_dir.join("owner-b"));
    write_owner(&owner_a, true);
    write_owner(&owner_b, false);
    let owner_b = owner_b.canonicalize().unwrap();
    let link = data_dir.join("codex-owner");
    let home = std::path::absolute(data_dir.join("codex-home")).unwrap();
    let mut adapter = StubAdapter::new("codex", false);
    Arc::get_mut(&mut adapter).unwrap().fork = true;
    ctx.core.adapter_registry.register(adapter.clone());
    ctx.core.adapter_registry.seed_static_snapshots();
    let project = create_project(&ctx, "codex-relink").await;

    for path in [Launch::ColdHistory, Launch::ForkPin, Launch::Unarchive] {
        for local_auth in [false, true] {
            switch_owner(&link, &owner_a);
            mainframe_adapter_codex::home::provision_home(&link, &data_dir).unwrap();
            switch_owner(&link, &owner_b);
            if local_auth {
                std::fs::remove_file(home.join("auth.json")).unwrap();
                std::fs::write(home.join("auth.json"), "{}").unwrap();
            }
            let chat_id = isolated_chat(&ctx, &project.id).await;
            let reached = reaches_adapter(&ctx, &adapter, &chat_id, path).await;
            let case = format!("{path:?}, local auth.json: {local_auth}");
            assert_eq!(reached, !local_auth, "{case}");
            if local_auth {
                std::fs::remove_file(home.join("auth.json")).unwrap();
                continue;
            }
            for name in ["config.toml", "auth.json"] {
                let target = std::fs::read_link(home.join(name)).unwrap();
                assert_eq!(target, owner_b.join(name), "{case}: {name}");
            }
            assert!(
                !home.join("AGENTS.md").exists(),
                "{case}: owner A's AGENTS.md"
            );
        }
    }
    let homes = adapter.codex_homes.lock().unwrap().clone();
    assert!(
        homes
            .values()
            .all(|got| got.as_deref() == Some(home.as_path()))
    );
    ctx.chat.chat_manager.dispose();
    let _ = std::fs::remove_dir_all(data_dir);
}
