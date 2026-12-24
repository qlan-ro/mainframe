//! Files.append / files.write / files.read. Append/write have no
//! outputs; read exposes `content` only (text, or trimmed non-empty lines with
//! `outputAs: "lines"`).

use mainframe_types::BoxFuture;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::domain::OutputAs;
use crate::tokens::TokenValue;

use super::manifest::{
    ActionAuth, ActionField, ActionGroup, ActionManifest, ActionMeta, ActionOutput,
    ActionOutputType, ActionParam,
};
use super::{Action, ActionCtx, ActionError, ActionOutputs, file_paths, parse_input};

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct WriteInput {
    path: String,
    content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReadInput {
    path: String,
    #[serde(default)]
    output_as: Option<OutputAs>,
}

pub struct FilesAppendAction;
pub struct FilesWriteAction;
pub struct FilesReadAction;

/// The manifest, readable without building the action (see
/// `actions::known_manifest`).
pub(crate) fn append_manifest() -> ActionManifest {
    write_manifest("files.append", "Append to file", false)
}

impl Action for FilesAppendAction {
    fn manifest(&self) -> ActionManifest {
        append_manifest()
    }

    fn execute<'a>(
        &'a self,
        params: &'a Value,
        ctx: &'a ActionCtx,
    ) -> BoxFuture<'a, Result<ActionOutputs, ActionError>> {
        Box::pin(async move {
            let input: WriteInput = parse_input("files.append", params)?;
            let resolved = file_paths::target(&input.path, &ctx.files)
                .await
                .map_err(|err| io_error("files.append", &input.path, &err))?;
            ensure_parent_dir(&resolved)
                .await
                .map_err(|err| io_error("files.append", &input.path, &err))?;
            let mut options = tokio::fs::OpenOptions::new();
            options.append(true).create(true);
            let file = options
                .open(&resolved)
                .await
                .map_err(|err| io_error("files.append", &input.path, &err))?;
            append_all(file, input.content.as_bytes())
                .await
                .map_err(|err| io_error("files.append", &input.path, &err))?;
            Ok(ActionOutputs::new())
        })
    }
}

/// The manifest, readable without building the action (see
/// `actions::known_manifest`).
pub(crate) fn overwrite_manifest() -> ActionManifest {
    // Truncating write is restart-safe (idempotent: true) — blindly
    // re-running converges on the same file body.
    write_manifest("files.write", "Write file (overwrite)", true)
}

impl Action for FilesWriteAction {
    fn manifest(&self) -> ActionManifest {
        overwrite_manifest()
    }

    fn execute<'a>(
        &'a self,
        params: &'a Value,
        ctx: &'a ActionCtx,
    ) -> BoxFuture<'a, Result<ActionOutputs, ActionError>> {
        Box::pin(async move {
            let input: WriteInput = parse_input("files.write", params)?;
            let resolved = file_paths::target(&input.path, &ctx.files)
                .await
                .map_err(|err| io_error("files.write", &input.path, &err))?;
            ensure_parent_dir(&resolved)
                .await
                .map_err(|err| io_error("files.write", &input.path, &err))?;
            tokio::fs::write(&resolved, input.content.as_bytes())
                .await
                .map_err(|err| io_error("files.write", &input.path, &err))?;
            Ok(ActionOutputs::new())
        })
    }
}

/// The manifest, readable without building the action (see
/// `actions::known_manifest`).
pub(crate) fn read_manifest() -> ActionManifest {
    ActionManifest::new(
        ActionMeta {
            id: "files.read",
            title: "Read file",
            group: ActionGroup::Builtin,
            auth: ActionAuth::None,
            credential_label_hint: None,
            outputs: vec![ActionOutput::new("content", ActionOutputType::Text)],
            idempotent: true,
        },
        vec![
            ActionParam::field(
                ActionField::chip("path", "File").placeholder("~/notes/log.md"),
                json!({"type": "string"}),
            )
            .required(),
            ActionParam::hidden(
                "outputAs",
                json!({"type": "string", "enum": ["text", "lines"]}),
            ),
        ],
        Value::Bool(false),
    )
}

impl Action for FilesReadAction {
    fn manifest(&self) -> ActionManifest {
        read_manifest()
    }

    fn execute<'a>(
        &'a self,
        params: &'a Value,
        ctx: &'a ActionCtx,
    ) -> BoxFuture<'a, Result<ActionOutputs, ActionError>> {
        Box::pin(async move {
            let input: ReadInput = parse_input("files.read", params)?;
            let resolved = file_paths::target(&input.path, &ctx.files)
                .await
                .map_err(|err| io_error("files.read", &input.path, &err))?;
            let raw = tokio::fs::read_to_string(&resolved)
                .await
                .map_err(|err| io_error("files.read", &input.path, &err))?;
            let content = match input.output_as {
                Some(OutputAs::Lines) => TokenValue::List(
                    raw.split('\n')
                        .map(str::trim)
                        .filter(|line| !line.is_empty())
                        .map(|line| TokenValue::Text(line.to_string()))
                        .collect(),
                ),
                _ => TokenValue::Text(raw),
            };
            let mut outputs = ActionOutputs::new();
            outputs.insert("content".to_string(), content);
            Ok(outputs)
        })
    }
}

async fn ensure_parent_dir(path: &std::path::Path) -> std::io::Result<()> {
    match path.parent() {
        Some(parent) => tokio::fs::create_dir_all(parent).await,
        None => Ok(()),
    }
}

async fn append_all(mut file: tokio::fs::File, bytes: &[u8]) -> std::io::Result<()> {
    use tokio::io::AsyncWriteExt;
    file.write_all(bytes).await?;
    file.flush().await
}

fn io_error(action_id: &str, path: &str, err: &std::io::Error) -> ActionError {
    ActionError(format!("{action_id} failed for '{path}': {err}"))
}

fn write_manifest(id: &'static str, title: &'static str, idempotent: bool) -> ActionManifest {
    ActionManifest::new(
        ActionMeta {
            id,
            title,
            group: ActionGroup::Builtin,
            auth: ActionAuth::None,
            credential_label_hint: None,
            outputs: vec![],
            idempotent,
        },
        vec![
            ActionParam::field(
                ActionField::chip("path", "File").placeholder("~/notes/log.md"),
                json!({"type": "string"}),
            )
            .required(),
            ActionParam::field(
                ActionField::chiparea("content", "Text"),
                json!({"type": "string"}),
            )
            .required(),
        ],
        Value::Bool(false),
    )
}
