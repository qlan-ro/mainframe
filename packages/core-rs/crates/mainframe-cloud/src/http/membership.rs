use axum::extract::{Path, State};
use serde::Deserialize;

use crate::error::{ApiResult, Body, Data};
use crate::identity::Caller;
use crate::model::{Invitation, Member, Profile, Project};
use crate::store::CloudStore;
use crate::{access, invitations, projects};

#[derive(Deserialize)]
pub(super) struct CreateProject {
    id: String,
    name: String,
}

#[derive(Deserialize)]
pub(super) struct Invite {
    email: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Transfer {
    membership_id: String,
}

pub(super) async fn me(
    State(store): State<CloudStore>,
    Caller(member): Caller,
) -> ApiResult<Profile> {
    store
        .transact(move |tx| projects::me(tx, &member))
        .await
        .map(Data)
}

pub(super) async fn list_projects(
    State(store): State<CloudStore>,
    Caller(member): Caller,
) -> ApiResult<Vec<Project>> {
    store
        .transact(move |tx| projects::list(tx, &member))
        .await
        .map(Data)
}

pub(super) async fn create_project(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Body(input): Body<CreateProject>,
) -> ApiResult<Project> {
    store
        .transact(move |tx| projects::create(tx, &member, &input.id, &input.name))
        .await
        .map(Data)
}

pub(super) async fn get_project(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
) -> ApiResult<Project> {
    store
        .transact(move |tx| Ok(access::require_member(tx, &member, &id)?.project))
        .await
        .map(Data)
}

pub(super) async fn delete_project(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
) -> ApiResult<()> {
    store
        .transact(move |tx| projects::delete(tx, &member, &id))
        .await
        .map(Data)
}

pub(super) async fn members(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
) -> ApiResult<Vec<Member>> {
    store
        .transact(move |tx| projects::members(tx, &access::require_member(tx, &member, &id)?))
        .await
        .map(Data)
}

pub(super) async fn remove_member(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path((id, membership_id)): Path<(String, String)>,
) -> ApiResult<()> {
    store
        .transact(move |tx| projects::remove_member(tx, &member, &id, &membership_id))
        .await
        .map(Data)
}

pub(super) async fn transfer(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
    Body(input): Body<Transfer>,
) -> ApiResult<Project> {
    store
        .transact(move |tx| projects::transfer(tx, &member, &id, &input.membership_id))
        .await
        .map(Data)
}

pub(super) async fn project_invitations(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
) -> ApiResult<Vec<Invitation>> {
    store
        .transact(move |tx| invitations::list_for_project(tx, &member, &id))
        .await
        .map(Data)
}

pub(super) async fn invite(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
    Body(input): Body<Invite>,
) -> ApiResult<Invitation> {
    store
        .transact(move |tx| invitations::create(tx, &member, &id, &input.email))
        .await
        .map(Data)
}

pub(super) async fn revoke_invitation(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path((id, invitation_id)): Path<(String, String)>,
) -> ApiResult<()> {
    store
        .transact(move |tx| invitations::revoke(tx, &member, &id, &invitation_id))
        .await
        .map(Data)
}

pub(super) async fn my_invitations(
    State(store): State<CloudStore>,
    Caller(member): Caller,
) -> ApiResult<Vec<Invitation>> {
    store
        .transact(move |tx| invitations::list_mine(tx, &member))
        .await
        .map(Data)
}

pub(super) async fn accept(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
) -> ApiResult<Project> {
    store
        .transact(move |tx| invitations::accept(tx, &member, &id))
        .await
        .map(Data)
}

pub(super) async fn decline(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
) -> ApiResult<()> {
    store
        .transact(move |tx| invitations::decline(tx, &member, &id))
        .await
        .map(Data)
}

#[derive(serde::Serialize)]
pub(super) struct Workspace {
    projects: Vec<Project>,
    invitations: Vec<Invitation>,
    issues: Vec<crate::model::Issue>,
}

pub(super) async fn workspace(
    State(store): State<CloudStore>,
    Caller(member): Caller,
) -> ApiResult<Workspace> {
    store
        .transact(move |tx| {
            let projects = projects::list(tx, &member)?;
            let invitations = invitations::list_mine(tx, &member)?;
            let mut issues = Vec::new();
            for project in &projects {
                let membership = access::require_member(tx, &member, &project.id)?;
                issues.extend(crate::issues::list(tx, &membership)?);
            }
            Ok(Workspace {
                projects,
                invitations,
                issues,
            })
        })
        .await
        .map(Data)
}
