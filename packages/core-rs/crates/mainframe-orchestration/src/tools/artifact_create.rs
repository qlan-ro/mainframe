//! `artifact_create`: snapshot files from the calling chat's working directory
//! into a private artifact draft of the chat's own project. The project and the
//! chat come from the caller's credential. The draft stays private on this
//! worker; only a person publishes a revision.

use mainframe_types::chat::NO_PROJECT_ID;
use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::{ErrorCode, ToolError};
use crate::input::{Validate, object_schema, parse_args};
use crate::ports::DraftCaptureRequest;
use crate::service::OrchestrationService;

const MAX_TITLE_CHARS: usize = 200;
const MAX_PATHS: usize = 128;
const MAX_PATH_BYTES: usize = 1024;

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Save a private artifact draft",
        description: "Save files from this chat's working directory as a private artifact \
            draft in this chat's project, for example an HTML report or a document the user \
            asked you to keep. The draft is a snapshot: later edits to the files do not change \
            it. Only the user can see it, in the project's artifact library, and only the user \
            can publish it. Paths are relative to the working directory, and the entrypoint \
            must be one of them. Up to 128 files and 10 MiB.",
        input_schema: object_schema(
            json!({
                "title": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": MAX_TITLE_CHARS,
                    "description": "A short name for the draft."
                },
                "entrypoint": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": MAX_PATH_BYTES,
                    "description": "The file that opens the draft, such as index.html."
                },
                "paths": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": MAX_PATHS,
                    "items": { "type": "string", "minLength": 1, "maxLength": MAX_PATH_BYTES },
                    "description": "Every file of the draft, including the entrypoint. \
                        Defaults to the entrypoint alone."
                }
            }),
            &["title", "entrypoint"],
        ),
        read_only: false,
        destructive: false,
        idempotent: false,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    title: String,
    entrypoint: String,
    #[serde(default)]
    paths: Option<Vec<String>>,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        let title = self.title.trim();
        if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
            return Err(ToolError::invalid("title must be 1 to 200 characters"));
        }
        if self.entrypoint.is_empty() || self.entrypoint.len() > MAX_PATH_BYTES {
            return Err(ToolError::invalid("entrypoint must be 1 to 1024 bytes"));
        }
        match &self.paths {
            Some(paths) if paths.is_empty() || paths.len() > MAX_PATHS => {
                Err(ToolError::invalid("paths must list 1 to 128 files"))
            }
            _ => Ok(()),
        }
    }
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let caller = svc.active_caller(ctx).await?;
    if caller.project_id == NO_PROJECT_ID {
        return Err(ToolError::new(
            ErrorCode::ProjectNotFound,
            "This chat has no project, so it has no artifact library to save a draft in.",
        ));
    }
    let draft = svc
        .drafts
        .capture(DraftCaptureRequest {
            project_id: caller.project_id,
            chat_id: caller.id,
            title: input.title,
            entrypoint: input.entrypoint,
            paths: input.paths,
        })
        .await?;
    Ok(json!({
        "artifactId": draft.id,
        "title": draft.title,
        "revision": draft.revision,
    }))
}

#[cfg(test)]
#[path = "artifact_create_tests.rs"]
mod tests;
