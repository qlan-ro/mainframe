use std::path::PathBuf;

use mainframe_db::VendorStore;
use mainframe_types::chat::NewChat;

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
