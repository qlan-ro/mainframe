use std::sync::Arc;

use axum::extract::{DefaultBodyLimit, FromRequest, Path, Request, State};
use axum::routing::get;
use axum::{Extension, Json, Router};

use super::project;
use crate::shares::signals::{Created, Description, Pending, Signals, Status};
use crate::{ApiError, ApiResult, Caller, CloudStore};

pub(super) fn routes() -> Router<CloudStore> {
    Router::new()
        .route("/shares/{share_id}/signals", get(pending).post(offer))
        .route(
            "/shares/{share_id}/signals/{connection_id}",
            get(check).put(answer).delete(close),
        )
        .layer(DefaultBodyLimit::max(32 * 1024))
        .layer(Extension(Arc::new(Signals::default())))
}

impl<S: Send + Sync> FromRequest<S> for Description {
    type Rejection = ApiError;

    async fn from_request(req: Request, state: &S) -> Result<Self, ApiError> {
        Json::<Self>::from_request(req, state)
            .await
            .map(|Json(input)| input)
            .map_err(|error| {
                ApiError::new(
                    error.status(),
                    "invalid_body",
                    "Send only the WebRTC session description.",
                )
            })
    }
}

async fn offer(
    State(store): State<CloudStore>,
    caller: Caller,
    Extension(signals): Extension<Arc<Signals>>,
    Path((id, share)): Path<(String, String)>,
    input: Description,
) -> ApiResult<Created> {
    project(store, caller, id, move |tx, access| {
        signals.with_share(tx, access, &share, |session| session.offer(input))
    })
    .await
}

async fn pending(
    State(store): State<CloudStore>,
    caller: Caller,
    Extension(signals): Extension<Arc<Signals>>,
    Path((id, share)): Path<(String, String)>,
) -> ApiResult<Vec<Pending>> {
    project(store, caller, id, move |tx, access| {
        signals.with_share(tx, access, &share, |session| session.pending())
    })
    .await
}

async fn answer(
    State(store): State<CloudStore>,
    caller: Caller,
    Extension(signals): Extension<Arc<Signals>>,
    Path((id, share, link)): Path<(String, String, String)>,
    input: Description,
) -> ApiResult<()> {
    project(store, caller, id, move |tx, access| {
        signals.with_share(tx, access, &share, |session| session.answer(&link, input))
    })
    .await
}

async fn check(
    State(store): State<CloudStore>,
    caller: Caller,
    Extension(signals): Extension<Arc<Signals>>,
    Path((id, share, link)): Path<(String, String, String)>,
) -> ApiResult<Status> {
    project(store, caller, id, move |tx, access| {
        signals.with_share(tx, access, &share, |session| session.check(&link))
    })
    .await
}

async fn close(
    State(store): State<CloudStore>,
    caller: Caller,
    Extension(signals): Extension<Arc<Signals>>,
    Path((id, share, link)): Path<(String, String, String)>,
) -> ApiResult<()> {
    project(store, caller, id, move |tx, access| {
        signals.with_share(tx, access, &share, |session| session.close(&link))
    })
    .await
}
