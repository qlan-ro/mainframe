//! Limits and the privilege ceiling. The numbers are first guesses (spec "Open
//! questions") kept in one place so tuning them is a one-line change.

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use mainframe_types::settings::ExecutionMode;
use mainframe_types::sync::LockExt as _;

use crate::errors::{ErrorCode, ToolError};

/// Longest `created_by_chat_id` chain a chat may start new chats from.
pub const MAX_DEPTH: usize = 3;
pub const MAX_ACTIVE_TASKS_PER_TREE: usize = 8;
pub const MAX_ACTIVE_TASKS_PER_PARENT: usize = 4;
pub const CREATION_LIMIT: usize = 20;
pub const CREATION_WINDOW: Duration = Duration::from_secs(600);
pub const MAX_CONCURRENT_WAITS: usize = 4;
pub const DEFAULT_WAIT_MS: u64 = 600_000;
pub const MAX_WAIT_MS: u64 = 3_600_000;
pub const MIN_WAIT_MS: u64 = 1_000;
/// The longest any single blocking tool call (`chat_wait`, `task_status`
/// `waitMs`, `delegate_task` `mode: "wait"`) actually holds its HTTP request
/// open for, regardless of the caller's requested timeout. Both adapters are
/// configured to raise their own per-tool-call timeout to 3 900 000 ms (see
/// `orchestration_args.rs` in each adapter crate), but that relies on the
/// raised value actually taking effect end to end — unverified live (spec
/// Gate 0), and silently lost if a user's own MCP server is also named
/// `mainframe` and wins the name collision. Both clients' *un-configured*
/// default is 60 s (Claude's own fallback, and Codex's `tool_timeout_sec`
/// default), so this cap stays safely under that floor instead of trusting
/// the raised value. A call that hits this cap before the caller's own
/// requested timeout elapses returns a non-final, resumable result instead
/// of the HTTP request staying open: `chat_wait` reports `stillWaiting:
/// true` with `waitTimedOut: false`; the task tools' existing
/// `waitReturned: "timeout"` already has that meaning (the task is not
/// cancelled and can be waited on again).
pub const MAX_SINGLE_WAIT_MS: u64 = 45_000;
pub const READ_MAX_ITEMS: usize = 100;
pub const READ_MAX_CHARS: usize = 8_000;
pub const READ_MIN_CHARS: usize = 200;
pub const READ_DEFAULT_ITEMS: usize = 20;
pub const READ_DEFAULT_CHARS: usize = 2_000;
/// Bigger results are moved to a file by Claude, which the model then has to
/// read back; staying under keeps a result inline.
pub const RESULT_BUDGET_BYTES: usize = 20_000;
pub const SUMMARY_CAP: usize = 16_000;
pub const LAST_TEXT_CAP: usize = 4_000;
pub const ERROR_MESSAGE_CAP: usize = 1_000;
pub const TEXT_MAX: usize = 100_000;
pub const TITLE_MAX: usize = 200;
pub const REASON_MAX: usize = 500;

/// How long one `credential_request` waits for an approval. The request that
/// follows it has to fit under the same 60 s floor.
pub const MAX_APPROVAL_WAIT_MS: u64 = 20_000;
/// The deadline of a request with a stored credential, answer included.
pub const CREDENTIAL_REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

#[must_use]
pub fn wait_slice(requested_ms: u64) -> (Duration, u64) {
    slice_of(requested_ms, MAX_SINGLE_WAIT_MS)
}

/// The part of `requested_ms` one call waits, and the rest. Keeps any
/// remainder large enough to pass back as the next timeout.
#[must_use]
pub(crate) fn slice_of(requested_ms: u64, longest_ms: u64) -> (Duration, u64) {
    if requested_ms <= longest_ms {
        return (Duration::from_millis(requested_ms), 0);
    }
    let remaining_ms = (requested_ms - longest_ms).max(MIN_WAIT_MS);
    (
        Duration::from_millis(requested_ms - remaining_ms),
        remaining_ms,
    )
}

