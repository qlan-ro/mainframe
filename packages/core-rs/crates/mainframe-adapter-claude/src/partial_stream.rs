use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use serde_json::Value;
use tokio::sync::OnceCell;
use tracing::warn;

use mainframe_adapter_api::SessionSink;
use mainframe_types::chat::MessageContent;
use mainframe_types::content::LeafContent;

use crate::session::ClaudeSession;
const PARTIAL_MESSAGES_MIN_VERSION: (u64, u64, u64) = (1, 0, 109);
const PROMPT_SNAPSHOT_MIN_VERSION: (u64, u64, u64) = (2, 1, 267);
// The oldest version checked; 2.1.220 still skips approvals in plan mode.
const PLAN_IGNORES_BYPASS_MIN_VERSION: (u64, u64, u64) = (2, 1, 300);
const PARTIAL_EMIT_INTERVAL_MS: i64 = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PartialBlockKind {
    Text,
    Thinking,
}

#[derive(Debug, Clone)]
pub struct PartialBlock {
    pub kind: PartialBlockKind,
    pub text: String,
}
#[derive(Debug)]
pub struct PartialMessageState {
    pub api_message_id: Option<String>,
    pub block: Option<PartialBlock>,
    pub last_emit_ms: Option<i64>,
    pub emit_interval_ms: i64,
}

impl Default for PartialMessageState {
    fn default() -> Self {
        Self {
            api_message_id: None,
            block: None,
            last_emit_ms: None,
            emit_interval_ms: PARTIAL_EMIT_INTERVAL_MS,
        }
    }
}

impl PartialMessageState {
    pub fn clear(&mut self) {
        self.api_message_id = None;
        self.block = None;
        self.last_emit_ms = None;
    }
    pub(crate) fn clear_block(&mut self) {
        self.block = None;
    }
}
fn emit_due(last: Option<i64>, interval_ms: i64, now_ms: i64) -> bool {
    last.is_none_or(|last| now_ms - last >= interval_ms)
}

use mainframe_types::time::now_ms;

fn leaf_for(kind: PartialBlockKind, text: String) -> MessageContent {
    match kind {
        PartialBlockKind::Text => MessageContent::Leaf(LeafContent::Text {
            text,
            parent_tool_use_id: None,
        }),
        PartialBlockKind::Thinking => MessageContent::Leaf(LeafContent::Thinking {
            thinking: text,
            parent_tool_use_id: None,
        }),
    }
}

