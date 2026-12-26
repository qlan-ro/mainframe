use axum::extract::{Path, State};
use serde::Deserialize;

use crate::error::{ApiResult, Body, Data};
use crate::identity::Caller;
use crate::model::{Invitation, Member, Profile, Project};
use crate::store::CloudStore;
use crate::{access, invitations, limits, projects};

#[derive(Deserialize)]
pub(super) struct CreateProject {
    id: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Invite {
    public_key: String,
    proof: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Link {
    link: String,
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
    let limits = store.storage;
    store
        .add(move |tx| projects::create(tx, &member, &limits, &input.id, &input.name))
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
    let (limits, tickets) = (store.storage, store.bot_tickets.clone());
    store
        .transact(move |tx| {
            projects::transfer(tx, &member, &limits, &tickets, &id, &input.membership_id)
        })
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
) -> ApiResult<invitations::Created> {
    store
        .add(move |tx| invitations::create(tx, &member, &id, &input.public_key, &input.proof))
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

async fn check_attempt(
    store: &CloudStore,
    caller: Caller,
) -> Result<crate::VerifiedMember, crate::ApiError> {
    // Commit the attempt even when the subsequent lookup fails.
    store
        .transact(move |tx| {
            limits::invitation_attempts(tx, &caller.0)?;
            Ok(caller.0)
        })
        .await
}

pub(super) async fn preview(
    State(store): State<CloudStore>,
    caller: Caller,
    Body(input): Body<Link>,
) -> ApiResult<invitations::Preview> {
    let member = check_attempt(&store, caller).await?;
    store
        .transact(move |tx| invitations::preview(tx, &member, &input.link))
        .await
        .map(Data)
}

pub(super) async fn accept(
    State(store): State<CloudStore>,
    caller: Caller,
    Body(input): Body<invitations::Acceptance>,
) -> ApiResult<Project> {
    let member = check_attempt(&store, caller).await?;
    store
        .transact(move |tx| invitations::accept(tx, &member, &input))
        .await
        .map(Data)
}

pub(super) async fn decline(
    State(store): State<CloudStore>,
    caller: Caller,
    Body(input): Body<Link>,
) -> ApiResult<()> {
    check_attempt(&store, caller).await?;
    store
        .transact(move |tx| invitations::decline(tx, &input.link))
        .await
        .map(Data)
}

#[derive(Deserialize)]
pub(super) struct Rename {
    name: String,
}

pub(super) async fn rename(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
    Body(input): Body<Rename>,
) -> ApiResult<Project> {
    store
        .add(move |tx| {
            let mut project = access::require_member(tx, &member, &id)?
                .require_owner()?
                .project;
            project.name =
                crate::validate::required_text("name", &input.name, crate::validate::NAME_MAX)?;
            tx.execute(
                "UPDATE projects SET name=?1 WHERE id=?2",
                [&project.name, &id],
            )?;
            Ok(project)
        })
        .await
        .map(Data)
}
