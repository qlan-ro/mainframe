use mainframe_adapter_api::SessionSink;
use mainframe_types::adapter::MessageMetadata;
use mainframe_types::sync::LockExt as _;
use mainframe_types::transcript_presentation::{
    PresentationPhase, PresentationState, PresentationTiming, PresentationUpdate,
    TranscriptPresentation,
};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

use crate::history::history_prompt_groups::{
    PromptIdentity, continues_prompt, notification_summary, notification_task,
};

struct UserPrompt {
    identity: PromptIdentity,
    event: Option<String>,
    task: Option<mainframe_types::adapter::HiddenPromptTask>,
}

#[derive(Default)]
pub(crate) struct ClaudePresentation {
    epoch: Option<Epoch>,
    closed: HashSet<String>,
    blocked: bool,
    prompt: Option<UserPrompt>,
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
        if let (Some(epoch), Some(prompt)) = (&self.epoch, &self.prompt) {
            metadata.hidden_prompt_event.clone_from(&prompt.event);
            metadata.hidden_prompt_task.clone_from(&prompt.task);
            metadata.turn_group = Some(prompt.identity.group_key(&epoch.session));
        }
    }

    pub(crate) fn invalidate(&mut self, sink: &dyn SessionSink) {
        self.blocked = true;
        if self.epoch.is_none() {
            self.prompt = None;
        }
        if let Some(epoch) = &mut self.epoch {
            epoch.context.state = PresentationState::Invalid;
            sink.on_presentation_update(PresentationUpdate {
                presentation: epoch.context.clone(),
                source_message_ids: None,
            });
        }
    }

    pub(crate) fn finish(&mut self, event: &Value, sink: &dyn SessionSink) {
        self.prompt = None;
        let Some(mut epoch) = self.epoch.take() else {
            self.blocked = false;
            return;
        };
        self.closed.extend(epoch.sources.keys().cloned());
        let success = text(event, "session_id") == Some(epoch.session.as_str())
            && text(event, "subtype") == Some("success")
            && event.get("is_error").and_then(Value::as_bool) == Some(false)
            && epoch.context.state != PresentationState::Invalid;
        let final_sources = epoch.terminal.as_ref().and_then(|id| epoch.sources.get(id));
        epoch.context.state = if success && final_sources.is_some_and(|s| !s.is_empty()) {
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
        self.blocked = false;
    }
}

impl Epoch {
    fn new(session: &str, id: &str, invalid: bool) -> Self {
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
                state: if invalid {
                    PresentationState::Invalid
                } else {
                    PresentationState::Running
                },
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
    if replay || (!continuation && state.presentation.epoch.is_some()) {
        state.presentation.invalidate(sink);
    }
    if !continuation {
        let summary = notification_summary(event);
        let task = notification_task(event).filter(|_| !replay);
        state.presentation.prompt =
            PromptIdentity::from_entry(event, summary.is_some()).map(|identity| UserPrompt {
                identity,
                event: summary.filter(|_| !replay),
                task,
            });
    }
}
