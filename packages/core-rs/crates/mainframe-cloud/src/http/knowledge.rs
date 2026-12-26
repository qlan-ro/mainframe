use axum::Router;
use axum::extract::{Path, State};
use axum::routing::{delete, get, post, put};

use super::{adding, project};
use crate::knowledge::{
    self as store, InstructionRevision, InstructionsEdit, Knowledge, NewKnowledgeEntry,
};
use crate::{ApiResult, Body, Caller, CloudStore};

pub(super) fn routes() -> Router<CloudStore> {
    Router::new()
        .route("/", get(read))
        .route("/instructions", put(save))
        .route("/revisions", get(revisions))
        .route("/entries", post(add))
        .route("/entries/{entry}", delete(remove).put(update))
}

async fn read(
    State(cloud): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<Knowledge> {
    project(cloud, caller, id, store::get).await
}

async fn revisions(
    State(cloud): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<Vec<InstructionRevision>> {
    project(cloud, caller, id, store::revisions).await
}

async fn save(
    State(cloud): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    Body(edit): Body<InstructionsEdit>,
) -> ApiResult<Knowledge> {
    adding(cloud, caller, id, move |tx, access| {
        store::save(tx, access, edit)
    })
    .await
}

async fn add(
    State(cloud): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    Body(entry): Body<NewKnowledgeEntry>,
) -> ApiResult<Knowledge> {
    adding(cloud, caller, id, move |tx, access| {
        store::add(tx, access, entry)
    })
    .await
}

async fn remove(
    State(cloud): State<CloudStore>,
    caller: Caller,
    Path((id, entry)): Path<(String, String)>,
) -> ApiResult<Knowledge> {
    project(cloud, caller, id, move |tx, access| {
        store::change(tx, access, &entry, None)
    })
    .await
}

async fn update(
    State(cloud): State<CloudStore>,
    caller: Caller,
    Path((id, entry)): Path<(String, String)>,
    Body(edit): Body<store::EntryEdit>,
) -> ApiResult<Knowledge> {
    adding(cloud, caller, id, move |tx, access| {
        store::change(tx, access, &entry, Some(edit))
    })
    .await
}
