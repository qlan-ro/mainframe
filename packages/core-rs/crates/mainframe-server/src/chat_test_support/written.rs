//! A chat with a small model and a conversation in which a stored credential was typed.
use std::path::Path;
use std::sync::Arc;

use mainframe_types::chat::ChatMessage;
use mainframe_types::chat_patch::ChatPatch;
use serde_json::json;

use super::{StubAdapter, StubWriter};
use crate::credentials::test_support::{SECRET, World};
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, new_chat};

pub(crate) struct WrittenChat {
    pub(crate) client: RouteClient,
    pub(crate) chat: String,
    pub(crate) project: String,
    pub(crate) writer: Arc<StubWriter>,
    _world: World,
}

pub(crate) async fn written_chat(dir: &Path) -> WrittenChat {
    let world = World::new().await;
    world.credential("Deploys").await;
    let rows: Vec<ChatMessage> = serde_json::from_value(json!([
        {"id":"a","chatId":"c","type":"user","timestamp":"now",
         "content":[{"type":"text","text":format!("Show the tax first. The key is {SECRET}.")}]},
        {"id":"b","chatId":"c","type":"assistant","timestamp":"now",
         "content":[{"type":"text","text":"The total now shows tax."}]}
    ]))
    .unwrap();
    let adapter = StubAdapter::paged("claude", vec![rows]);
    let writer = adapter.writer.clone();
    let builder = AppCtx::test_builder(world.db.clone(), world.dir.path().join("data"));
    let ctx = builder.credentials(world.service.clone()).build().unwrap();
    ctx.core.adapter_registry.register(adapter);
    let ctx = Arc::new(ctx);
    let path = dir.to_string_lossy().into_owned();
    let seeded = ctx.core.db.call(move |db| {
        let project = db.projects.create(&path, None)?.id;
        let chat = db.chats.create(&new_chat(&project))?.id;
        let session = ChatPatch {
            vendor_session_id: Some("session-1".into()),
            ..ChatPatch::default()
        };
        db.chats.update(&chat, &session)?;
        Ok((project, chat))
    });
    let (project, chat) = seeded.await.unwrap();
    WrittenChat {
        client: RouteClient::start(ctx).await,
        chat,
        project,
        writer,
        _world: world,
    }
}
