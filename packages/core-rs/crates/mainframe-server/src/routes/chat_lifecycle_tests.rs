//! Creating, opening beside, refusing and discarding chats, over the mounted
//! app and the real `ChatManager`.

use mainframe_types::chat::{Chat, NO_PROJECT_ID, NewChat};
use serde_json::{Value, json};

use super::route_test_support::{RouteClient, create_chat, create_project, new_chat};
use crate::chat_test_support::StubAdapter;
use crate::ctx::AppCtx;

async fn rows(ctx: &AppCtx) -> Vec<Chat> {
    ctx.core.db.call(|db| db.chats.list_all()).await.unwrap()
}

#[tokio::test]
async fn a_create_without_one_valid_home_is_refused_and_writes_no_row() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let shape = r#"
        POST /api/chats | {"projectId":"p"} | projectId and adapterId are required
        POST /api/chats | {"adapterId":"claude"} | exactly one of projectId or noProject is required
        POST /api/chats | {"projectId":"p","noProject":true,"adapterId":"claude"} | exactly one of projectId or noProject is required
        POST /api/chats | {"projectId":"p","adapterId":"claude","worktreePath":"/wt"} | worktreePath and branchName must be provided together
        POST /api/chats | {"noProject":true,"adapterId":"claude","worktreePath":"/wt","branchName":"b"} | a non-project chat cannot have a worktree
        POST /api/chats | {"projectId":"p","adapterId":"claude","boundProjectPath":""} | boundProjectPath must not be empty
        POST /api/chats | {"noProject":true,"adapterId":"claude","boundProjectPath":"/a"} | a non-project chat cannot bind a project folder
        POST /api/chats | {"projectId":"p","adapterId":"claude","worktreePath":"/wt","branchName":"b","boundProjectPath":"/a"} | boundProjectPath and worktreePath cannot be combined
        POST /api/chats | {"projectId":"p","adapterId":"claude","requestId":" "} | requestId must have 1 to 128 characters
    "#;
    client.assert_refused(400, shape).await;
    let unknown = r#"
        POST /api/chats | {"projectId":"nope","adapterId":"claude"} | Project not found
        # The hidden scratch project is not a project a client may name.
        POST /api/chats | {"projectId":"mainframe-no-project","adapterId":"claude"} | Project not found
    "#;
    client.assert_refused(404, unknown).await;
    assert!(rows(&client.ctx).await.is_empty());
}

#[tokio::test]
async fn a_chat_is_created_in_its_project_or_in_a_scratch_path_and_may_be_temporary() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let registry = &client.ctx.core.adapter_registry;
    registry.register(StubAdapter::new("claude", false));
    let project = create_project(&client.ctx, "create").await.id;
    for (body, home, temporary) in [
        (json!({ "projectId": project }), project.as_str(), false),
        (json!({ "noProject": true }), NO_PROJECT_ID, false),
        (
            json!({ "noProject": true, "temporary": true }),
            NO_PROJECT_ID,
            true,
        ),
    ] {
        let mut request = body.clone();
        request["adapterId"] = json!("claude");
        let chat = client.data("POST /api/chats", request).await;
        assert_eq!(chat["projectId"], home, "{body}");
        assert_eq!(chat["temporary"], temporary, "{body}");
        let no_project = home == NO_PROJECT_ID;
        assert_eq!(chat["noProject"] == true, no_project, "{body}");

        let rows = rows(&client.ctx).await;
        let row = rows.iter().find(|row| chat["id"] == *row.id).unwrap();
        assert_eq!(row.temporary, temporary, "{body}");
        // The scratch path is daemon-internal, not on the wire.
        assert_eq!(row.scratch_path.is_some(), no_project, "{body}");
    }
    assert_eq!(rows(&client.ctx).await.len(), 3);
}