pub(crate) fn handle_stream_event(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    if event
        .get("parent_tool_use_id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .is_some()
    {
        return;
    }
    let Some(inner) = event.get("event") else {
        return;
    };

    let mut guard = session.state.lock_recover();
    let id = if inner.get("type").and_then(Value::as_str) == Some("message_start") {
        inner
            .get("message")
            .and_then(|m| m.get("id"))
            .and_then(Value::as_str)
            .map(str::to_string)
    } else {
        guard.partial.api_message_id.clone()
    };
    let stop = inner
        .get("delta")
        .and_then(|d| d.get("stop_reason"))
        .and_then(Value::as_str);
    let context = id.as_deref().and_then(|id| {
        guard
            .presentation
            .observe(event, Some(id), None, stop, sink)
    });
    let partial = &mut guard.partial;

    let emit = update_partial(partial, inner);

    drop(guard);
    if let Some((message_id, kind, text)) = emit {
        let content = vec![leaf_for(kind, text)];
        if let Some(context) = context {
            sink.on_message_partial_with_presentation(&message_id, content, context);
        } else {
            sink.on_message_partial(&message_id, content);
        }
    }
}
fn accumulate_delta(
    partial: &mut PartialMessageState,
    inner: &Value,
) -> Option<(String, PartialBlockKind, String)> {
    let delta = inner.get("delta")?;
    let piece = match delta.get("type").and_then(Value::as_str) {
        Some("text_delta") => delta.get("text").and_then(Value::as_str)?,
        Some("thinking_delta") => delta.get("thinking").and_then(Value::as_str)?,
        _ => return None,
    };
    let message_id = partial.api_message_id.clone()?;
    let block = partial.block.as_mut()?;
    block.text.push_str(piece);
    if block.text.is_empty() {
        return None;
    }
    let now = now_ms();
    if !emit_due(partial.last_emit_ms, partial.emit_interval_ms, now) {
        return None;
    }
    partial.last_emit_ms = Some(now);
    let block = partial.block.as_ref()?;
    Some((message_id, block.kind, block.text.clone()))
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct CliCapabilities {
    pub partial_messages: bool,
    pub prompt_snapshot: bool,
    /// Plan mode still asks when bypass was made available at launch.
    pub plan_ignores_bypass: bool,
}

type CapabilityCache = Mutex<HashMap<String, Arc<OnceCell<Option<CliCapabilities>>>>>;
static CAPABILITIES: LazyLock<CapabilityCache> = LazyLock::new(Default::default);

pub(crate) fn invalidate_cli_capabilities(executable: &str) {
    let mut cache = CAPABILITIES.lock_recover();
    cache.remove(executable);
    // The registry resolves a path, but unconfigured sessions launch by name.
    cache.remove("claude");
}

pub(crate) async fn cli_capabilities(executable: &str, resolved_path: &str) -> CliCapabilities {
    let cell = CAPABILITIES
        .lock_recover()
        .entry(executable.to_string())
        .or_insert_with(|| Arc::new(OnceCell::new()))
        .clone();
    let probed = *cell
        .get_or_init(|| probe_and_log(executable, resolved_path))
        .await;
    if probed.is_none() {
        // Callers that waited on this probe share its failure; the next one probes again.
        let mut cache = CAPABILITIES.lock_recover();
        if cache
            .get(executable)
            .is_some_and(|current| Arc::ptr_eq(current, &cell))
        {
            cache.remove(executable);
        }
    }
    probed.unwrap_or_default()
}

async fn probe_and_log(executable: &str, resolved_path: &str) -> Option<CliCapabilities> {
    match probe_version(executable, resolved_path).await {
        None => {
            warn!(
                reason = executable,
                "Claude version probe failed or timed out. Disabling --include-partial-messages, --system-prompt-snapshot and live switches to Unattended until it succeeds"
            );
            None
        }
        Some(version) if !version_at_least(&version, PARTIAL_MESSAGES_MIN_VERSION) => {
            warn!(
                reason = executable,
                version,
                "Claude version lacks --include-partial-messages and --system-prompt-snapshot support"
            );
            Some(CliCapabilities::default())
        }
        Some(version) => {
            let prompt_snapshot = version_at_least(&version, PROMPT_SNAPSHOT_MIN_VERSION);
            if !prompt_snapshot {
                warn!(
                    reason = executable,
                    version,
                    "Claude lacks --system-prompt-snapshot support. Resumes may keep earlier prompt additions"
                );
            }
            Some(CliCapabilities {
                partial_messages: true,
                prompt_snapshot,
                plan_ignores_bypass: version_at_least(&version, PLAN_IGNORES_BYPASS_MIN_VERSION),
            })
        }
    }
}

async fn probe_version(executable: &str, resolved_path: &str) -> Option<String> {
    let mut command = tokio::process::Command::new(executable);
    command.arg("--version").env("PATH", resolved_path);
    let output = mainframe_runtime::process::run_captured(command, Some(Duration::from_secs(5)))
        .await
        .ok()?;
    if !output.status.success() {
        return None;
    }
    mainframe_adapter_api::version::CliVersion::parse(&String::from_utf8_lossy(&output.stdout))
        .map(|version| version.to_string())
}

fn version_at_least(version: &str, min: (u64, u64, u64)) -> bool {
    let Some(patch) = version.split('.').nth(2) else {
        return false;
    };
    if patch.is_empty() || !patch.bytes().all(|byte| byte.is_ascii_digit()) {
        return false;
    }
    mainframe_adapter_api::version::CliVersion::parse_leading(version)
        .and_then(|parsed| parsed.components::<u64>())
        .is_some_and(|parts| parts >= min)
}

#[cfg(test)]
mod probe_tests;
#[cfg(test)]
#[path = "partial_stream_tests.rs"]
mod tests;

fn update_partial(
    partial: &mut PartialMessageState,
    inner: &Value,
) -> Option<(String, PartialBlockKind, String)> {
    match inner.get("type").and_then(Value::as_str) {
        Some("message_start") => {
            partial.clear();
            partial.api_message_id = inner
                .get("message")
                .and_then(|m| m.get("id"))
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            None
        }
        Some("content_block_start") => {
            let kind = match inner
                .get("content_block")
                .and_then(|b| b.get("type"))
                .and_then(Value::as_str)
            {
                Some("text") => Some(PartialBlockKind::Text),
                Some("thinking") => Some(PartialBlockKind::Thinking),
                _ => None,
            };
            partial.block = kind.map(|kind| PartialBlock {
                kind,
                text: String::new(),
            });
            None
        }
        Some("content_block_delta") => accumulate_delta(partial, inner),
        Some("content_block_stop") | Some("message_delta") => {
            partial.clear_block();
            None
        }
        Some("message_stop") => {
            partial.clear();
            None
        }
        _ => None,
    }
}
