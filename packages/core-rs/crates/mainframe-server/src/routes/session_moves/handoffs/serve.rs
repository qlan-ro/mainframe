//! Sends the prepared copy to the one member who accepted it.

use super::kept::kept;
use super::outgoing::row;
use super::parcel::io;
use super::*;
use crate::routes::branch_sources::{relay_device, relay_refusal};
use crate::{respond::ok, routes::body::RequestJson};
use mainframe_branch_channel::{Channel, Error, Grant, Side};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Serve {
    offer_id: String,
    decided_at: String,
    grant: Grant,
}

/// Answers once the stream is open. Cloud closes it when the offer ends.
pub(super) async fn serve(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    Path(id): Path<String>,
    body: RequestJson<Serve>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    let (source_id, row) = row(&ctx, &id).await?;
    let row = row
        .filter(|row| {
            row.prepared
                && !row.chat_deleted
                && row.offer_id.as_deref() == Some(body.offer_id.as_str())
        })
        .ok_or_else(|| conflict("This worker keeps nothing for that offer."))?;
    let offer = AcceptedOffer {
        id: body.offer_id,
        project_id: row.project_id,
        source_id: source_id.clone(),
        owner_id: row.owner_id,
        recipient_id: row.recipient_id,
        decided_at: body.decided_at,
    };
    offer.check(&body.grant.binding)?;
    let cloud = arriving::cloud(&services)?;
    let file = tokio::fs::File::open(kept(&ctx, &source_id))
        .await
        .map_err(io)?;
    let size = file.metadata().await.map_err(io)?.len();
    let device = relay_device(&ctx).await?;
    match device
        .connect(&cloud.endpoint, &body.grant, Side::Owner)
        .await
    {
        Ok(channel) => {
            tokio::spawn(send(channel, file, size, id));
            Ok(ok(serde_json::Value::Null))
        }
        Err(Error::Refused) => Err(conflict(
            "The recipient has to confirm this worker’s device first.",
        )),
        Err(error) => relay_refusal(error),
    }
}

async fn send(channel: Channel, file: tokio::fs::File, size: u64, chat_id: String) {
    if let Err(error) = channel.send_transfer(file, size).await {
        tracing::warn!(chat_id, error = %error, "sending a hand-off stopped");
    }
}
