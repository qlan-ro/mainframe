use mainframe_types::chat::NO_PROJECT_ID;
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

#[tokio::test]
async fn a_chat_without_a_project_names_its_files_by_full_path() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let seed = client.ctx.core.db.call(move |db| {
        let mut chats = Vec::new();
        for (scratch, bound) in [(Some("/data/scratch/c1"), None), (None, Some("/repo"))] {
            let id = db.chats.create(&new_chat(NO_PROJECT_ID))?.id;
            db.connection().execute(
                "UPDATE chats SET scratch_path=?1, bound_project_path=?2 WHERE id=?3",
                (scratch, bound, &id),
            )?;
            db.chats.add_plan_file(&id, "plans/next.md")?;
            chats.push((id, scratch.or(bound).unwrap()));
        }
        Ok(chats)
    });
    for (id, folder) in seed.await.unwrap() {
        for path in ["src/a.rs", "/Reports/b.md"] {
            let mention = json!({"kind": "file", "name": "x", "path": path});
            client
                .data(&format!("POST /api/chats/{id}/mentions"), mention)
                .await;
        }
        let context = client
            .data(&format!("GET /api/chats/{id}/context"), "")
            .await;
        assert_eq!(context["mentions"][0]["path"], format!("{folder}/src/a.rs"));
        assert_eq!(context["mentions"][1]["path"], "/Reports/b.md");
        assert_eq!(
            context["modifiedFiles"],
            json!([format!("{folder}/plans/next.md")])
        );
    }
}