#[tokio::test]
async fn temporary_chats_can_only_be_discarded_and_kept_chats_cannot() {
    let (client, _, kept) = RouteClient::with_chat().await;
    let temporary = NewChat {
        temporary: true,
        ..new_chat(NO_PROJECT_ID)
    };
    let temporary = create_chat(&client.ctx, temporary).await;
    let side_route = format!("POST /api/chats/{}/side-chat", kept.id);
    let side = client.data(&side_route, "").await;
    for id in [&temporary.id, side["id"].as_str().unwrap()] {
        let refusals = format!(
            r#"PATCH /api/chats/{id}/pinned | {{"pinned":true}} | cannot pin a temporary chat
            PUT /api/chats/{id}/tags | {{"tags":["x"]}} | cannot tag a temporary chat
            POST /api/chats/{id}/archive | | cannot archive a temporary chat
            POST /api/chats/{id}/unarchive | | cannot unarchive a temporary chat"#
        );
        client.assert_refused(409, &refusals).await;
    }
    let pin = format!("PATCH /api/chats/{}/pinned", kept.id);
    assert_eq!(
        client.data(&pin, r#"{"pinned":true}"#).await["pinned"],
        true
    );
    let kept = format!(
        "POST /api/chats/{}/discard | | chat is not temporary",
        kept.id
    );
    client.assert_refused(409, &kept).await;

    let stored = rows(&client.ctx).await;
    let stored = stored.iter().find(|row| row.id == temporary.id).unwrap();
    let scratch = std::path::PathBuf::from(stored.scratch_path.as_ref().unwrap());
    std::fs::create_dir_all(&scratch).unwrap();
    let discard = format!("POST /api/chats/{}/discard", temporary.id);
    client.data(&discard, "").await;
    assert!(!scratch.exists(), "the scratch directory must be removed");
    let gone = format!("GET /api/chats/{} | | Chat not found", temporary.id);
    client.assert_refused(404, &gone).await;
    let remaining = rows(&client.ctx).await;
    assert!(remaining.iter().all(|row| row.id != temporary.id));
}

#[tokio::test]
async fn a_chat_opens_one_side_chat_that_lists_hide_and_project_removal_deletes() {
    let (client, project, parent) = RouteClient::with_chat().await;
    let open = format!("POST /api/chats/{}/side-chat", parent.id);
    let (first, concurrent) = tokio::join!(client.data(&open, ""), client.data(&open, "{}"));
    let side = first["id"].as_str().unwrap();
    assert_eq!(concurrent["id"], side);
    assert_eq!(client.data(&open, "").await["id"], side, "a later open");
    assert_eq!(
        rows(&client.ctx).await.len(),
        2,
        "the parent and one side chat"
    );

    let per_project = format!("/api/projects/{}/chats", project.id);
    for path in ["/api/chats", &per_project] {
        for query in ["", "?includeTemporary=true"] {
            let listed = client.data(&format!("GET {path}{query}"), "").await;
            let ids: Vec<&Value> = listed
                .as_array()
                .unwrap()
                .iter()
                .map(|c| &c["id"])
                .collect();
            assert_eq!(ids, [&json!(parent.id)], "{path}{query}");
        }
    }
    let direct = format!("GET /api/chats/{side}");
    assert_eq!(client.data(&direct, "").await["id"], side);

    let nested = "A side chat can't have its own side chat";
    let nested = format!("POST /api/chats/{side}/side-chat | | {nested}");
    client.assert_refused(409, &nested).await;

    let remove = format!("DELETE /api/projects/{}", project.id);
    assert_eq!(client.send(&remove, "").await.1["success"], true);
    assert!(
        rows(&client.ctx).await.is_empty(),
        "the parent and its side chat go"
    );
}

#[tokio::test]
async fn an_archived_chat_cannot_open_a_side_chat() {
    let (client, _, chat) = RouteClient::with_chat().await;
    let archive = format!("POST /api/chats/{}/archive?deleteWorktree=false", chat.id);
    client.data(&archive, "").await;
    let refused = format!(
        "POST /api/chats/{}/side-chat | | Archived chats can't open a side chat",
        chat.id
    );
    client.assert_refused(409, &refused).await;
}

#[tokio::test]
async fn create_chat_validates_and_persists_bound_project_path() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    client
        .ctx
        .core
        .adapter_registry
        .register(StubAdapter::new("claude", false));
    let (a, b, other) = (
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
    );
    let (first, second, unlinked) = (
        a.path().to_string_lossy().into_owned(),
        b.path().to_string_lossy().into_owned(),
        other.path().to_string_lossy().into_owned(),
    );
    let project = client
        .data(
            "POST /api/projects/named",
            json!({ "name": "Northwind", "folders": [first, second] }),
        )
        .await;
    let project_id = project["id"].as_str().unwrap();

    let created = client
        .data(
            "POST /api/chats",
            json!({ "projectId": project_id, "adapterId": "claude", "boundProjectPath": second }),
        )
        .await;
    assert_eq!(created["boundProjectPath"], json!(second));

    let refused = format!(
        "POST /api/chats | {} | working folder is not linked to this project",
        json!({ "projectId": project_id, "adapterId": "claude", "boundProjectPath": unlinked })
    );
    client.assert_refused(400, &refused).await;
}

#[tokio::test]
async fn a_delayed_archive_only_accepts_the_current_session_revision() {
    let (client, _, chat) = RouteClient::with_chat().await;
    let archive = format!(
        "POST /api/chats/{}/archive?deleteWorktree=false&expectedUpdatedAt=",
        chat.id
    );
    assert_eq!(client.send(&format!("{archive}old"), "").await.0, 409);
    let current = chat.updated_at.replace('+', "%2B");
    client.data(&format!("{archive}{current}"), "").await;
    assert_eq!(
        client
            .data(&format!("GET /api/chats/{}", chat.id), "")
            .await["status"],
        "archived"
    );
}