/// `default 0 < acceptEdits 1 < auto 2 < yolo 3`. This is the mode's label
/// rank, not its real-world privilege: use [`effective_mode_rank`] for the
/// ceiling, which is adapter-aware.
#[must_use]
pub(crate) fn mode_rank(mode: ExecutionMode) -> u8 {
    match mode {
        ExecutionMode::Default => 0,
        ExecutionMode::AcceptEdits => 1,
        ExecutionMode::Auto => 2,
        ExecutionMode::Yolo => 3,
    }
}

/// The mode's real privilege on `adapter_id`, for the ceiling: a label does not
/// carry the same privilege on every provider. Codex `default` (approval
/// `on-request`, sandbox `read-only`; see `permission_mode_policy` in
/// `mainframe-adapter-codex`) asks before anything that writes or needs the
/// network, like Claude's `default`: rank 0. Codex `acceptEdits` and `auto` both
/// edit the workspace unprompted (sandbox `workspace-write`), like Claude's
/// `acceptEdits`: rank 1. Codex `yolo` has no sandbox and no prompts: rank 3.
#[must_use]
pub(crate) fn effective_mode_rank(adapter_id: &str, mode: ExecutionMode) -> u8 {
    if adapter_id == "codex" {
        match mode {
            ExecutionMode::Default => 0,
            ExecutionMode::AcceptEdits | ExecutionMode::Auto => 1,
            ExecutionMode::Yolo => 3,
        }
    } else {
        mode_rank(mode)
    }
}

/// A one-line, human-readable meaning of `mode` on `adapter_id`, for
/// `capabilities` — a static string table, cheap to report alongside the
/// rank, not a live probe. Codex's values restate `permission_mode_policy`'s
/// approval/sandbox pair in plain language; Claude's restate its CLI's own
/// documented mode behavior (`docs/research/adapters/claude/PERMISSIONS.md`).
#[must_use]
pub(crate) fn mode_meaning(adapter_id: &str, mode: ExecutionMode) -> &'static str {
    if adapter_id == "codex" {
        match mode {
            ExecutionMode::Default => {
                "asks before writes and network; reads run free in the read-only sandbox"
            }
            ExecutionMode::AcceptEdits | ExecutionMode::Auto => {
                "edits the workspace without asking; network still asks"
            }
            ExecutionMode::Yolo => "no sandbox, no prompts",
        }
    } else if adapter_id == "agy" {
        match mode {
            ExecutionMode::Default => "uses Antigravity's default permissions",
            ExecutionMode::AcceptEdits => "uses Antigravity's Auto-Edits permissions",
            ExecutionMode::Auto => {
                "uses Antigravity's Auto mode, which can still ask for tool approval"
            }
            ExecutionMode::Yolo => {
                "approves tool requests with an allow option outside plan mode. Questions still go to the user"
            }
        }
    } else if adapter_id == "grok" {
        match mode {
            ExecutionMode::Default | ExecutionMode::Auto => {
                "asks for whatever Grok wants approved: edits, most commands and tools"
            }
            ExecutionMode::AcceptEdits => {
                "edits files in the project without asking. Commands and tools still ask"
            }
            ExecutionMode::Yolo => {
                "approves every tool request outside plan mode. Questions still go to the user"
            }
        }
    } else {
        match mode {
            ExecutionMode::Default => "asks before edits, commands, and network",
            ExecutionMode::AcceptEdits => {
                "edits files and a fixed set of safe commands without asking; \
                 everything else still asks"
            }
            ExecutionMode::Auto => "edits, commands, and network run without asking",
            ExecutionMode::Yolo => {
                "no prompts; still blocked by deny rules and a few safety checks"
            }
        }
    }
}

/// Whether `mode`'s label is one `adapter_auto_mode` (the adapter's
/// `AdapterCapabilities::auto_mode`, carried on `ports::AdapterView`) would
/// actually let the chat select: every label but `auto` always is: `auto`
/// needs the adapter's own distinct auto mode, which Codex does not have
/// (`auto_mode: false`) even though its `effective_mode_rank` for `auto`
/// happens to equal `default`/`acceptEdits`'s — a rank match is not the
/// same as the label being valid on that adapter.
#[must_use]
pub(crate) fn mode_label_supported(mode: ExecutionMode, adapter_auto_mode: bool) -> bool {
    mode != ExecutionMode::Auto || adapter_auto_mode
}

