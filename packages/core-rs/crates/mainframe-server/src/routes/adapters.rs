//! `GET /api/adapters`.
//!
//! `ctx.core.adapter_registry.list()` runs the registry's installed/version probing
//! (single-flight + 2s cap live in the registry itself) and returns the
//! `AdapterInfo` snapshots verbatim.

use std::sync::Arc;

use axum::Router;
use axum::extract::State;
use axum::response::Response;
use axum::routing::get;

use crate::ctx::AppCtx;
use crate::respond::ok;

async fn list(State(ctx): State<Arc<AppCtx>>) -> Response {
    let adapters_list = ctx.core.adapter_registry.list().await;
    ok(adapters_list)
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/adapters", get(list))
        .route(
            "/api/adapters/{adapter_id}/effective-model",
            get(super::adapter_model::resolve),
        )
        .route(
            "/api/adapters/{adapter_id}/configured-effort",
            get(super::adapter_model::configured_effort),
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::route_test_support::RouteClient;

    /// `noPersistence` is on the wire for every adapter, not gated behind an id.
    #[tokio::test]
    async fn every_adapter_reports_no_persistence_capability() {
        let ctx = AppCtx::test_ctx();
        let adapter = Arc::new(mainframe_adapter_mock::MockCliAdapter::default());
        ctx.core.adapter_registry.register(adapter);
        ctx.core.adapter_registry.seed_static_snapshots();
        let client = RouteClient::start(ctx).await;

        let adapters = client.data("GET /api/adapters", "").await;
        assert_eq!(adapters.as_array().unwrap().len(), 1);
        assert_eq!(adapters[0]["capabilities"]["noPersistence"], false);
    }
}
