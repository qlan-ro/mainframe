use super::*;
use crate::events::tests::run;
use mainframe_types::adapter::ContextCategoryKind::{Buffer, Free, Used};
use mainframe_types::adapter::{ContextBreakdown, ContextUsage};

fn slices(categories: &[ContextCategory]) -> Vec<(&str, i64, ContextCategoryKind)> {
    let slices = categories.iter();
    slices.map(|c| (c.id.as_str(), c.tokens, c.kind)).collect()
}

/// A response recorded from CLI 2.1.318 after one turn, with the per-file,
/// per-tool and grid detail emptied. The UI's card tests render the same
/// breakdown, so its fixture must stay what the daemon serves.
#[test]
fn a_context_usage_response_carries_its_breakdown_to_the_sink() {
    let response = include_str!("__fixtures__/get-context-usage-response.json");
    let sink = run([serde_json::from_str(response).unwrap()]);
    let usage = sink.all("on_context_usage").remove(0);
    let usage: ContextUsage = serde_json::from_value(usage).unwrap();
    assert_eq!((usage.total_tokens, usage.max_tokens), (44_449, 1_000_000));
    let categories = usage.breakdown.as_deref().unwrap();
    assert_eq!(categories[0].label, "System prompt");
    assert_eq!(
        slices(categories),
        [
            ("system_prompt", 2_733, Used),
            ("system_tools", 13_225, Used),
            ("custom_agents", 3_176, Used),
            ("memory_files", 1_592, Used),
            ("skills", 9_966, Used),
            ("messages", 13_757, Used),
            ("autocompact_buffer", 33_000, Buffer),
            ("free_space", 922_551, Free),
        ]
    );
    let ui_fixture = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(
        "../../../ui/src/features/chat/composer/config-toolbar/__fixtures__/context-breakdown-claude.json",
    );
    let rendered: Value = serde_json::from_slice(&std::fs::read(ui_fixture).unwrap()).unwrap();
    let served = serde_json::to_value(ContextBreakdown::of(&usage)).unwrap();
    assert_eq!(served, rendered);
}

#[test]
fn an_automatic_threshold_is_only_named_while_automatic_compaction_is_on() {
    let response =
        |on| serde_json::json!({"autoCompactThreshold": 167_000, "isAutoCompactEnabled": on});
    assert_eq!(parse_auto_compact_tokens(&response(true)), Some(167_000));
    assert_eq!(parse_auto_compact_tokens(&response(false)), None);
    assert_eq!(
        parse_auto_compact_tokens(&serde_json::json!({"isAutoCompactEnabled": true})),
        None
    );
}

/// CLIs before `id` and `kind` sent only the SDK schema's name, tokens, color
/// and `isDeferred`.
#[test]
fn slices_fall_back_to_the_cli_names_and_unusable_ones_are_left_out() {
    let inner = serde_json::json!({"categories": [
        {"name": "System prompt", "tokens": 3100},
        {"name": "MCP tools", "tokens": 1200},
        {"name": "MCP tools (deferred)", "tokens": 9000, "isDeferred": true},
        {"name": "Compact buffer", "tokens": 3000},
        {"name": "Free space", "tokens": 191_900},
        {"id": "system_tools_deferred", "name": "System tools (deferred)", "tokens": 20_959, "kind": "deferred"},
        {"id": "future", "name": "Something new", "tokens": 50, "kind": "speculative"},
        {"id": "skills", "name": "Skills", "tokens": 0, "kind": "used"},
        {"id": "messages", "name": "Messages", "tokens": 10, "kind": "used"}
    ]});
    assert_eq!(
        slices(&parse_context_breakdown(&inner).unwrap()),
        [
            ("system_prompt", 3_100, Used),
            ("mcp_tools", 1_200, Used),
            ("compact_buffer", 3_000, Buffer),
            ("free_space", 191_900, Free),
            ("messages", 10, Used),
        ]
    );
}
