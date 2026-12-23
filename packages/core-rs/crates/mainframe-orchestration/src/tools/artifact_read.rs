//! `artifact_read`: look at a private draft of the calling chat's own project before
//! writing to it. The revision in the answer is what `artifact_update` checks.

use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::ToolError;
use crate::input::{Validate, check_id, object_schema, parse_args};
use crate::policy::RESULT_BUDGET_BYTES;
use crate::service::OrchestrationService;

const MAX_PATH_BYTES: usize = 1024;
/// Leaves room for the title, the path and the text's second copy of its escapes.
const MAX_TEXT_JSON: usize = RESULT_BUDGET_BYTES - 6_000;

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Read a private artifact draft",
        description: "Read a private artifact draft in this chat's project: its title, its \
            revision and its files with their sizes. Name a path to read that file's text. Long \
            files come in parts: call again with offset set to nextOffset. Read a draft before \
            you change it with artifact_update, because the user may have edited it.",
        input_schema: object_schema(
            json!({
                "artifactId": {
                    "type": "string",
                    "description": "The draft, as artifact_create returned it."
                },
                "path": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": MAX_PATH_BYTES,
                    "description": "A file in the draft to read as text."
                },
                "offset": {
                    "type": "integer",
                    "minimum": 0,
                    "description": "Where to continue in the file, from nextOffset."
                }
            }),
            &["artifactId"],
        ),
        read_only: true,
        destructive: false,
        idempotent: true,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    artifact_id: String,
    #[serde(default)]
    path: Option<String>,
    #[serde(default)]
    offset: usize,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        check_id("artifactId", &self.artifact_id)?;
        if self
            .path
            .as_ref()
            .is_some_and(|path| path.is_empty() || path.len() > MAX_PATH_BYTES)
        {
            return Err(ToolError::invalid("path must be 1 to 1024 bytes"));
        }
        Ok(())
    }
}

/// The part of `text` from `offset` that fits one result, and where the next one starts.
fn part(text: &str, offset: usize) -> Result<(&str, Option<usize>), ToolError> {
    let rest = text
        .get(offset..)
        .ok_or_else(|| ToolError::invalid("offset is not a nextOffset of this file"))?;
    let mut used = 0;
    for (index, ch) in rest.char_indices() {
        used += match ch {
            '"' | '\\' | '\n' | '\r' | '\t' => 2,
            _ if ch.is_control() => 6,
            _ => ch.len_utf8(),
        };
        if used > MAX_TEXT_JSON {
            return Ok((&rest[..index], Some(offset + index)));
        }
    }
    Ok((rest, None))
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let caller = svc.active_caller(ctx).await?;
    let view = svc
        .drafts
        .read(caller.project_id, input.artifact_id, input.path.clone())
        .await?;
    let mut result = json!({
        "artifactId": view.draft.id,
        "title": view.draft.title,
        "revision": view.draft.revision,
        "entrypoint": view.entrypoint,
    });
    let Some(path) = input.path else {
        let files = view.files.iter();
        result["files"] = files
            .map(|file| json!({ "path": file.path, "bytes": file.bytes }))
            .collect();
        return Ok(result);
    };
    let text = view
        .files
        .into_iter()
        .find(|file| file.path == path)
        .ok_or_else(|| ToolError::invalid("The draft has no such file."))?
        .text
        .ok_or_else(|| ToolError::invalid("This file is not text."))?;
    let (text, next) = part(&text, input.offset)?;
    result["path"] = json!(path);
    result["text"] = json!(text);
    result["nextOffset"] = json!(next);
    Ok(result)
}

#[cfg(test)]
#[path = "artifact_read_tests.rs"]
mod tests;
