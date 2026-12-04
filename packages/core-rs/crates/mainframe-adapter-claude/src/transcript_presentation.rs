use mainframe_adapter_api::SessionSink;
use mainframe_types::adapter::MessageMetadata;
use mainframe_types::sync::LockExt as _;
use mainframe_types::transcript_presentation::{
    PresentationPhase, PresentationState, PresentationTiming, PresentationUpdate,
    TranscriptPresentation,
};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

use crate::history::history_prompt_groups::ends::{self, NotifiedEnd, Work};
use crate::history::history_prompt_groups::{
    PromptIdentity, continues_prompt, notification_summary,
};
use mainframe_types::acp::extensions::TurnCompletion;

struct UserPrompt {
    identity: PromptIdentity,
    event: Option<String>,
    end: Option<TurnCompletion>,
}

/// The provider turn in progress and what its messages are stamped with.
///
/// The wake (`prompt`: the turn group and the event that woke it) and the
/// ends notifications report (`ended`) are kept apart: a notification that
/// comes while a turn runs ends work at once, under its launch, but the turn
/// goes on through its result and the notification wakes the turn after
/// (`queued`).
#[derive(Default)]
pub(crate) struct ClaudePresentation {
    epoch: Option<Epoch>,
    closed: HashSet<String>,
    blocked: Option<PresentationState>,
    prompt: Option<UserPrompt>,
    /// A notification that came while a turn ran: the wake of the turn after.
    queued: Option<UserPrompt>,
    /// What notifications that came while this turn ran said ended.
    ended: Vec<TurnCompletion>,
    /// A visible prompt was sent and its turn has not ended.
    awaiting: bool,
    /// Each background launch's work, by call (`ends::launched_work`).
    work: HashMap<String, Work>,
    /// The call each task id names, as the CLI's `task_started` said.
    tasks: HashMap<String, String>,
}
struct Epoch {
    session: String,
    context: TranscriptPresentation,
    sources: HashMap<String, Vec<String>>,
    terminal: Option<String>,
}

pub(crate) fn text<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key)?.as_str().filter(|s| !s.is_empty())
}

impl ClaudePresentation {
    pub(crate) fn observe(
        &mut self,
        event: &Value,
        api_id: Option<&str>,
        source: Option<&str>,
        stop: Option<&str>,
        sink: &dyn SessionSink,
    ) -> Option<TranscriptPresentation> {
        let (Some(session), Some(id)) = (text(event, "session_id"), api_id) else {
            self.invalidate(sink);
            return None;
        };
        if self.closed.contains(id) {
            self.invalidate(sink);
            return None;
        }
        if self.epoch.is_none() {
            self.epoch = Some(Epoch::new(session, id, self.blocked));
        }
        self.awaiting = false;
        if self.epoch.as_ref().is_some_and(|e| e.session != session) {
            self.invalidate(sink);
            return None;
        }
        let epoch = self.epoch.as_mut()?;
        if epoch.terminal.as_deref().is_some_and(|terminal| {
            terminal != id || stop.is_some_and(|reason| reason != "end_turn")
        }) {
            self.invalidate(sink);
        }
        let epoch = self.epoch.as_mut()?;
        let sources = epoch.sources.entry(id.to_string()).or_default();
        if let Some(source) = source.filter(|source| !sources.iter().any(|s| s == *source)) {
            sources.push(source.to_string());
        }
        if stop == Some("end_turn") {
            epoch.terminal = Some(id.to_string());
        }
        Some(epoch.context.clone())
    }

    pub(crate) fn stamp_prompt(&self, metadata: &mut MessageMetadata) {
        let Some(epoch) = &self.epoch else {
            return;
        };
        let wake = self.prompt.as_ref();
        if let Some(prompt) = wake {
            metadata.hidden_prompt_event.clone_from(&prompt.event);
            metadata.turn_group = Some(prompt.identity.group_key(&epoch.session));
        }
        let woke = wake.and_then(|prompt| prompt.end.clone());
        metadata.ended_tasks = ends::once_each(woke.into_iter().chain(self.ended.iter().cloned()));
    }

    /// A turn is in progress: its output has begun, or its visible prompt was sent.
    fn in_turn(&self) -> bool {
        self.epoch.is_some() || self.awaiting
    }

    /// The CLI started `task` for `call` (`task_started`): its notifications may name only the task.
    pub(crate) fn task_started(&mut self, task: &str, call: &str) {
        self.tasks.insert(task.to_string(), call.to_string());
    }

    /// Remember the background launches among an assistant message's blocks.
    pub(crate) fn observe_launches(&mut self, blocks: &[Value]) {
        self.work
            .extend(blocks.iter().filter_map(ends::launched_work));
    }

    pub(crate) fn invalidate(&mut self, sink: &dyn SessionSink) {
        if self.blocked != Some(PresentationState::Cancelled) {
            self.close(PresentationState::Invalid, sink);
        }
    }

    pub(crate) fn cancel(&mut self, sink: &dyn SessionSink) {
        if self.in_turn() {
            self.close(PresentationState::Cancelled, sink);
        }
    }

