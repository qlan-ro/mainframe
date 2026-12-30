use mainframe_db::artifact_drafts::{self as drafts, AgentWrite, DraftFile, Save};

use super::input::{capture, too_large, validate_paths};
use crate::ctx::resolve_scope;
use crate::db::Db;
use crate::own_files::OwnFiles;
use crate::respond::ApiError;

pub(crate) struct AgentRevision {
    pub chat_id: String,
    pub draft_id: String,
    pub expected_revision: i64,
    /// Read from the chat's directory.
    pub paths: Vec<String>,
    pub texts: Vec<(String, String)>,
    pub remove: Vec<String>,
}

/// Writes an agent's revision with a person's path and size checks. `None` means the
/// draft changed since the agent read it.
pub(crate) async fn revise(
    db: &Db,
    own: &OwnFiles,
    project: String,
    request: AgentRevision,
) -> Result<Option<drafts::Summary>, ApiError> {
    let named = [&request.paths, &request.remove].into_iter().flatten();
    let written = request.texts.iter().map(|(path, _)| path);
    let all: Vec<&str> = named.chain(written).map(String::as_str).collect();
    validate_paths(all.into_iter())?;
    let base = resolve_scope(db, &project, Some(&request.chat_id))
        .await?
        .path;
    let mut files = capture(own, &base, request.paths).await?;
    files.extend(request.texts.into_iter().map(|(path, text)| DraftFile {
        path,
        content: text.into_bytes(),
    }));
    let saved = db
        .call(move |db| {
            let write = AgentWrite {
                chat_id: &request.chat_id,
                expected_revision: request.expected_revision,
                files,
                remove: request.remove,
            };
            drafts::write_as_agent(db, &project, &request.draft_id, &write)
        })
        .await?;
    match saved {
        Save::Saved(draft) => Ok(Some(draft.summary)),
        Save::Stale => Ok(None),
        Save::TooLarge => Err(too_large()),
    }
}
