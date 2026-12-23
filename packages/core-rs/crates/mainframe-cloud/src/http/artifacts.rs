use axum::Router;
use axum::extract::{DefaultBodyLimit, Path, Query, State, rejection::QueryRejection};
use axum::routing::{get, post};

use super::{adding, project};
use crate::artifacts::{
    Artifact, ArtifactComment, ArtifactPatch, Folder, IssueLink, NewFolder, Publish, RequestReview,
    Review, Search, Snapshot, Version, discussion, library, versions,
};
use crate::{ApiError, ApiResult, Body, Caller, CloudStore, NewComment};

pub(super) fn routes() -> Router<CloudStore> {
    Router::new()
        .route("/artifact-folders", get(folders).post(create_folder))
        .route(
            "/artifacts",
            get(list)
                .post(publish)
                .layer(DefaultBodyLimit::max(16 * 1024 * 1024)),
        )
        .route("/artifacts/reviews", get(reviews))
        .route("/artifacts/linked/{issue}", get(linked))
        .route("/artifacts/{artifact}", get(latest).patch(update))
        .route("/artifacts/{artifact}/versions", get(history))
        .nest("/artifacts/{artifact}/versions/{version}", version_routes())
}

fn version_routes() -> Router<CloudStore> {
    Router::new()
        .route("/", get(fixed))
        .route("/issues", post(link))
        .route("/comments", post(comment))
        .route("/comments/{item}/resolve", post(resolve))
        .route("/comments/{item}/reopen", post(reopen))
        .route("/reviews", post(request_review))
        .route("/reviews/{item}/complete", post(complete))
}

async fn folders(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<Vec<Folder>> {
    project(store, caller, id, library::folders).await
}

async fn create_folder(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    Body(input): Body<NewFolder>,
) -> ApiResult<Folder> {
    adding(store, caller, id, move |tx, access| {
        library::create_folder(tx, access, input)
    })
    .await
}

async fn list(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    query: Result<Query<Search>, QueryRejection>,
) -> ApiResult<Vec<Artifact>> {
    let Query(query) =
        query.map_err(|_| ApiError::bad_request("invalid_request", "Invalid artifact search."))?;
    project(store, caller, id, move |tx, access| {
        library::list(tx, access, query)
    })
    .await
}

async fn publish(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    Body(input): Body<Publish>,
) -> ApiResult<Version> {
    let limits = store.storage;
    adding(store, caller, id, move |tx, access| {
        versions::publish(tx, access, &limits, input)
    })
    .await
}

async fn latest(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, artifact)): Path<(String, String)>,
) -> ApiResult<Snapshot> {
    project(store, caller, id, move |tx, access| {
        versions::snapshot(tx, access, &artifact, None)
    })
    .await
}

async fn update(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, artifact)): Path<(String, String)>,
    Body(input): Body<ArtifactPatch>,
) -> ApiResult<Artifact> {
    project(store, caller, id, move |tx, access| {
        library::update(tx, access, &artifact, input)
    })
    .await
}

async fn history(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, artifact)): Path<(String, String)>,
) -> ApiResult<Vec<Version>> {
    project(store, caller, id, move |tx, access| {
        versions::history(tx, access, &artifact)
    })
    .await
}

async fn linked(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, issue)): Path<(String, String)>,
) -> ApiResult<Vec<Version>> {
    project(store, caller, id, move |tx, access| {
        versions::linked(tx, access, &issue)
    })
    .await
}

async fn reviews(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<Vec<Review>> {
    project(store, caller, id, move |tx, access| {
        discussion::reviews(tx, access, None)
    })
    .await
}

fn number(value: &str) -> Result<i64, ApiError> {
    value
        .parse()
        .map_err(|_| ApiError::bad_request("invalid_request", "Invalid artifact version."))
}

async fn fixed(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, artifact, v)): Path<(String, String, String)>,
) -> ApiResult<Snapshot> {
    project(store, caller, id, move |tx, access| {
        versions::snapshot(tx, access, &artifact, Some(number(&v)?))
    })
    .await
}

async fn link(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, artifact, v)): Path<(String, String, String)>,
    Body(input): Body<IssueLink>,
) -> ApiResult<IssueLink> {
    adding(store, caller, id, move |tx, access| {
        versions::link(tx, access, &artifact, number(&v)?, input)
    })
    .await
}

async fn comment(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, artifact, v)): Path<(String, String, String)>,
    Body(input): Body<NewComment>,
) -> ApiResult<ArtifactComment> {
    adding(store, caller, id, move |tx, access| {
        discussion::add_comment(tx, access, &artifact, number(&v)?, input)
    })
    .await
}

async fn resolve(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, artifact, v, item)): Path<(String, String, String, String)>,
) -> ApiResult<ArtifactComment> {
    project(store, caller, id, move |tx, access| {
        discussion::resolve(tx, access, &artifact, number(&v)?, &item)
    })
    .await
}

async fn reopen(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, artifact, v, item)): Path<(String, String, String, String)>,
) -> ApiResult<ArtifactComment> {
    project(store, caller, id, move |tx, access| {
        discussion::reopen(tx, access, &artifact, number(&v)?, &item)
    })
    .await
}

async fn request_review(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, artifact, v)): Path<(String, String, String)>,
    Body(input): Body<RequestReview>,
) -> ApiResult<Review> {
    adding(store, caller, id, move |tx, access| {
        discussion::request_review(tx, access, &artifact, number(&v)?, input)
    })
    .await
}

async fn complete(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, artifact, v, item)): Path<(String, String, String, String)>,
) -> ApiResult<Review> {
    project(store, caller, id, move |tx, access| {
        discussion::mark_reviewed(tx, access, &artifact, number(&v)?, &item)
    })
    .await
}