    fn close(&mut self, state: PresentationState, sink: &dyn SessionSink) {
        self.blocked = Some(state);
        if self.epoch.is_none() {
            self.prompt = None;
        }
        if let Some(epoch) = &mut self.epoch {
            epoch.context.state = state;
            sink.on_presentation_update(PresentationUpdate {
                presentation: epoch.context.clone(),
                source_message_ids: None,
            });
        }
    }

    pub(crate) fn finish(&mut self, event: &Value, sink: &dyn SessionSink) {
        // A notification that came while the turn ran wakes the next one.
        self.prompt = self.queued.take();
        self.ended.clear();
        self.awaiting = false;
        let Some(mut epoch) = self.epoch.take() else {
            self.blocked = None;
            return;
        };
        self.closed.extend(epoch.sources.keys().cloned());
        let success = text(event, "session_id") == Some(epoch.session.as_str())
            && text(event, "subtype") == Some("success")
            && event.get("is_error").and_then(Value::as_bool) == Some(false)
            && epoch.context.state == PresentationState::Running;
        let final_sources = epoch.terminal.as_ref().and_then(|id| epoch.sources.get(id));
        epoch.context.state = if epoch.context.state == PresentationState::Cancelled {
            PresentationState::Cancelled
        } else if success && final_sources.is_some_and(|s| !s.is_empty()) {
            PresentationState::Completed
        } else {
            PresentationState::Invalid
        };
        if epoch.context.state == PresentationState::Completed {
            epoch.context.timing = event
                .get("duration_ms")
                .and_then(Value::as_u64)
                .filter(|ms| *ms <= 9_007_199_254_740_991)
                .map(|duration| PresentationTiming {
                    started_at_ms: None,
                    completed_at_ms: None,
                    duration_ms: Some(duration),
                });
        }
        sink.on_presentation_update(PresentationUpdate {
            presentation: epoch.context.clone(),
            source_message_ids: None,
        });
        if epoch.context.state == PresentationState::Completed {
            epoch.context.phase = Some(PresentationPhase::FinalAnswer);
            epoch.context.final_eligible = true;
            sink.on_presentation_update(PresentationUpdate {
                presentation: epoch.context,
                source_message_ids: final_sources.cloned(),
            });
        }
        self.blocked = None;
    }
}

impl Epoch {
    fn new(session: &str, id: &str, blocked: Option<PresentationState>) -> Self {
        Self {
            session: session.to_string(),
            sources: HashMap::new(),
            terminal: None,
            context: TranscriptPresentation {
                version: 1,
                provider: "claude".to_string(),
                turn_id: serde_json::json!([session, id]).to_string(),
                parent_tool_use_id: None,
                phase: Some(PresentationPhase::Work),
                state: blocked.unwrap_or(PresentationState::Running),
                final_eligible: false,
                timing: None,
            },
        }
    }
}

pub(crate) fn observe_user(
    session: &crate::session::ClaudeSession,
    event: &Value,
    sink: &dyn SessionSink,
) {
    if text(event, "parent_tool_use_id").is_some() {
        return;
    }
    let continuation = continues_prompt(event);
    let replay = ["isReplay", "is_replay"]
        .iter()
        .any(|key| event.get(key).and_then(Value::as_bool) == Some(true));
    let mut state = session.state.lock_recover();
    let summary = notification_summary(event);
    let end = if replay {
        None
    } else {
        ends::notified_end(event).and_then(|end| live_end(&state, &end))
    };
    if !continuation && !replay && summary.is_some() && state.presentation.in_turn() {
        let presentation = &mut state.presentation;
        presentation.ended.extend(end.clone());
        presentation.queued = PromptIdentity::from_entry(event, true).map(|identity| UserPrompt {
            identity,
            event: summary,
            end,
        });
        return;
    }
    if replay || (!continuation && state.presentation.epoch.is_some()) {
        state.presentation.invalidate(sink);
    }
    if !continuation {
        state.presentation.awaiting |= summary.is_none() && visible_prompt(event);
        state.presentation.prompt =
            PromptIdentity::from_entry(event, summary.is_some()).map(|identity| UserPrompt {
                identity,
                event: summary.filter(|_| !replay),
                end,
            });
    }
}

/// A prompt the viewer sent: not a resume, a compaction summary or other
/// synthetic input.
fn visible_prompt(event: &Value) -> bool {
    ![
        "isMeta",
        "is_meta",
        "isSynthetic",
        "is_synthetic",
        "isCompactSummary",
    ]
    .iter()
    .any(|key| event.get(key).and_then(Value::as_bool) == Some(true))
}

/// A notification's end on its launching call: a task id resolves through
/// the CLI's `task_started`, kept for the session's life (the task's own entry
/// goes when the task ends, which can be before the notification comes).
fn live_end(
    state: &crate::session::ClaudeSessionState,
    end: &NotifiedEnd,
) -> Option<TurnCompletion> {
    let presentation = &state.presentation;
    end.resolve(
        |task| presentation.tasks.get(task).cloned(),
        &presentation.work,
    )
}
