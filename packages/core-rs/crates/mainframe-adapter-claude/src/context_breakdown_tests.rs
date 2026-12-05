use super::*;
use mainframe_types::adapter::ContextCategoryKind::{Buffer, Free, Used};

/// A `get_context_usage` response recorded from CLI 2.1.318 after one turn,
/// with the per-file, per-tool and grid detail emptied.
const RECORDED: &str = include_str!("__fixtures__/get-context-usage-response.json");

fn recorded_inner() -> Value {
    let envelope: Value = serde_json::from_str(RECORDED).unwrap();
    envelope["response"]["response"].clone()
}

fn summary(categories: &[ContextCategory]) -> Vec<(&str, i64, ContextCategoryKind)> {
    categories
        .iter()
        .map(|c| (c.id.as_str(), c.tokens, c.kind))
        .collect()
}

#[test]
fn the_recorded_response_parses_into_the_window_slices_in_order() {
    let categories = parse_context_breakdown(&recorded_inner()).unwrap();
    assert_eq!(
        summary(&categories),
        vec![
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
    assert_eq!(categories[0].label, "System prompt");
}

#[test]
fn the_recorded_used_slices_add_up_to_the_reported_total() {
    let inner = recorded_inner();
    let categories = parse_context_breakdown(&inner).unwrap();
    let used: i64 = categories
        .iter()
        .filter(|c| c.kind == Used)
        .map(|c| c.tokens)
        .sum();
    assert_eq!(used, inner["totalTokens"].as_i64().unwrap());
}

/// The shape before CLIs stamped `id` and `kind` (the SDK control schema's
/// `ContextCategorySchema`: name, tokens, color, isDeferred).
#[test]
fn a_response_without_ids_or_kinds_falls_back_to_the_cli_names() {
    let inner = serde_json::json!({ "categories": [
        { "name": "System prompt", "tokens": 3100, "color": "promptBorder" },
        { "name": "MCP tools", "tokens": 1200, "color": "cyan_FOR_SUBAGENTS_ONLY" },
        { "name": "MCP tools (deferred)", "tokens": 9000, "color": "inactive", "isDeferred": true },
        { "name": "Messages", "tokens": 800, "color": "purple_FOR_SUBAGENTS_ONLY" },
        { "name": "Compact buffer", "tokens": 3000, "color": "inactive" },
        { "name": "Free space", "tokens": 191900, "color": "promptBorder" }
    ]});
    assert_eq!(
        summary(&parse_context_breakdown(&inner).unwrap()),
        vec![
            ("system_prompt", 3_100, Used),
            ("mcp_tools", 1_200, Used),
            ("messages", 800, Used),
            ("compact_buffer", 3_000, Buffer),
            ("free_space", 191_900, Free),
        ]
    );
}

#[test]
fn deferred_unknown_and_empty_slices_are_left_out() {
    let inner = serde_json::json!({ "categories": [
        { "id": "system_tools_deferred", "name": "System tools (deferred)", "tokens": 20959, "kind": "deferred" },
        { "id": "future", "name": "Something new", "tokens": 50, "kind": "speculative" },
        { "id": "skills", "name": "Skills", "tokens": 0, "kind": "used" },
        { "id": "messages", "name": "Messages", "tokens": 10, "kind": "used" }
    ]});
    assert_eq!(
        summary(&parse_context_breakdown(&inner).unwrap()),
        vec![("messages", 10, Used)]
    );
}

#[test]
fn no_breakdown_when_the_response_has_no_usable_categories() {
    assert_eq!(parse_context_breakdown(&serde_json::json!({})), None);
    assert_eq!(
        parse_context_breakdown(&serde_json::json!({ "categories": [] })),
        None
    );
}

/// The UI's card tests render this breakdown; it must stay what the daemon
/// serves for the recorded response.
#[test]
fn the_recorded_response_is_what_the_ui_fixture_holds() {
    use mainframe_types::adapter::{ContextBreakdown, ContextUsage};
    let inner = recorded_inner();
    let usage = ContextUsage {
        percentage: inner["percentage"].as_f64().unwrap(),
        total_tokens: inner["totalTokens"].as_i64().unwrap(),
        max_tokens: inner["maxTokens"].as_i64().unwrap(),
        breakdown: parse_context_breakdown(&inner),
    };
    let ui_fixture = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(
        "../../../ui/src/features/chat/composer/config-toolbar/__fixtures__/context-breakdown-claude.json",
    );
    let expected: Value =
        serde_json::from_str(&std::fs::read_to_string(ui_fixture).unwrap()).unwrap();
    assert_eq!(
        serde_json::to_value(ContextBreakdown::of(&usage)).unwrap(),
        expected
    );
}