/// A caller's privileges: its adapter, permission mode, and whether it is in
/// plan mode. The adapter travels with the mode because the mode alone does
/// not say how privileged it really is (see [`effective_mode_rank`]).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Privileges {
    pub adapter_id: String,
    pub mode: ExecutionMode,
    pub plan: bool,
}

/// Whether a chat on `target_adapter_id` takes a caller out of its sandbox. Every Codex mode but
/// `yolo` has one, and no other provider runs inside it.
pub(crate) fn leaves_sandbox(caller: &Privileges, target_adapter_id: &str) -> bool {
    let sandboxed = caller.adapter_id == "codex" && caller.mode != ExecutionMode::Yolo;
    sandboxed && target_adapter_id != "codex"
}

pub(crate) fn check_sandbox(caller: &Privileges, target_adapter_id: &str) -> Result<(), ToolError> {
    if leaves_sandbox(caller, target_adapter_id) {
        return Err(ToolError::new(
            ErrorCode::PermissionModeEscalationDenied,
            "Only Codex chats run in this chat's sandbox. Use one, or ask the user to do it.",
        ));
    }
    Ok(())
}

/// A target (a new chat, or a chat the caller drives) may never hold more
/// privilege than the caller: no higher [`effective_mode_rank`], no way out of
/// its sandbox, and only plan-mode chats for a plan-mode caller.
pub fn check_ceiling(caller: &Privileges, target: &Privileges) -> Result<(), ToolError> {
    check_sandbox(caller, &target.adapter_id)?;
    let caller_rank = effective_mode_rank(&caller.adapter_id, caller.mode);
    let target_rank = effective_mode_rank(&target.adapter_id, target.mode);
    if target_rank > caller_rank {
        return Err(ToolError::new(
            ErrorCode::PermissionModeEscalationDenied,
            "The target's permission mode is higher than the caller's.",
        ));
    }
    if caller.plan && !target.plan {
        return Err(ToolError::new(
            ErrorCode::PlanModeEscalationDenied,
            "A plan-mode caller may only create or drive plan-mode chats.",
        ));
    }
    Ok(())
}

/// Time source, injectable so the sliding window is testable without sleeping.
pub trait Clock: Send + Sync {
    fn now(&self) -> Instant;
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now(&self) -> Instant {
        Instant::now()
    }
}

/// Chat creations per caller chat in a sliding window.
pub struct CreationLimiter {
    clock: Box<dyn Clock>,
    events: Mutex<HashMap<String, VecDeque<Instant>>>,
}

impl CreationLimiter {
    #[must_use]
    pub fn new(clock: Box<dyn Clock>) -> Self {
        Self {
            clock,
            events: Mutex::new(HashMap::new()),
        }
    }

    /// Creations `chat_id` may still make in the current window.
    pub fn remaining(&self, chat_id: &str) -> usize {
        let now = self.clock.now();
        let mut events = self.events.lock_recover();
        let used = events
            .get_mut(chat_id)
            .map_or(0, |window| prune(window, now));
        CREATION_LIMIT.saturating_sub(used)
    }

    /// Records one creation, or refuses it when the window is full.
    pub(crate) fn try_acquire(&self, chat_id: &str) -> Result<(), ToolError> {
        let now = self.clock.now();
        let mut events = self.events.lock_recover();
        // Chats that stopped creating would otherwise keep an entry forever.
        events.retain(|_, window| prune(window, now) > 0);
        let window = events.entry(chat_id.to_string()).or_default();
        if window.len() >= CREATION_LIMIT {
            return Err(ToolError::new(
                ErrorCode::RateLimited,
                format!(
                    "At most {CREATION_LIMIT} chats may be created per caller in {} minutes.",
                    CREATION_WINDOW.as_secs() / 60
                ),
            ));
        }
        window.push_back(now);
        Ok(())
    }
}

fn prune(window: &mut VecDeque<Instant>, now: Instant) -> usize {
    while window
        .front()
        .is_some_and(|t| now.saturating_duration_since(*t) >= CREATION_WINDOW)
    {
        window.pop_front();
    }
    window.len()
}

#[cfg(test)]
#[path = "policy_tests.rs"]
mod tests;
