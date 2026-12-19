use axum::extract::{Path, State};

use crate::access::require_member;
use crate::error::{ApiResult, Body, Data};
use crate::identity::Caller;
use crate::issues::{self as store_issues, IssuePatch, NewComment, NewIssue};
use crate::model::{Comment, Issue};
use crate::store::CloudStore;

pub(super) async fn list(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
) -> ApiResult<Vec<Issue>> {
    store
        .transact(move |tx| store_issues::list(tx, &require_member(tx, &member, &id)?))
        .await
        .map(Data)
}

pub(super) async fn create(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
    Body(input): Body<NewIssue>,
) -> ApiResult<Issue> {
    store
        .transact(move |tx| store_issues::create(tx, &require_member(tx, &member, &id)?, input))
        .await
        .map(Data)
}

pub(super) async fn get(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path((id, issue_id)): Path<(String, String)>,
) -> ApiResult<Issue> {
    store
        .transact(move |tx| store_issues::get(tx, &require_member(tx, &member, &id)?, &issue_id))
        .await
        .map(Data)
}

pub(super) async fn update(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path((id, issue_id)): Path<(String, String)>,
    Body(patch): Body<IssuePatch>,
) -> ApiResult<Issue> {
    store
        .transact(move |tx| {
            store_issues::update(tx, &require_member(tx, &member, &id)?, &issue_id, patch)
        })
        .await
        .map(Data)
}

pub(super) async fn comments(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path((id, issue_id)): Path<(String, String)>,
) -> ApiResult<Vec<Comment>> {
    store
        .transact(move |tx| {
            store_issues::comments(tx, &require_member(tx, &member, &id)?, &issue_id)
        })
        .await
        .map(Data)
}

pub(super) async fn add_comment(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path((id, issue_id)): Path<(String, String)>,
    Body(input): Body<NewComment>,
) -> ApiResult<Comment> {
    store
        .transact(move |tx| {
            store_issues::add_comment(tx, &require_member(tx, &member, &id)?, &issue_id, input)
        })
        .await
        .map(Data)
}
