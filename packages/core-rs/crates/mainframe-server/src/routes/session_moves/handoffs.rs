//! Handing a chat to another member. The source notes what its owner agreed to
//! send, prepares the chat once the recipient accepted, and sends it over one
//! encrypted stream; the recipient's worker keeps it
//! until they looked through it. Cloud decides who may do what and when, and
//! sees neither. Every step can be repeated after a lost reply.

use super::*;
use axum::extract::Path;
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use mainframe_branch_channel::{Binding, Kind};
use mainframe_db::DatabaseManager;
use mainframe_db::person_handoffs::{self as store, Outgoing};
use mainframe_git::DestinationAdvert;
use sha2::{Digest as _, Sha256};

mod arrivals;
mod arriving;
mod kept;
mod outgoing;
mod parcel;
mod prepare;
mod serve;
mod terms;

pub(super) use arriving::Arrivals;
pub(crate) use kept::watch_kept;
pub(super) use outgoing::refuse_offered;

/// The accepted offer, as the signed-in device read it from Cloud.
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AcceptedOffer {
    id: String,
    project_id: String,
    source_id: String,
    owner_id: String,
    recipient_id: String,
    decided_at: String,
}

impl AcceptedOffer {
    /// A grant opens a stream for exactly this offer and these two members.
    fn check(&self, grant: &Binding) -> Result<(), ApiError> {
        let same = grant.kind == Kind::Handoff
            && grant.resource_id == self.id
            && grant.project_id == self.project_id
            && grant.source_id == self.source_id
            && grant.revision == self.decided_at
            && grant.owner.membership_id == self.owner_id
            && grant.viewer.membership_id == self.recipient_id;
        if same {
            return Ok(());
        }
        Err(conflict("This connection belongs to another hand-off."))
    }
}

/// Names a chat to Cloud. Only this worker can tell which chat it is.
fn source_id(db: &DatabaseManager, chat: &str) -> Result<String, mainframe_db::DbError> {
    let origin = db.project_bots.consult_origin()?;
    let hash = Sha256::digest(format!("mainframe/handoff/1\n{origin}\n{chat}"));
    Ok(format!("chat_{}", URL_SAFE_NO_PAD.encode(hash)))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Source {
    source_id: String,
    offer_id: Option<String>,
    /// The recipient's copy is final and the chat rests.
    prepared: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Listed {
    chat_id: String,
    project_id: String,
    recipient_id: String,
    /// The offer has to be withdrawn and then released: nothing is sent any more.
    chat_deleted: bool,
    #[serde(flatten)]
    source: Source,
}

/// The hand-offs this worker still holds something for, and its public key.
async fn list(State(ctx): State<Arc<AppCtx>>) -> Result<Response, ApiError> {
    let key = crate::routes::branch_sources::relay_device(&ctx).await?;
    let read = |db: &DatabaseManager| {
        let listed = |row: Outgoing| {
            let source_id = source_id(db, &row.chat_id)?;
            Ok(Listed {
                chat_id: row.chat_id,
                project_id: row.project_id,
                recipient_id: row.recipient_id,
                chat_deleted: row.chat_deleted,
                source: Source {
                    source_id,
                    offer_id: row.offer_id,
                    prepared: row.prepared,
                },
            })
        };
        let outgoing = store::outgoing(db.connection())?.into_iter().map(listed);
        let outgoing = outgoing.collect::<Result<Vec<_>, mainframe_db::DbError>>()?;
        Ok((outgoing, store::incoming(db.connection())?))
    };
    let (outgoing, incoming) = ctx.core.db.call(read).await?;
    Ok(ok(serde_json::json!({
        "publicKey": key.public_key(),
        "outgoing": outgoing,
        "incoming": incoming,
    })))
}

pub(super) fn routes() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/{chat}/move/source", get(outgoing::source))
        .route(
            "/api/chats/{chat}/move/offer-review",
            post(outgoing::review),
        )
        .route("/api/chats/{chat}/move/offer", post(outgoing::offer))
        .route("/api/chats/{chat}/move/offer/sent", post(outgoing::sent))
        .route(
            "/api/chats/{chat}/move/offer/prepare",
            post(prepare::prepare),
        )
        .route("/api/chats/{chat}/move/offer/serve", post(serve::serve))
        .route(
            "/api/chats/{chat}/move/offer/complete",
            post(outgoing::complete),
        )
        .route(
            "/api/chats/{chat}/move/offer/release",
            post(outgoing::release),
        )
        .route("/api/projects/handoffs", get(list))
        .route("/api/projects/handoffs/receive", post(arriving::receive))
        .route("/api/projects/handoffs/{offer}", get(arriving::status))
        .route(
            "/api/projects/handoffs/{offer}/discard",
            post(arrivals::discard),
        )
        .route(
            "/api/projects/{project}/continuations/take-over",
            post(arrivals::take_over),
        )
}

#[cfg(test)]
mod tests;
