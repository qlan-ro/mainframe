use super::{Cloud, configured, relay};
use crate::{ctx::AppCtx, respond::ApiError, routes::body::RequestJson};
use axum::{Extension, body::Body, extract::State, http::header, response::Response};
use mainframe_branch_channel::{Grant, Kind, Side, transcript::Snapshot};
use std::{convert::Infallible, sync::Arc};

/// Streams one line per update. An empty line says the stream is alive: nothing changed, or part
/// of a large update arrived.
pub(super) async fn view(
    State(ctx): State<Arc<AppCtx>>,
    Extension(cloud): Extension<Option<Cloud>>,
    input: RequestJson<Grant>,
) -> Result<Response, ApiError> {
    let grant = input.0?;
    if grant.binding.kind != Kind::Share {
        return Err(ApiError::BadRequest("Choose a shared session.".into()));
    }
    let cloud = configured(cloud)?;
    let device = relay::device(&ctx).await?;
    let channel = match device.connect(&cloud.endpoint, &grant, Side::Viewer).await {
        Ok(channel) => channel,
        Err(error) => return relay::refusal(error),
    };
    let initial = (channel, Snapshot::default());
    let stream = futures_util::stream::unfold(initial, |(mut channel, mut last)| async move {
        let mut line = channel
            .next_frame(&mut last)
            .await
            .ok()?
            .unwrap_or_default();
        line.push(b'\n');
        Some((Ok::<_, Infallible>(line), (channel, last)))
    });
    let mut response = Response::new(Body::from_stream(stream));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        axum::http::HeaderValue::from_static("application/x-ndjson"),
    );
    Ok(response)
}
