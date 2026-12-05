use crate::message_parsing::ParsedCommand;
use mainframe_types::display::AskUserQuestionAnswer;
use serde_json::Value;
use std::collections::HashMap;

pub trait ToolResultDecoders: Send + Sync {
    fn prepare(&self, _messages: &[mainframe_types::chat::ChatMessage], _rewind: Option<usize>) {}
    fn for_message(
        &self,
        _message: &mainframe_types::chat::ChatMessage,
    ) -> Option<std::sync::Arc<dyn ToolResultDecoders>> {
        None
    }

    fn ask_user_question(
        &self,
        _content: &str,
        _input: Option<&HashMap<String, Value>>,
        _result: Option<&Value>,
    ) -> Option<Vec<AskUserQuestionAnswer>> {
        None
    }
    fn strip_command_tags(&self, text: &str) -> String {
        text.to_string()
    }
    fn parse_command(&self, _text: &str) -> Option<ParsedCommand> {
        None
    }
}

pub struct NoopDecoders;
impl ToolResultDecoders for NoopDecoders {}

pub struct MainframeDecoders;
impl ToolResultDecoders for MainframeDecoders {
    fn ask_user_question(
        &self,
        content: &str,
        input: Option<&HashMap<String, Value>>,
        result: Option<&Value>,
    ) -> Option<Vec<AskUserQuestionAnswer>> {
        if result
            .and_then(|value| value.get("questionReplyOrigin"))
            .and_then(Value::as_str)
            .is_some_and(|origin| matches!(origin, "synthetic" | "unverified"))
        {
            return Some(Vec::new());
        }
        let questions = crate::display_helpers::extract_known_questions(input);
        let answers = result
            .and_then(|value| value.get("answers")?.as_object())
            .or_else(|| input?.get("answers")?.as_object());
        if let Some(answers) = answers {
            use crate::parse_ask_user_question::structured_answers;
            let known = questions.as_deref().unwrap_or_default();
            let mut decoded = structured_answers(answers, known);
            if let Some(reply) = result.and_then(|value| value.get("originalReply")?.as_str()) {
                let legacy = input
                    .and_then(|input| input.get("answers")?.as_object())
                    .map_or_else(
                        || {
                            crate::parse_ask_user_question::parse_ask_user_question_result(
                                reply,
                                questions.as_deref(),
                            )
                        },
                        |answers| structured_answers(answers, known),
                    );
                keep_reply_labels(&mut decoded, answers, &legacy);
            }
            return Some(decoded);
        }
        Some(
            crate::parse_ask_user_question::parse_ask_user_question_result(
                content,
                questions.as_deref(),
            ),
        )
    }
    fn strip_command_tags(&self, text: &str) -> String {
        crate::message_parsing::strip_mainframe_command_tags(text)
    }
    fn parse_command(&self, text: &str) -> Option<ParsedCommand> {
        crate::message_parsing::parse_command_message(text)
    }
}

pub struct DecoderSet {
    initial: String,
    adapters: HashMap<String, std::sync::Arc<dyn ToolResultDecoders>>,
    routes: std::sync::RwLock<Routes>,
}

#[derive(Default)]
struct Routes {
    ids: Vec<String>,
    adapters: HashMap<String, String>,
    current: String,
}

impl DecoderSet {
    pub fn new(
        initial: String,
        adapters: HashMap<String, std::sync::Arc<dyn ToolResultDecoders>>,
    ) -> Self {
        Self {
            initial,
            adapters,
            routes: Default::default(),
        }
    }
}

impl ToolResultDecoders for DecoderSet {
    fn prepare(&self, messages: &[mainframe_types::chat::ChatMessage], rewind: Option<usize>) {
        use mainframe_types::chat::{MessageContent, MessageContentNode};
        let mut routes = self.routes.write().unwrap_or_else(|e| e.into_inner());
        let start = rewind
            .unwrap_or(routes.ids.len())
            .min(routes.ids.len())
            .min(messages.len());
        while routes.ids.len() > start {
            if let Some(id) = routes.ids.pop() {
                routes.adapters.remove(&id);
            }
        }
        let mut adapter = routes
            .ids
            .last()
            .and_then(|id| routes.adapters.get(id))
            .unwrap_or(&self.initial)
            .clone();
        for message in &messages[start..] {
            for content in &message.content {
                if let MessageContent::Node(MessageContentNode::ProviderSwitch { marker }) = content
                {
                    adapter = marker.to_adapter_id.clone();
                }
            }
            routes.adapters.insert(message.id.clone(), adapter.clone());
            routes.ids.push(message.id.clone());
        }
        routes.current = adapter;
    }

    fn for_message(
        &self,
        message: &mainframe_types::chat::ChatMessage,
    ) -> Option<std::sync::Arc<dyn ToolResultDecoders>> {
        let routes = self.routes.read().unwrap_or_else(|e| e.into_inner());
        let adapter = routes.adapters.get(&message.id).unwrap_or(&routes.current);
        Some(
            self.adapters
                .get(adapter)
                .cloned()
                .unwrap_or_else(|| std::sync::Arc::new(NoopDecoders)),
        )
    }
}

/// Each decoded answer takes the labels the reply showed, unless its saved
/// selection kept its own (`legacy`).
fn keep_reply_labels(
    decoded: &mut [AskUserQuestionAnswer],
    answers: &serde_json::Map<String, Value>,
    reply: &[AskUserQuestionAnswer],
) {
    for entry in decoded {
        let key = entry
            .question_id
            .as_deref()
            .filter(|id| answers.contains_key(*id))
            .unwrap_or(&entry.question);
        if answers.get(key).and_then(|v| v.get("legacy")).is_some() {
            continue;
        }
        let Some(old) = reply.iter().find(|old| {
            old.question == entry.question
                && (old.question_id.is_none() || old.question_id == entry.question_id)
        }) else {
            continue;
        };
        entry.answer.clone_from(&old.answer);
        if let Some(other) = &entry.other {
            for value in &mut entry.answer {
                if value == other {
                    *value = other.clone();
                }
            }
        }
    }
}
