//! Paging and export of a sub-agent's transcript over the ACP facade.

use super::*;
use mainframe_types::content::LeafContent;
use mainframe_types::display::{DisplayContent, DisplayMessageType};

fn params_for_binary() -> SubagentHistoryPageParams {
    SubagentHistoryPageParams {
        session_id: "parent".into(),
        agent_id: "tool-agent".into(),
        before: None,
        containers: Some(2),
        until_item_id: None,
        workflow_run_id: None,
    }
}

#[tokio::test]
async fn pages_and_search_and_export_use_child_content() {
    let messages: Vec<_> = (0..4)
        .map(|index| DisplayMessage {
            id: format!("child-{index}"),
            chat_id: "parent".into(),
            r#type: DisplayMessageType::Assistant,
            content: vec![DisplayContent::Leaf(LeafContent::Text {
                text: format!("Child message {index}"),
                parent_tool_use_id: None,
            })],
            timestamp: "2026-11-26T00:00:00Z".into(),
            metadata: None,
        })
        .collect();
    let mut params = SubagentHistoryPageParams {
        session_id: "parent".into(),
        agent_id: "tool-agent".into(),
        before: None,
        containers: Some(2),
        until_item_id: None,
        workflow_run_id: None,
    };
    let options = Default::default();
    let (initial, _) = render(&messages, Operation::Page(params.clone()), options);
    assert_eq!(initial["hasMore"], true);
    assert_eq!(initial["updates"].as_array().unwrap().len(), 2);
    params.before = Some(initial["floorItemId"].as_str().unwrap().into());
    let (earlier, _) = render(&messages, Operation::Page(params), options);
    assert_eq!(earlier["hasMore"], false);
    assert_eq!(earlier["updates"].as_array().unwrap().len(), 2);
    let (search, _) = render(&messages, Operation::Search("message 1".into()), options);
    assert_eq!(search["matches"][0]["containerId"], "child-1");
    let binary = mainframe_acp::history_page::PageOptions {
        binary: true,
        ..Default::default()
    };
    let (value, frames) = render(&messages, Operation::Page(params_for_binary()), binary);
    assert_eq!(value["batchFrames"], 1);
    assert!(value.get("updates").is_none() && value.get("batches").is_none());
    assert_eq!(frames.len(), 1);
    assert_eq!(frames[0].count, 2);
    let mut ancestors = vec![];
    let markdown = export(&messages, &mut ancestors, &|_| async {
        Err::<Vec<DisplayMessage>, _>(())
    })
    .await;
    assert_eq!(markdown.lines().filter(|line| !line.is_empty()).count(), 4);
}
#[tokio::test]
async fn export_includes_nested_saved_transcripts_and_notes_missing_children() {
    use mainframe_types::display::DisplayNode;
    let child = |id: &str, content, metadata| DisplayMessage {
        id: id.into(),
        chat_id: "parent".into(),
        r#type: DisplayMessageType::Assistant,
        content,
        timestamp: "2026-11-26T00:00:00Z".into(),
        metadata,
    };
    let text = |text: &str| {
        DisplayContent::Leaf(LeafContent::Text {
            text: text.into(),
            parent_tool_use_id: None,
        })
    };
    let agent = |id: &str| {
        DisplayContent::Node(DisplayNode::TaskGroup {
            timing: None,
            agent_id: id.into(),
            task_args: Default::default(),
            calls: vec![],
            result: None,
        })
    };
    let root = child("root", vec![text("Before"), agent("nested"), agent("missing"), text("After")],
        Some([("subagentFacts".into(), serde_json::json!({"nested": {"status":"completed", "nativeAgentId":"inner-native"}, "missing": {"status":"unknown", "nativeAgentId":null}}))].into()));
    let lookup = |id| {
        let nested = child("inner", vec![text("Nested answer")], None);
        async move {
            if id == "inner-native" {
                Ok(vec![nested])
            } else {
                Err(())
            }
        }
    };
    let markdown = export(&[root], &mut vec!["outer".into()], &lookup).await;
    assert_eq!(
        markdown,
        "Before\n\nNested answer\n\nSub-agent transcript unavailable\n\nAfter"
    );
}
