use rusqlite::{OptionalExtension, Row, Transaction, params};

use super::model::{Artifact, ArtifactPatch, Folder, NewFolder, Search};
use crate::ApiError;
use crate::access::Access;
use crate::store::new_id;
use crate::validate::{NAME_MAX, bounded_text, required_text};

const SELECT: &str =
    "SELECT a.id, a.project_id, a.title, a.folder_id, a.archived, a.latest_version,
    v.author_id, v.created_at FROM artifacts a JOIN artifact_versions v
    ON v.artifact_id = a.id AND v.version = a.latest_version WHERE a.project_id = ?1";

fn read(row: &Row<'_>) -> rusqlite::Result<Artifact> {
    Ok(Artifact {
        id: row.get(0)?,
        project_id: row.get(1)?,
        title: row.get(2)?,
        folder_id: row.get(3)?,
        archived: row.get(4)?,
        latest_version: row.get(5)?,
        author_id: row.get(6)?,
        published_at: row.get(7)?,
    })
}

pub(super) fn name(value: &str) -> Result<String, ApiError> {
    let title = required_text("Name", value, NAME_MAX)?;
    if title.chars().any(char::is_control) {
        return Err(ApiError::bad_request(
            "invalid_request",
            "Remove control characters from the name.",
        ));
    }
    Ok(title)
}

pub(crate) fn folders(tx: &Transaction<'_>, access: &Access) -> Result<Vec<Folder>, ApiError> {
    let mut stmt = tx.prepare(
        "SELECT id, project_id, name FROM artifact_folders WHERE project_id = ?1 ORDER BY name",
    )?;
    let rows = stmt.query_map([&access.project.id], |row| {
        Ok(Folder {
            id: row.get(0)?,
            project_id: row.get(1)?,
            name: row.get(2)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn create_folder(
    tx: &Transaction<'_>,
    access: &Access,
    input: NewFolder,
) -> Result<Folder, ApiError> {
    let folder = Folder {
        id: new_id(),
        project_id: access.project.id.clone(),
        name: name(&input.name)?,
    };
    let inserted = tx.execute(
        "INSERT INTO artifact_folders(id, project_id, name) VALUES (?1, ?2, ?3)
         ON CONFLICT(project_id, name) DO NOTHING",
        params![folder.id, folder.project_id, folder.name],
    )?;
    if inserted == 0 {
        return Err(ApiError::conflict(
            "folder_exists",
            "Choose a unique folder name.",
        ));
    }
    Ok(folder)
}

pub(super) fn check_folder(
    tx: &Transaction<'_>,
    access: &Access,
    folder: Option<&str>,
) -> Result<(), ApiError> {
    if let Some(id) = folder {
        tx.query_row(
            "SELECT 1 FROM artifact_folders WHERE project_id = ?1 AND id = ?2",
            [&access.project.id, id],
            |_| Ok(()),
        )
        .optional()?
        .ok_or_else(|| ApiError::not_found("folder_not_found", "This folder is unavailable."))?;
    }
    Ok(())
}

pub(crate) fn list(
    tx: &Transaction<'_>,
    access: &Access,
    query: Search,
) -> Result<Vec<Artifact>, ApiError> {
    let term =
        bounded_text("Search", query.q.as_deref().unwrap_or("").trim(), NAME_MAX)?.to_lowercase();
    let mut stmt = tx.prepare(&format!(
        "{SELECT} AND a.archived = ?2 AND (?3 IS NULL OR a.folder_id = ?3)
         ORDER BY v.created_at DESC, v.rowid DESC"
    ))?;
    let rows = stmt.query_map(
        params![access.project.id, query.archived, query.folder_id],
        read,
    )?;
    let mut results = Vec::new();
    for row in rows {
        let artifact = row?;
        if term.is_empty() || artifact.title.to_lowercase().contains(&term) {
            results.push(artifact);
        }
    }
    Ok(results)
}

pub(super) fn get(tx: &Transaction<'_>, access: &Access, id: &str) -> Result<Artifact, ApiError> {
    tx.query_row(
        &format!("{SELECT} AND a.id = ?2"),
        [&access.project.id, id],
        read,
    )
    .optional()?
    .ok_or_else(|| ApiError::not_found("artifact_not_found", "This artifact is unavailable."))
}

pub(crate) fn update(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    patch: ArtifactPatch,
) -> Result<Artifact, ApiError> {
    let mut artifact = get(tx, access, id)?;
    if let Some(folder) = patch.folder_id {
        check_folder(tx, access, folder.as_deref())?;
        artifact.folder_id = folder;
    }
    if let Some(title) = patch.title {
        artifact.title = name(&title)?;
    }
    if let Some(archived) = patch.archived {
        artifact.archived = archived;
    }
    tx.execute(
        "UPDATE artifacts SET title = ?2, folder_id = ?3, archived = ?4 WHERE id = ?1",
        params![id, artifact.title, artifact.folder_id, artifact.archived],
    )?;
    Ok(artifact)
}
