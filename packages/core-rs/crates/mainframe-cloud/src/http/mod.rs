mod artifacts;
mod bots;
mod coordinator;
mod handoffs;
mod issues;
mod knowledge;
mod membership;
mod relay;
mod settings;
mod shares;
mod source;
mod templates;
mod worker_access;
mod worker_queue;
pub use worker_queue::queue_router;
mod workers;
mod workspace;

use axum::Router;
use axum::routing::{delete, get, post};
use rusqlite::Transaction;

use crate::access::{Access, require_member};
use crate::store::CloudStore;
use crate::{ApiError, ApiResult, Caller, Data};

/// Runs `operation` for a caller with a live membership in project `id`.
async fn project<T: Send + 'static>(
    store: CloudStore,
    Caller(member): Caller,
    id: String,
    operation: impl FnOnce(&Transaction<'_>, &Access) -> Result<T, ApiError> + Send + 'static,
) -> ApiResult<T> {
    store
        .transact(move |tx| operation(tx, &require_member(tx, &member, &id)?))
        .await
        .map(Data)
}

/// Like `project`, for an operation that stores new content.
async fn adding<T: Send + 'static>(
    store: CloudStore,
    Caller(member): Caller,
    id: String,
    operation: impl FnOnce(&Transaction<'_>, &Access) -> Result<T, ApiError> + Send + 'static,
) -> ApiResult<T> {
    store
        .add(move |tx| operation(tx, &require_member(tx, &member, &id)?))
        .await
        .map(Data)
}

/// The `/v1` routes before state is attached, so a service can merge more
/// routes that share the store. Every route requires a `VerifiedMember`.
fn routes() -> Router<CloudStore> {
    Router::new()
        .nest("/v1/projects/{id}", handoffs::routes())
        .nest("/v1/projects/{id}", artifacts::routes())
        .nest("/v1/projects/{id}", templates::routes())
        .nest("/v1/projects/{id}", share_routes())
        .nest("/v1/projects/{id}", workers::routes())
        .nest("/v1/projects/{id}", bots::routes())
        .nest("/v1/projects/{id}/knowledge", knowledge::routes())
        .route(
            "/v1/projects/{id}/coordinator",
            get(coordinator::read).put(coordinator::replace),
        )
        .route(
            "/v1/projects/{id}/settings",
            get(settings::read).put(settings::replace),
        )
        .route("/v1/me", get(membership::me))
        .route("/v1/workspace", get(workspace::workspace))
        .route(
            "/v1/projects",
            get(membership::list_projects).post(membership::create_project),
        )
        .route(
            "/v1/projects/{id}",
            get(membership::get_project)
                .put(membership::rename)
                .delete(membership::delete_project),
        )
        .route("/v1/projects/{id}/members", get(membership::members))
        .route(
            "/v1/projects/{id}/members/{membership_id}",
            delete(membership::remove_member),
        )
        .route("/v1/projects/{id}/transfer", post(membership::transfer))
        .merge(invitation_routes())
        .route(
            "/v1/projects/{id}/issues",
            get(issues::list).post(issues::create),
        )
        .route(
            "/v1/projects/{id}/issues/{issue_id}",
            get(issues::get).patch(issues::update),
        )
        .route(
            "/v1/projects/{id}/issues/{issue_id}/comments",
            get(issues::comments).post(issues::add_comment),
        )
}

fn invitation_routes() -> Router<CloudStore> {
    Router::new()
        .route(
            "/v1/projects/{id}/invitations",
            get(membership::project_invitations).post(membership::invite),
        )
        .route(
            "/v1/projects/{id}/invitations/{invitation_id}",
            delete(membership::revoke_invitation),
        )
        .route("/v1/invitations/preview", post(membership::preview))
        .route("/v1/invitations/accept", post(membership::accept))
        .route("/v1/invitations/decline", post(membership::decline))
}

/// The worker callbacks authenticate with a ticket instead of a member session.
fn worker_callback(store: CloudStore) -> Router {
    worker_access::callback()
        .merge(worker_queue::callback())
        .merge(bots::callback())
        .merge(source::callback())
        .route("/v1/relay", get(crate::relay::socket::upgrade))
        .with_state(store)
}

/// Apply the identity middleware to the first router only.
pub fn service_routes(store: CloudStore) -> (Router, Router) {
    (routes().with_state(store.clone()), worker_callback(store))
}

pub fn router(store: CloudStore) -> Router {
    let (api, callbacks) = service_routes(store);
    api.merge(callbacks)
}

fn share_routes() -> Router<CloudStore> {
    Router::new()
        .merge(relay::routes())
        .route("/shares/{share_id}/source", post(source::issue))
        .route("/shares", get(shares::list).post(shares::create))
        .route(
            "/shares/{share_id}",
            get(shares::get)
                .patch(shares::update)
                .delete(shares::revoke),
        )
}
