//! Switching away from a provider whose session still has work scheduled.

use std::sync::Arc;
use std::time::Duration;

use mainframe_adapter_api::resolve_executable::{ResolvedExecutable, not_on_path};
use mainframe_adapter_api::{BoxFuture, RefreshDeps, RunResult, Runner};
use mainframe_types::events::DaemonEvent;
use serde_json::json;

use super::route_test_support::RouteClient;
use crate::chat_test_support::StubAdapter;

/// Runs no `--version` probe, so the stub's own answer marks it installed.
struct NoProbe;

impl Runner for NoProbe {
    fn run(&self, _: String, _: Vec<String>, _: Duration) -> BoxFuture<'_, RunResult> {
        let (ok, stdout) = (false, String::new());
        Box::pin(async move { RunResult { ok, stdout } })
    }
}

impl RefreshDeps for NoProbe {
    fn resolve_executable(&self, adapter_id: String) -> BoxFuture<'_, ResolvedExecutable> {
        Box::pin(async move { not_on_path(&adapter_id) })
    }
    fn emit_event(&self, _: DaemonEvent) {}
}

#[tokio::test]
async fn a_switch_names_the_scheduled_work_it_ends_and_goes_ahead_once_confirmed() {
    let (client, _, chat) = RouteClient::with_chat().await;
    let claude = StubAdapter::live("claude");
    let registry = &client.ctx.core.adapter_registry;
    registry.register(claude.clone());
    registry.register(StubAdapter::live("codex"));
    registry.configure_refresh(Arc::new(NoProbe));
    registry.seed_static_snapshots();
    registry.allow_refresh();
    registry.refresh_all().await;
    client.ctx.chat.chat_manager.start_chat(&chat.id).await;
    let live = claude.live.as_ref().unwrap();
    let sink = live.sink(&chat.id);
    let call = json!([{"type":"tool_use","id":"t","name":"CronCreate",
        "input":{"cron":"*/5 * * * *","prompt":"Watch the queue"}}]);
    let answer =
        json!([{"type":"tool_result","toolUseId":"t","content":"Job aa11","isError":false}]);
    sink.on_message(serde_json::from_value(call).unwrap(), None);
    sink.on_tool_result(serde_json::from_value(answer).unwrap(), None);
    live.end_turn(&chat.id, "success");

    let switch = format!("POST /api/chats/{}/switch-provider", chat.id);
    let (status, refused) = client.send(&switch, json!({"adapterId":"codex"})).await;
    assert_eq!(
        (status.as_u16(), &refused["code"]),
        (409, &json!("scheduled_work"))
    );
    let text = refused["error"].as_str().unwrap();
    assert!(
        text.ends_with("switching ends it: Watch the queue"),
        "{text}"
    );

    let confirmed = json!({"adapterId":"codex","endScheduled":true});
    assert_eq!(client.data(&switch, confirmed).await["adapterId"], "codex");
}
