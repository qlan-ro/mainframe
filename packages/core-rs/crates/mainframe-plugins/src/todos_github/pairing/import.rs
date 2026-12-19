//! Importing a selected GitHub issue as a new local task (AC3, AC5).
//! The caller in `mod.rs` turns an [`ImportError`] into a `Skipped` row whose
//! reason is the error's text, rather than failing the whole batch.

use mainframe_types::time::now_iso8601;

use crate::PluginError;
use crate::context::PluginContext;
use crate::github_port::{GitHubPortError, IssueState, RepoRef};
use crate::todos::input::CreateTodo;
use crate::todos::repo;
use crate::todos_github::labels::syncable_labels;
use crate::todos_github::store::{self, Pair, PairState};

use super::Imported;

/// Why one issue could not be imported. The text becomes the `Skipped`
/// row's reason.
#[derive(Debug, thiserror::Error)]
pub(super) enum ImportError {
    #[error(transparent)]
    GitHub(#[from] GitHubPortError),
    #[error(transparent)]
    Store(#[from] PluginError),
    #[error("the project's GitHub link changed")]
    LinkChanged,
}

/// Creates the task and its pair in one transaction, so a pair that cannot
/// be written (the issue was imported concurrently, or the project's link
/// changed while the issue was read) leaves no task behind.
pub(super) async fn import_one(
    ctx: &PluginContext,
    link: &store::Link,
    repo: &RepoRef,
    issue_number: i64,
) -> Result<Imported, ImportError> {
    let (project_id, credential_label) = (link.project_id.as_str(), link.credential_label.as_str());
    let issue = ctx
        .github
        // `import_issues` passes only positive numbers, so this is exact.
        .get_issue(repo, issue_number.unsigned_abs(), credential_label)
        .await?;
    let labels = syncable_labels(&issue.labels);
    let now = now_iso8601();
    let todo_id = nanoid::nanoid!();
    let todo = CreateTodo {
        project_id: project_id.to_string(),
        title: issue.title.clone(),
        body: issue.body.clone(),
        labels: labels.clone(),
        ..Default::default()
    };
    let pair = Pair {
        todo_id: todo_id.clone(),
        project_id: project_id.to_string(),
        owner: repo.owner.clone(),
        repo: repo.repo.clone(),
        issue_number,
        issue_url: issue.html_url,
        pair_state: PairState::Clean,
        state_reason: None,
        base_title: issue.title,
        base_body: issue.body,
        base_state: IssueState::Open,
        base_labels: labels,
        base_at: now.clone(),
        created_at: now,
    };
    let todo_number = insert_imported(ctx, &link.instance_id, todo, pair)
        .await?
        .ok_or(ImportError::LinkChanged)?;

    Ok(Imported {
        issue_number,
        todo_id,
        todo_number,
    })
}

/// The new task's number, or `None`, with nothing written, when the project
/// is no longer linked through `link_instance`.
async fn insert_imported(
    ctx: &PluginContext,
    link_instance: &str,
    todo: CreateTodo,
    pair: Pair,
) -> Result<Option<i64>, PluginError> {
    let link_instance = link_instance.to_string();
    ctx.db()?
        .call_mut(move |db| {
            let transaction = db.transaction()?;
            if !store::is_linked_in(&transaction, &pair.project_id, &link_instance)? {
                return Ok(None);
            }
            let number = repo::insert_row(&transaction, &pair.todo_id, &todo, &pair.created_at)?;
            store::insert_pair_in(&transaction, &pair)?;
            transaction.commit()?;
            Ok(Some(number))
        })
        .await
}
