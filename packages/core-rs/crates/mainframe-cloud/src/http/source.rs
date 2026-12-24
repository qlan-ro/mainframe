use axum::{
    Router,
    extract::{DefaultBodyLimit, Path, State},
    routing::post,
};
use mainframe_branch_channel::Kind;
use rusqlite::Transaction;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::shares::EndReason;
use crate::shares::source::{self, Credential};
use crate::shares::title;
use crate::{ApiResult, Body, Caller, CloudStore, Data};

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
    Pending { public_key: String },
    Check { connection_id: String },
    Describe {},
    Title { title: String },
    End { reason: Option<EndReason> },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Signal {
    source_id: String,
    ticket: String,
    #[serde(flatten)]
    action: Action,
}

async fn signal(State(store): State<CloudStore>, Body(input): Body<Signal>) -> ApiResult<Value> {
    let relay = store.relay.clone();
    let adds = matches!(input.action, Action::Title { .. });
    let answer = move |tx: &Transaction<'_>| {
        let (access, id) = source::lookup(tx, &input.ticket, &input.source_id)?;
        let share = crate::shares::read::get(tx, &access, &id)?;
        match input.action {
            Action::Pending { public_key } => {
                let owner = source::register(tx, &access, &id, &public_key)?;
                let grants = relay.pending(tx, &access, Kind::Share, &id, owner)?;
                Ok(json!(grants))
            }
            Action::Check { connection_id } => Ok(json!(relay.check(tx, &connection_id, &id)?)),
            Action::Describe {} => Ok(json!(share)),
            Action::Title { title } => {
                title::set(tx, &id, &title)?;
                Ok(Value::Null)
            }
            Action::End { reason } => {
                crate::shares::revoke(tx, &access, &id, reason)?;
                Ok(Value::Null)
            }
        }
    };
    let answered = if adds {
        store.add(answer).await
    } else {
        store.transact(answer).await
    };
    answered.map(Data)
}
