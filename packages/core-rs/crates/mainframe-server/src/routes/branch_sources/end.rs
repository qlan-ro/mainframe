use super::cloud::{Cloud, Failure};
use crate::{ctx::AppCtx, respond::ApiError};
use mainframe_db::branch_sources;

/// Ends every share of `chat_id` in Cloud, then forgets it here, which also
/// drops its viewers. On an error the share stays as it was.
pub(crate) async fn end_shares(
    ctx: &AppCtx,
    cloud: Option<&Cloud>,
    chat_id: &str,
) -> Result<(), ApiError> {
    let id = chat_id.to_owned();
    let db = &ctx.core.db;
    let sources = db
        .call(move |db| branch_sources::of_chat(db.connection(), &id))
        .await?;
    for source in sources {
        let ended = match cloud {
            Some(cloud) => matches!(cloud.end(&source, None).await, Ok(()) | Err(Failure::Gone)),
            None => false,
        };
        if !ended {
            tracing::warn!(chat_id, "share not ended before a move");
            return Err(ApiError::Unavailable(
                "Couldn’t stop sharing this session, so nothing moved. Try again in a moment."
                    .into(),
            ));
        }
        db.call(move |db| {
            branch_sources::remove(db.connection(), &source.source_id, &source.ticket)
        })
        .await?;
    }
    Ok(())
}
