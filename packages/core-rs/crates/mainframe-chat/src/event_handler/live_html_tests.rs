//! What a session's sink does with the HTML its agent writes: announce each new document,
//! and drop it when the call that wrote it returns, or its turn
//! ends or starts over.

use mainframe_adapter_api::adapter::HtmlStreamEvent;

use super::tests::Harness;
use super::*;
use crate::test_support::test_chat;

fn harness() -> Harness {
    let chat = ActiveChat::new(test_chat("chat"), None);
    Harness::new(Arc::new(Mutex::new(chat)))
}

fn write(sink: &Arc<dyn SessionSink>) {
    sink.on_html_stream(HtmlStreamEvent::Started {
        tool_call_id: "call".into(),
        path: Some("/w/page.html".into()),
    });
    sink.on_html_stream(HtmlStreamEvent::Appended("<p>".into()));
}

fn returned(call: &str, is_error: bool) -> Vec<MessageContent> {
    let block = serde_json::json!({ "type": "tool_result", "toolUseId": call, "content": "", "isError": is_error });
    vec![serde_json::from_value(block).unwrap()]
}

fn announced(harness: &Harness) -> usize {
    let of_chat = |event: &DaemonEvent| matches!(event, DaemonEvent::HtmlPreviewsChanged { chat_id } if chat_id.as_deref() == Some("chat"));
    harness
        .deps
        .events()
        .iter()
        .filter(|event| of_chat(event))
        .count()
}

#[test]
fn a_written_document_is_announced_once_and_dropped_when_its_call_returns_or_its_turn_ends() {
    type End = fn(&Arc<dyn SessionSink>);
    let ends: [(&str, End); 5] = [
        ("result", |sink| {
            sink.on_result(SessionResult {
                total_cost_usd: None,
                usage: None,
                context_tokens: None,
                subtype: None,
                result: None,
                is_error: None,
            });
        }),
        ("saved", |sink| {
            sink.on_tool_result(returned("call", false), None)
        }),
        ("refused", |sink| {
            sink.on_tool_result(returned("call", true), None)
        }),
        ("exit", |sink| sink.on_exit(None)),
        ("retry", |sink| sink.on_api_retry(1, None)),
    ];
    for (name, end) in ends {
        let harness = harness();
        let sink = harness.sink("chat");
        write(&sink);
        assert!(harness.shared.live_html.current("chat").is_some(), "{name}");
        assert_eq!(announced(&harness), 1, "{name}");
        sink.on_tool_result(returned("another", false), None);
        assert_eq!(announced(&harness), 1, "{name}");
        end(&sink);
        assert!(harness.shared.live_html.current("chat").is_none(), "{name}");
        assert_eq!(announced(&harness), 2, "{name}");
    }
}

#[test]
fn a_superseded_session_leaves_the_document_of_the_one_that_replaced_it() {
    let harness = harness();
    let old = harness.handler.build_sink("chat", Some("old".into()));
    let new = harness.handler.build_sink("chat", Some("new".into()));
    write(&new);
    old.on_exit(None);
    assert!(harness.shared.live_html.current("chat").is_some());
}
