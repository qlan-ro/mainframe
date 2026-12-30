//! `/api/projects/{id}/cloud-link`: which Mainframe Cloud project this one is a
//! copy of. Only a desktop knows, and a paired phone reads it here to follow
//! the same shared instructions. The id grants no access to anything.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::get;
use serde::{Deserialize, Serialize};

use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

const MAX_ID: usize = 128;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Link {
    cloud_project_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct NewLink {
    cloud_project_id: String,
}

async fn read(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let id = ctx.require_project(&id).await?.id;
    let link = ctx.core.db.call(move |db| db.projects.cloud_project(&id));
    Ok(ok(Link {
        cloud_project_id: link.await?,
    }))
}

async fn save(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<NewLink>,
) -> Result<Response, ApiError> {
    let cloud_id = body.0?.cloud_project_id;
    let allowed = |b: u8| b.is_ascii_alphanumeric() || b == b'-' || b == b'_';
    if cloud_id.is_empty() || cloud_id.len() > MAX_ID || !cloud_id.bytes().all(allowed) {
        return Err(ApiError::BadRequest("Invalid cloudProjectId".into()));
    }
    let id = ctx.require_project(&id).await?.id;
    let link = Link {
        cloud_project_id: Some(cloud_id.clone()),
    };
    ctx.core
        .db
        .call(move |db| db.projects.set_cloud_project(&id, &cloud_id))
        .await?;
    Ok(ok(link))
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/projects/{id}/cloud-link", get(read).put(save))
}

#[cfg(test)]
mod tests {
    use axum::http::StatusCode;
    use serde_json::json;

    use crate::ctx::AppCtx;
    use crate::routes::route_test_support::{RouteClient, create_project};

    #[tokio::test]
    async fn a_project_keeps_the_shared_project_a_desktop_named() {
        let client = RouteClient::start(AppCtx::test_ctx()).await;
        let id = create_project(&client.ctx, "linked").await.id;
        let route = format!("/api/projects/{id}/cloud-link");
        let read = format!("GET {route}");
        let unlinked = json!({ "cloudProjectId": null });
        assert_eq!(client.data(&read, "").await, unlinked);

        let save = format!("PUT {route}");
        for refused in ["", "../x"] {
            let body = json!({ "cloudProjectId": refused });
            assert_eq!(client.send(&save, body).await.0, StatusCode::BAD_REQUEST);
        }
        let linked = json!({ "cloudProjectId": "team-1" });
        assert_eq!(client.data(&save, linked.clone()).await, linked);
        assert_eq!(client.data(&read, "").await, linked);
        let missing = client.send("GET /api/projects/none/cloud-link", "").await;
        assert_eq!(missing.0, StatusCode::NOT_FOUND);
    }
}
