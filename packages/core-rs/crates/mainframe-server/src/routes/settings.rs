//! General and provider settings.
//!
//! GET providers assembles the
//! stored provider rows (skipPermissions→yolo, strip skipPermissions), unions
//! `ctx.core.adapter_registry.get_all()` ids, and attaches a `resolvedExecutable` per
//! adapter via `resolve_adapter_executable`. The PUTs validate enum-valued fields
//! by deserialising the enum, then write their rows inside one database job so a
//! notification read-merge-write cannot interleave with another PUT. The
//! config-conflicts route reads the Claude settings file (needs no adapter layer).

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::get;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::respond::ok;

mod claude_chats;
mod general;
mod providers;

// ── Claude config-conflict detection ─────────────────────────────────────────────

async fn config_conflicts(
    State(ctx): State<Arc<AppCtx>>,
    Path(adapter_id): Path<String>,
) -> Response {
    let conflicts = match ctx.core.adapter_registry.get(&adapter_id) {
        Some(adapter) => adapter.config_conflicts().await,
        None => Vec::new(),
    };
    ok(json!({ "conflicts": conflicts }))
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/settings/general",
            get(general::get_general).put(general::put_general),
        )
        .route(
            "/api/settings/claude-chats",
            get(claude_chats::read).put(claude_chats::write),
        )
        .route("/api/settings/providers", get(providers::get_providers))
        .route(
            "/api/settings/providers/{adapterId}",
            axum::routing::put(providers::put_provider),
        )
        .route(
            "/api/adapters/{adapterId}/config-conflicts",
            get(config_conflicts),
        )
}

#[cfg(test)]
mod tests {
    use axum::http::StatusCode;
    use serde_json::Value;

    use super::*;

    #[tokio::test]
    async fn conflicts_use_registered_capabilities_and_keep_unknown_adapters_empty() {
        use axum::body::to_bytes;
        let ctx = AppCtx::test_ctx();
        let mut adapter = crate::chat_test_support::StubAdapter::new("third-provider", false);
        Arc::get_mut(&mut adapter).unwrap().conflicts = vec!["allowedTools".into()];
        ctx.core.adapter_registry.register(adapter);
        for (id, expected) in [
            ("third-provider", json!(["allowedTools"])),
            ("missing", json!([])),
        ] {
            let response = config_conflicts(State(ctx.clone()), Path(id.into())).await;
            assert_eq!(response.status(), StatusCode::OK);
            let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
            let body: Value = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(body["data"]["conflicts"], expected);
        }
    }
}
