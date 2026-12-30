//! `PUT /api/projects/{id}/place`: whether the person pinned or hid a project.
//! Kept on the worker, so every device shows the same list.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::put;
use mainframe_types::events::DaemonEvent;
use serde::Deserialize;

use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok_empty};
use crate::routes::body::RequestJson;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Place {
    pinned: Option<bool>,
    hidden: Option<bool>,
}

async fn save(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<Place>,
) -> Result<Response, ApiError> {
    let Place { pinned, hidden } = body.0?;
    let project_id = ctx.require_project(&id).await?.id;
    ctx.core
        .db
        .call(move |db| db.projects.set_place(&id, pinned, hidden))
        .await?;
    let _ = /* expected */ ctx
        .core
        .broadcast
        .send(DaemonEvent::ProjectChanged { project_id });
    Ok(ok_empty())
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/projects/{id}/place", put(save))
}

#[cfg(test)]
mod tests {
    use axum::http::StatusCode;
    use mainframe_types::events::DaemonEvent;
    use serde_json::{Value, json};

    use crate::ctx::AppCtx;
    use crate::routes::route_test_support::{RouteClient, create_project};

    #[tokio::test]
    async fn a_pin_and_a_hidden_project_are_listed_for_every_device() {
        let client = RouteClient::start(AppCtx::test_ctx()).await;
        let id = create_project(&client.ctx, "garden").await.id;
        let mut events = client.ctx.core.broadcast.subscribe();
        let save = format!("PUT /api/projects/{id}/place");
        let listed = async || client.data("GET /api/projects", "").await[0].clone();
        assert_eq!(listed().await["pinnedAt"], Value::Null);

        client.data(&save, json!({ "pinned": true })).await;
        let changed = DaemonEvent::ProjectChanged { project_id: id };
        assert_eq!(events.try_recv().unwrap(), changed);
        let pinned = listed().await["pinnedAt"].clone();
        assert!(pinned.is_string());

        client.data(&save, json!({ "hidden": true })).await;
        client.data(&save, json!({ "pinned": true })).await;
        assert_eq!(listed().await["pinnedAt"], pinned);
        assert_eq!(listed().await["hidden"], true);

        let back = json!({ "pinned": false, "hidden": false });
        client.data(&save, back).await;
        assert_eq!(listed().await["pinnedAt"], Value::Null);
        assert_eq!(listed().await["hidden"], Value::Null);

        let missing = client
            .send("PUT /api/projects/none/place", json!({ "pinned": true }))
            .await;
        assert_eq!(missing.0, StatusCode::NOT_FOUND);
    }
}
