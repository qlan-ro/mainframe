use axum::{
    Router,
    extract::{DefaultBodyLimit, Path, State},
    routing::post,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::shares::{
    signals::{Description, Session},
    source::{self, Credential},
};
use crate::{ApiError, ApiResult, Body, Caller, CloudStore, Data};

pub(super) fn callback() -> Router<CloudStore> {
    Router::new()
        .route("/v1/branch-source", post(signal))
        .layer(DefaultBodyLimit::max(32 * 1024))
}

pub(super) async fn issue(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, share)): Path<(String, String)>,
) -> ApiResult<Credential> {
    super::project(store, caller, id, move |tx, access| {
        source::issue(tx, access, &share)
    })
    .await
}

#[derive(Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Action {
    Pending {},
    Answer {
        connection_id: String,
        description: Description,
    },
    Check {
        connection_id: String,
    },
    Close {
        connection_id: String,
    },
    End {},
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Signal {
    source_id: String,
    ticket: String,
    #[serde(flatten)]
    action: Action,
}

fn json(data: impl Serialize) -> Result<Value, ApiError> {
    serde_json::to_value(data).map_err(|_| ApiError::internal())
}

impl Action {
    fn apply(self, session: &mut Session<'_>) -> Result<Value, ApiError> {
        match self {
            Self::Pending {} => json(session.pending()?),
            Self::Answer {
                connection_id,
                description,
            } => {
                session.answer(&connection_id, description)?;
                Ok(Value::Null)
            }
            Self::Check { connection_id } => json(session.check(&connection_id, true)?),
            Self::Close { connection_id } => {
                session.close(&connection_id)?;
                Ok(Value::Null)
            }
            Self::End {} => {
                session.end()?;
                Ok(Value::Null)
            }
        }
    }
}

async fn signal(
    State(store): State<CloudStore>,
    axum::Extension(signals): axum::Extension<std::sync::Arc<crate::shares::signals::Signals>>,
    Body(input): Body<Signal>,
) -> ApiResult<Value> {
    store
        .transact(move |tx| {
            let (access, id) = source::lookup(tx, &input.ticket, &input.source_id)?;
            signals.with_share(tx, &access, &id, |session| input.action.apply(session))
        })
        .await
        .map(Data)
}
