use std::collections::HashSet;
use std::path::Path;

use axum::http::StatusCode;
use base64::{Engine, engine::general_purpose::STANDARD};
use mainframe_db::artifact_drafts::{Base, DraftFile, MAX_BYTES, MAX_FILES, Revisions};
use mainframe_runtime::fs::resolve_and_validate_path;
use serde::{Deserialize, Serialize};

use crate::bounded_read::{self, ReadError};
use crate::own_files::OwnFiles;
use crate::respond::ApiError;
use crate::routes::files::document_error;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Capture {
    pub title: String,
    pub entrypoint: String,
    pub chat_id: Option<String>,
    pub paths: Option<Vec<String>>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct File {
    pub path: String,
    pub content_base64: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Edit {
    title: Option<String>,
    expected_revision: Option<i64>,
    files: Option<Vec<File>>,
}

pub(super) enum Change {
    Rename(String),
    Files {
        expected: i64,
        files: Vec<DraftFile>,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Decide {
    pub expected_revision: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Import {
    pub title: String,
    pub entrypoint: String,
    files: Vec<File>,
    pub base: Base,
    pub same_files: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Published {
    pub expected_revision: i64,
    pub published_revision: i64,
    pub base: Base,
}

impl Published {
    pub fn revisions(&self) -> Result<Revisions, ApiError> {
        validate_base(&self.base)?;
        let (current, published) = (self.expected_revision, self.published_revision);
        if !(1..=current).contains(&published) {
            return Err(ApiError::BadRequest("Invalid published revision".into()));
        }
        Ok(Revisions { current, published })
    }
}

pub(super) fn too_large() -> ApiError {
    ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "Draft exceeds 10 MiB")
}

pub(super) fn validate_paths<'a>(
    paths: impl ExactSizeIterator<Item = &'a str>,
) -> Result<(), ApiError> {
    if !(1..=MAX_FILES).contains(&paths.len()) {
        return Err(ApiError::BadRequest(
            "Choose between 1 and 128 files".into(),
        ));
    }
    let mut seen = HashSet::new();
    for path in paths {
        if path.len() > 1024
            || path.contains(['\\', ':'])
            || path.chars().any(char::is_control)
            || path.split('/').any(|part| matches!(part, "" | "." | ".."))
            || !seen.insert(path)
        {
            return Err(ApiError::BadRequest(
                "Invalid or duplicate draft path".into(),
            ));
        }
    }
    Ok(())
}

fn validate_title(title: &str) -> Result<String, ApiError> {
    let title = title.trim();
    if title.is_empty() || title.chars().count() > 200 || title.chars().any(char::is_control) {
        return Err(ApiError::BadRequest(
            "Enter a title of 1 to 200 characters".into(),
        ));
    }
    Ok(title.to_owned())
}

pub(super) fn validate_base(base: &Base) -> Result<(), ApiError> {
    let ids = [
        &base.cloud_project_id,
        &base.membership_id,
        &base.artifact_id,
    ];
    if base.version < 1
        || ids.iter().any(|id| {
            id.is_empty()
                || id.len() > 256
                || id.trim() != id.as_str()
                || id.contains(char::is_control)
        })
    {
        return Err(ApiError::BadRequest("Invalid published version".into()));
    }
    Ok(())
}

pub(crate) fn decode(files: Vec<File>) -> Result<Vec<DraftFile>, ApiError> {
    validate_paths(files.iter().map(|file| file.path.as_str()))?;
    let mut remaining = MAX_BYTES;
    let mut decoded = Vec::with_capacity(files.len());
    for file in files {
        let content = STANDARD
            .decode(file.content_base64)
            .map_err(|_| ApiError::BadRequest("Invalid base64 file content".into()))?;
        remaining = remaining
            .checked_sub(content.len() as u64)
            .ok_or_else(too_large)?;
        decoded.push(DraftFile {
            path: file.path,
            content,
        });
    }
    Ok(decoded)
}

impl Capture {
    pub fn validate(&mut self) -> Result<Vec<String>, ApiError> {
        self.title = validate_title(&self.title)?;
        let mut paths = self
            .paths
            .take()
            .unwrap_or_else(|| vec![self.entrypoint.clone()]);
        validate_paths(paths.iter().map(String::as_str))?;
        if !paths.contains(&self.entrypoint) {
            return Err(ApiError::BadRequest(
                "Include the entrypoint in the draft".into(),
            ));
        }
        paths.sort();
        Ok(paths)
    }
}

pub(super) async fn capture(
    own: &OwnFiles,
    base: &str,
    paths: Vec<String>,
) -> Result<Vec<DraftFile>, ApiError> {
    let mut remaining = MAX_BYTES;
    let mut files = Vec::with_capacity(paths.len());
    for path in paths {
        let Some(full) = resolve_and_validate_path(base, &path).await else {
            if crate::path_utils::missing_project_file(base, &path)
                .await
                .is_some()
            {
                return Err(ApiError::NotFound("File not found".into()));
            }
            return Err(ApiError::new(StatusCode::FORBIDDEN, "Path outside project"));
        };
        own.check(&full).await?;
        let content = tokio::task::spawn_blocking(move || {
            let file = bounded_read::open_canonical(Path::new(&full))?;
            bounded_read::read_open(file, remaining)
        })
        .await
        .map_err(|e| ApiError::internal("read draft source", e))?
        .map_err(|e| match e {
            ReadError::TooLarge => too_large(),
            other => document_error(other, MAX_BYTES, false),
        })?;
        remaining -= content.len() as u64;
        files.push(DraftFile { path, content });
    }
    Ok(files)
}

impl Edit {
    pub fn change(self) -> Result<Change, ApiError> {
        match (self.title, self.expected_revision, self.files) {
            (Some(title), None, None) => validate_title(&title).map(Change::Rename),
            (None, Some(expected), Some(files)) if expected >= 1 => Ok(Change::Files {
                expected,
                files: decode(files)?,
            }),
            (None, Some(_), Some(_)) => Err(ApiError::BadRequest("Invalid draft revision".into())),
            _ => Err(ApiError::BadRequest(
                "Send a title, or files with the revision you edited".into(),
            )),
        }
    }
}

impl Import {
    /// Checks a published bundle with the capture rules and decodes it without touching disk.
    pub fn bundle(&mut self) -> Result<Vec<DraftFile>, ApiError> {
        self.title = validate_title(&self.title)?;
        validate_base(&self.base)?;
        let mut files = decode(std::mem::take(&mut self.files))?;
        files.sort_by(|a, b| a.path.cmp(&b.path));
        if !files.iter().any(|file| file.path == self.entrypoint) {
            return Err(ApiError::BadRequest(
                "Include the entrypoint in the draft".into(),
            ));
        }
        Ok(files)
    }
}
