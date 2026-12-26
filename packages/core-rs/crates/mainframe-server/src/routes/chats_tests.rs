//! Chat listing and full tool results, over the mounted app.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use mainframe_runtime::test_support::poll_until;
use mainframe_types::chat::{ChatMessage, ChatStatus, NewChat};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::events::DaemonEvent;
use mainframe_types::transcript::TranscriptLocation;
use serde_json::{Value, json};

use crate::chat_test_support::StubAdapter;
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{
    RouteClient, create_chat, create_project, new_chat, send_and_disconnect,
};

/// The ids, by label, of projects `p` and `q` and of their chats.
async fn seed(ctx: &AppCtx) -> HashMap<&'static str, String> {
    let seed = ctx.core.db.call(|db| {
        let p = db.projects.create("/tmp/p", None)?.id;
        let q = db.projects.create("/tmp/q", None)?.id;
        let mut ids = HashMap::new();
        for (label, project, worktree, tag) in [
            ("c1", &p, true, Some("feature")),
            ("c2", &p, false, Some("feature")),
            ("c3", &p, true, Some("bug")),
            ("c4", &q, true, None),
            ("archived", &p, true, None),
            ("automated", &p, false, None),
            ("temporary", &p, false, None),
        ] {
            let chat = db.chats.create(&NewChat {
                automation_run_id: (label == "automated").then(|| "run-1".into()),
                temporary: label == "temporary",
                ..new_chat(project)
            })?;
            let patch = ChatPatch {
                worktree_path: worktree.then(|| Some(format!("/wt/{label}"))),
                status: (label == "archived").then_some(ChatStatus::Archived),
                ..Default::default()
            };
            db.chats.update(&chat.id, &patch)?;
            let tags: Vec<String> = tag.into_iter().map(str::to_string).collect();
            db.chat_tags.set_for_chat(&chat.id, &tags, &db.tags)?;
            ids.insert(label, chat.id);
        }
        ids.extend([("p", p), ("q", q)]);
        Ok(ids)
    });
    seed.await.unwrap()
}

#[tokio::test]
async fn lists_filter_by_project_tag_and_worktree_and_hide_automated_and_temporary_chats() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let ids = seed(&client.ctx).await;
    let in_q = format!("/api/chats?project={}", ids["q"]);
    let of_p = format!("/api/projects/{}/chats", ids["p"]);
    let of_p_with_temporary = format!("{of_p}?includeTemporary=true");
    for (path, expected) in [
        ("/api/chats", "archived c1 c2 c3 c4"),
        (&in_q, "c4"),
        ("/api/chats?tags=feature", "c1 c2"),
        ("/api/chats?synthetic=has-worktree", "archived c1 c3 c4"),
        // An unknown synthetic filter is ignored.
        ("/api/chats?synthetic=has-pr", "archived c1 c2 c3 c4"),
        (
            "/api/chats?includeTemporary=true",
            "archived c1 c2 c3 c4 temporary",
        ),
        (&of_p, "archived automated c1 c2 c3"),
        (
            &of_p_with_temporary,
            "archived automated c1 c2 c3 temporary",
        ),
    ] {
        let listed = client.data(&format!("GET {path}"), "").await;
        let listed = listed.as_array().unwrap();
        let label = |chat: &Value| ids.iter().find(|(_, id)| chat["id"] == **id).unwrap().0;
        let mut labels: Vec<&str> = listed.iter().map(|chat| *label(chat)).collect();
        labels.sort();
        assert_eq!(labels.join(" "), expected, "{path}");
        for chat in listed.iter().filter(|chat| chat["id"] == ids["c1"]) {
            assert_eq!(chat["tags"], json!(["feature"]), "{path}");
        }
    }
}

