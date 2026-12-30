//! `artifact_update`: write a new revision of a private draft in the calling chat's own
//! project. The person sees the change as the agent's and can undo it or keep it.

use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::ToolError;
use crate::input::{Validate, check_id, object_schema, parse_args};
use crate::ports::DraftRevisionRequest;
use crate::service::OrchestrationService;

const MAX_FILES: usize = 128;
const MAX_PATH_BYTES: usize = 1024;

fn paths_schema(description: &str) -> Value {
    json!({
        "type": "array",
        "maxItems": MAX_FILES,
        "items": { "type": "string", "minLength": 1, "maxLength": MAX_PATH_BYTES },
        "description": description,
    })
}

pub(super) fn definition() -> ToolDef {
    let files = json!({
        "type": "array",
        "maxItems": MAX_FILES,
        "items": {
            "type": "object",
            "properties": {
                "path": { "type": "string", "minLength": 1, "maxLength": MAX_PATH_BYTES },
                "text": { "type": "string" }
            },
            "required": ["path", "text"],
            "additionalProperties": false
        },
        "description": "Files whose complete new text you give here."
    });
    ToolDef {
        title: "Change a private artifact draft",
        description: "Write a new revision of a private artifact draft in this chat's project. \
            Give whole files: as text in files, or in paths to take them from this chat's \
            working directory. They are added, or replace the file with the same path. Files you \
            don't name stay as they are. Pass the revision you read. If the user changed the \
            draft since then, the call fails with stale_draft_revision: read it again and redo \
            your change. The user can undo your change, and only the user can publish. Up to 128 \
            files and 10 MiB per draft.",
        input_schema: object_schema(
            json!({
                "artifactId": { "type": "string", "description": "The draft to change." },
                "revision": {
                    "type": "integer",
                    "minimum": 1,
                    "description": "The revision you last read or wrote."
                },
                "files": files,
                "paths": paths_schema("Files to take from the working directory."),
                "remove": paths_schema("Files to remove from the draft."),
            }),
            &["artifactId", "revision"],
        ),
        read_only: false,
        destructive: false,
        idempotent: false,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct TextFile {
    path: String,
    text: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    artifact_id: String,
    revision: i64,
    #[serde(default)]
    files: Vec<TextFile>,
    #[serde(default)]
    paths: Vec<String>,
    #[serde(default)]
    remove: Vec<String>,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        check_id("artifactId", &self.artifact_id)?;
        if self.revision < 1 {
            return Err(ToolError::invalid("revision must be 1 or more"));
        }
        let count = self.files.len() + self.paths.len() + self.remove.len();
        if !(1..=MAX_FILES).contains(&count) {
            return Err(ToolError::invalid("name 1 to 128 files to change"));
        }
        Ok(())
    }
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let caller = svc.active_caller(ctx).await?;
    let draft = svc
        .drafts
        .revise(DraftRevisionRequest {
            project_id: caller.project_id,
            chat_id: caller.id,
            draft_id: input.artifact_id,
            expected_revision: input.revision,
            paths: input.paths,
            texts: input.files.into_iter().map(|f| (f.path, f.text)).collect(),
            remove: input.remove,
        })
        .await?;
    Ok(json!({
        "artifactId": draft.id,
        "title": draft.title,
        "revision": draft.revision,
    }))
}

#[cfg(test)]
#[path = "artifact_update_tests.rs"]
mod tests;
