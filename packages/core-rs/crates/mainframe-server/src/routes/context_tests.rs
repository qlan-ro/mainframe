use mainframe_types::chat_patch::ChatPatch;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, new_chat};

#[tokio::test]
async fn a_chat_whose_folder_was_deleted_keeps_its_context() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let gone = "/tmp/mainframe-deleted-folder";
    let seed = client.ctx.core.db.call(move |db| {
        let project = db.projects.create("/tmp/context-project", None)?.id;
        let worktree = db.chats.create(&new_chat(&project))?.id;
        let patch = ChatPatch {
            worktree_path: Some(Some(gone.into())),
            ..Default::default()
        };
        db.chats.update(&worktree, &patch)?;
        let bound = db.chats.create(&new_chat(&project))?.id;
        db.connection().execute(
            "UPDATE chats SET bound_project_path=?1 WHERE id=?2",
            [gone, &bound],
        )?;
        Ok([worktree, bound])
    });
    for id in seed.await.unwrap() {
        let mention = json!({"kind": "file", "name": "a.rs", "path": format!("{gone}/src/a.rs")});
        client
            .data(
                &format!("POST /api/chats/{id}/mentions"),
                &mention.to_string(),
            )
            .await;
        let context = client
            .data(&format!("GET /api/chats/{id}/context"), "")
            .await;
        assert_eq!(context["mentions"][0]["name"], "a.rs");
    }
    client
        .assert_refused(404, "GET /api/chats/unknown/context | | Session not found")
        .await;
}