/// A daemon whose only chat has a provider session on `adapter`.
async fn tool_client(adapter: Arc<StubAdapter>) -> (RouteClient, String) {
    let ctx = AppCtx::test_ctx();
    let adapter_id = mainframe_adapter_api::Adapter::id(&*adapter).to_string();
    ctx.core.adapter_registry.register(adapter);
    let seed = ctx.core.db.call(|db| {
        let project = db.projects.create("/tmp/tool-result-project", None)?;
        let chat = db.chats.create(&NewChat {
            adapter_id,
            ..new_chat(&project.id)
        })?;
        let session = ChatPatch {
            vendor_session_id: Some("session-1".into()),
            ..Default::default()
        };
        db.chats.update(&chat.id, &session)?;
        Ok(chat.id)
    });
    let id = seed.await.unwrap();
    (RouteClient::start(ctx).await, id)
}

async fn stored_transcript(client: &RouteClient, id: &str) -> Option<String> {
    let chat = client.ctx.require_chat(id).await;
    chat.ok().unwrap().session_file_path
}

#[tokio::test]
async fn a_tool_result_is_read_from_the_transcript_the_adapter_locates_and_remembers() {
    let dir = tempfile::tempdir().unwrap();
    let transcript = dir.path().join("transcript.jsonl");
    for (adapter, reader, row) in [
        (
            "codex",
            Arc::new(mainframe_adapter_codex::CodexAdapter::default())
                as Arc<dyn mainframe_adapter_api::Adapter>,
            r#"{"type":"response_item","payload":{"type":"custom_tool_call_output","call_id":"tool_1","output":"the result"}}"#,
        ),
        (
            "claude",
            Arc::new(mainframe_adapter_claude::adapter::ClaudeAdapter::default()),
            r#"{"message":{"content":[{"type":"tool_result","tool_use_id":"tool_1","content":"the result"}]}}"#,
        ),
    ] {
        std::fs::write(&transcript, row).unwrap();
        let path = transcript.to_str().unwrap().to_string();
        let mut stub = StubAdapter::new(adapter, false);
        let fields = Arc::get_mut(&mut stub).unwrap();
        fields.tool_reader = Some(reader);
        fields.transcript_location = Some(TranscriptLocation::Present(path.clone()));
        let (client, id) = tool_client(stub).await;

        let route = format!("GET /api/chats/{id}/tool-result/tool_1");
        let result = client.data(&route, "").await;
        assert_eq!(result["content"], "the result", "{adapter}");
        let stored = stored_transcript(&client, &id).await;
        assert_eq!(stored, Some(path), "{adapter}");
    }
}

#[tokio::test]
async fn a_tool_result_without_a_transcript_is_missing_and_stores_no_path() {
    let (client, id) = tool_client(StubAdapter::new("codex", false)).await;
    let route = format!("GET /api/chats/{id}/tool-result/tool_1 | | No session file for chat");
    client.assert_refused(404, &route).await;
    assert_eq!(stored_transcript(&client, &id).await, None);
}

#[tokio::test]
async fn a_subagent_tool_result_comes_from_the_named_agents_transcript() {
    let rows: Vec<ChatMessage> = serde_json::from_value(json!([
        {"id":"child-row","chatId":"chat","type":"tool_result","timestamp":"now","content":[
            {"type":"tool_result","toolUseId":"tool_1","content":"child result","isError":false,
            "images":[{"mediaType":"image/png","data":"AAAA"}]}
        ]}
    ]))
    .unwrap();
    let mut adapter = StubAdapter::new("claude", false);
    Arc::get_mut(&mut adapter).unwrap().subagent_rows = Some(Arc::new(rows));
    let (client, id) = tool_client(adapter).await;

    let results = format!("GET /api/chats/{id}/tool-result");
    let worker = format!("{results}/tool_1?agent=worker");
    assert_eq!(client.data(&worker, "").await["content"], "child result");
    let unknown = format!("{results}/other?agent=worker | | Tool result not available");
    client.assert_refused(404, &unknown).await;
    let traversal = format!("{results}/tool_1?agent=../worker | | Invalid parameters");
    client.assert_refused(400, &traversal).await;
    let chats = &client.ctx.chat.chat_manager;
    let image = chats.get_subagent_tool_image(&id, "worker".into(), "tool_1", 0);
    assert_eq!(image.await.unwrap().data, "AAAA");
}
include!("chats_tests_archive.rs");
include!("chats_tests_tool_sessions.rs");

