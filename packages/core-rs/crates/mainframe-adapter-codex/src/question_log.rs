//! The live half of `question_record`: when Codex asks, draw the
//! `AskUserQuestion` call in its turn after the item it followed; when the
//! viewer answers, keep the record and draw the result. History draws the
//! same pair from the kept record, under the same ids and turn.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use mainframe_adapter_api::SessionSink;
use mainframe_types::sync::LockExt as _;
use serde_json::Value;

use crate::event_mapper::presentation_for_item;
use crate::item_types::ThreadItem;
use crate::presentation_sink::PresentationSink;
use crate::question_record::{self, QuestionItem};
use crate::session_state::CodexSessionState;

/// A question as `requestUserInput` delivered it.
pub(crate) struct AskedQuestion {
    pub id: String,
    pub thread_id: Option<String>,
    pub turn_id: Option<String>,
    pub questions: Value,
}

/// Note the parent thread's last started item, the anchor of a question
/// asked next.
pub(crate) fn observe(method: &str, params: &Value, state: &mut CodexSessionState) {
    if method != "item/started" {
        return;
    }
    let thread = params.get("threadId").and_then(Value::as_str);
    if thread.is_some() && thread != state.thread_id.as_deref() {
        return;
    }
    let turn = params.get("turnId").and_then(Value::as_str);
    let item = params.pointer("/item/id").and_then(Value::as_str);
    if let (Some(turn), Some(item)) = (turn, item) {
        state.last_started_item = Some((turn.to_owned(), item.to_owned()));
    }
}

pub(crate) struct QuestionLog {
    state: Arc<Mutex<CodexSessionState>>,
    sink: Arc<Mutex<Arc<dyn SessionSink>>>,
    root: Option<PathBuf>,
    open: Mutex<HashMap<String, (String, QuestionItem)>>,
}

impl QuestionLog {
    pub(crate) fn new(
        state: Arc<Mutex<CodexSessionState>>,
        sink: Arc<Mutex<Arc<dyn SessionSink>>>,
        root: Option<PathBuf>,
    ) -> Self {
        Self {
            state,
            sink,
            root,
            open: Mutex::default(),
        }
    }

    /// Draw the call. A question from a sub-agent's thread is not recorded:
    /// its card's history is rebuilt from the child thread, not this one.
    pub(crate) fn asked(&self, asked: AskedQuestion) {
        let mut state = self.state.lock_recover();
        let Some(thread) = state.thread_id.clone() else {
            return;
        };
        if asked.thread_id.as_ref().is_some_and(|t| *t != thread) {
            return;
        }
        let Some(turn) = asked.turn_id.or_else(|| state.current_turn_id.clone()) else {
            return;
        };
        let after_item_id = state
            .last_started_item
            .as_ref()
            .filter(|(at, _)| *at == turn)
            .map(|(_, item)| item.clone());
        let item = QuestionItem {
            id: asked.id,
            turn_id: turn,
            after_item_id,
            questions: asked.questions,
            answers: None,
        };
        let sink = self.turn_sink(&thread, &item, false, &mut state);
        item.emit_call(&sink);
        self.open
            .lock_recover()
            .insert(item.id.clone(), (thread, item));
    }

    /// Keep the record and draw the result; `answers` is `None` when the
    /// viewer answered nothing.
    pub(crate) fn answered(&self, id: &str, answers: Option<Value>) {
        let Some((thread, mut item)) = self.open.lock_recover().remove(id) else {
            return;
        };
        item.answers = answers;
        match &self.root {
            Some(root) => {
                if let Err(error) = question_record::save(root, &item) {
                    tracing::warn!(%error, question = id, "codex question record not kept");
                }
            }
            None => tracing::warn!(
                question = id,
                "no data directory for the codex question record"
            ),
        }
        let mut state = self.state.lock_recover();
        let sink = self.turn_sink(&thread, &item, true, &mut state);
        item.emit_result(&sink);
    }

    /// A withdrawn question draws nothing more and keeps no record.
    pub(crate) fn withdrawn(&self, id: &str) {
        self.open.lock_recover().remove(id);
    }

    fn turn_sink(
        &self,
        thread: &str,
        item: &QuestionItem,
        completed: bool,
        state: &mut CodexSessionState,
    ) -> Arc<dyn SessionSink> {
        let sink = self.sink.lock_recover().clone();
        let value = serde_json::to_value(ThreadItem::MainframeQuestion(item.clone()))
            .unwrap_or(Value::Null);
        match presentation_for_item(
            Some(thread),
            Some(&item.turn_id),
            &value,
            completed,
            sink.as_ref(),
            state,
        ) {
            Some((presentation, _)) => PresentationSink::wrap(sink, presentation),
            None => sink,
        }
    }
}
