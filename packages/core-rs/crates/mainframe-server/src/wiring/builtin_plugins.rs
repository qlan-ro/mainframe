//! Built-in adapter manifests appear in /api/plugins. Bootstrap registers the adapters.

use std::path::Path;

use axum::Router;
use mainframe_plugins::{PluginError, PluginManager};
use mainframe_types::plugin::PluginManifest;

/// `src/plugins/builtin/claude/manifest.json`.
const CLAUDE_MANIFEST: &str = r#"{
  "id": "claude",
  "name": "Claude Code",
  "version": "1.0.0",
  "description": "Claude Code adapter — built-in",
  "capabilities": ["adapters", "process:exec"],
  "adapter": {
    "binaryName": "claude",
    "displayName": "Claude Code"
  },
  "commands": [
    { "name": "clear", "description": "Clear conversation history" },
    { "name": "compact", "description": "Compress context to save tokens" }
  ]
}"#;

/// `src/plugins/builtin/codex/manifest.json`.
const CODEX_MANIFEST: &str = r#"{
  "id": "codex",
  "name": "Codex",
  "version": "1.0.0",
  "description": "OpenAI Codex adapter via app-server protocol",
  "capabilities": ["adapters", "process:exec"],
  "adapter": {
    "binaryName": "codex",
    "displayName": "Codex"
  }
}"#;

const ANTIGRAVITY_MANIFEST: &str = r#"{
  "id": "agy",
  "name": "Google Antigravity",
  "version": "1.0.0",
  "description": "Google models available through the Antigravity CLI",
  "capabilities": ["adapters", "process:exec"],
  "adapter": {
    "binaryName": "agy",
    "displayName": "Google Antigravity"
  }
}"#;

const GROK_MANIFEST: &str = r#"{
  "id": "grok",
  "name": "Grok",
  "version": "1.0.0",
  "description": "xAI's Grok models through the Grok Build CLI",
  "capabilities": ["adapters", "process:exec"],
  "adapter": {
    "binaryName": "grok",
    "displayName": "Grok"
  }
}"#;

/// `src/plugins/builtin/todos/manifest.json`.
const TODOS_MANIFEST: &str = r#"{
  "id": "todos",
  "name": "TODO Kanban",
  "version": "1.0.0",
  "description": "GitHub-style kanban board for tracking tasks",
  "author": "Mainframe Team",
  "capabilities": ["storage", "chat:create", "ui:panels", "ui:notifications", "http:outbound"],
  "ui": {
    "zone": "fullview",
    "label": "Tasks",
    "icon": "square-check"
  }
}"#;

/// Loading an id twice is a no-op.
pub(crate) async fn load_builtin_plugins(
    plugin_manager: &PluginManager,
    data_dir: &Path,
) -> Result<(), PluginError> {
    let plugins_dir = data_dir.join("plugins");

    for raw in [
        CLAUDE_MANIFEST,
        CODEX_MANIFEST,
        ANTIGRAVITY_MANIFEST,
        GROK_MANIFEST,
    ] {
        let manifest: PluginManifest = serde_json::from_str(raw)?;
        let dir = plugins_dir.join(&manifest.id);
        plugin_manager
            .load_builtin(manifest, dir, noop_activate)
            .await?;
    }

    let todos_dir = plugins_dir.join("todos");
    tokio::fs::create_dir_all(&todos_dir).await?;
    let todos: PluginManifest = serde_json::from_str(TODOS_MANIFEST)?;
    plugin_manager
        .load_builtin(todos, todos_dir, mainframe_plugins::todos::activate)
        .await?;

    Ok(())
}

async fn noop_activate(
    _ctx: std::sync::Arc<mainframe_plugins::PluginContext>,
) -> Result<Router<()>, PluginError> {
    Ok(Router::new())
}