#[tokio::test]
async fn recent_sessions_expand_without_losing_ties_pins_or_open_tabs() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let ids = seed(&client.ctx).await;
    let pinned = ids["c1"].clone();
    client
        .ctx
        .core
        .db
        .call(move |db| {
            db.connection().execute(
                "UPDATE chats SET updated_at='2025-01-01', pinned=(id=?)",
                [pinned],
            )?;
            Ok(())
        })
        .await
        .unwrap();
    let load = async |limit: u32| {
        let path = format!(
            "GET /api/chats?recent={limit}&keep={}&includeTemporary=true",
            ids["c2"]
        );
        let items = client.data(&path, "").await;
        items
            .as_array()
            .unwrap()
            .iter()
            .map(|chat| chat["id"].as_str().unwrap().to_string())
            .collect::<Vec<_>>()
    };
    assert_eq!(
        load(1).await,
        [
            ids["c1"].clone(),
            ids["temporary"].clone(),
            ids["c2"].clone()
        ]
    );
    assert_eq!(
        load(10).await,
        ["c1", "temporary", "c4", "c3", "c2"].map(|key| ids[key].clone())
    );
}

#[tokio::test]
async fn named_sessions_come_with_their_parents_and_without_side_chats_or_deleted_ones() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let ids = seed(&client.ctx).await;
    let [child, parent, side, deleted] =
        ["c4", "c1", "temporary", "c3"].map(|key| ids[key].clone());
    let seeded = client.ctx.core.db.call({
        let (child, parent, side, deleted) =
            (child.clone(), parent.clone(), side.clone(), deleted.clone());
        move |db| {
            let set = "UPDATE chats SET parent_chat_id=?1 WHERE id IN (?2, ?3)";
            db.connection().execute(set, [&parent, &child, &side])?;
            db.chats.mark_deleted(&deleted)?;
            Ok(())
        }
    });
    seeded.await.unwrap();
    let archived = &ids["archived"];
    let path =
        format!("GET /api/chats?ids={child},{side},{deleted},{archived}&includeTemporary=true");
    let answer = client.data(&path, "").await;
    let mut named: Vec<&str> = answer
        .as_array()
        .unwrap()
        .iter()
        .map(|chat| chat["id"].as_str().unwrap())
        .collect();
    named.sort_unstable();
    let mut expected = [child.as_str(), parent.as_str(), archived.as_str()];
    expected.sort_unstable();
    assert_eq!(named, expected);
}

#[tokio::test]
async fn a_pin_reaches_every_connected_device() {
    let (client, _, chat) = RouteClient::with_chat().await;
    let mut events = client.ctx.core.broadcast.subscribe();
    let route = format!("PATCH /api/chats/{}/pinned", chat.id);
    for pinned in [true, false] {
        let body = json!({ "pinned": pinned });
        assert_eq!(client.data(&route, body).await["pinned"], pinned);
        let told = std::iter::from_fn(|| events.try_recv().ok()).any(|event| {
            matches!(event, DaemonEvent::ChatUpdated { chat: told, .. }
                if told.id == chat.id && told.pinned == Some(pinned))
        });
        assert!(told, "pinned: {pinned}");
    }
}

#[tokio::test]
async fn conversation_search_returns_the_last_visible_match_and_elapsed_time() {
    let rows: Vec<ChatMessage> = serde_json::from_value(json!([
        {"id":"a","chatId":"chat","type":"user","timestamp":"now",
         "content":[{"type":"text","text":"first attempt"}]},
        {"id":"b","chatId":"chat","type":"assistant","timestamp":"now",
         "content":[{"type":"text","text":"Last Attempt"}]}
    ]))
    .unwrap();
    let (client, id) = tool_client(StubAdapter::paged("claude", vec![rows])).await;
    let route = "POST /api/chats/search/text";
    let query = json!({"ids":[id, "missing"], "query":"ATTEMPT"});
    let answer = client.data(route, query).await;
    assert_eq!(answer["hits"], json!([{"id":id,"snippet":"Last Attempt"}]));
    assert!(answer["elapsedMs"].is_u64());
    assert_eq!(answer["skipped"], 0);
}

#[path = "conversation_search_bench.rs"]
mod timing;
