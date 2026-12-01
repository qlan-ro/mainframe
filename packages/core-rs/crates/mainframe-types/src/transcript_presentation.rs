use serde::{Deserialize, Serialize};

pub const PRESENTATION_SOURCES_KEY: &str = "presentationSources";
pub const PRESENTATION_CONTEXT_KEY: &str = "transcriptPresentation";
pub const HIDDEN_PROMPT_EVENT_KEY: &str = "hiddenPromptEvent";
/// Work a notification said ended, as `[TurnCompletion]`: on the replies of
/// the turn it came in (a notification that came while a turn ran) or of the
/// turn it woke.
pub const ENDED_TASKS_KEY: &str = "endedTasks";
/// Raw-message metadata naming the provider turn (or prompt group) a message
/// belongs to. Display grouping never merges two assistant messages whose
/// known keys differ, and display metadata retains the key for clients.
pub const TURN_GROUP_KEY: &str = "turnGroup";
const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PresentationPhase {
    Work,
    Commentary,
    FinalAnswer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PresentationState {
    Running,
    Completed,
    Cancelled,
    Failed,
    Invalid,
    Unknown,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresentationTiming {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub started_at_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completed_at_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
}

impl PresentationTiming {
    pub fn is_valid(&self) -> bool {
        [self.started_at_ms, self.completed_at_ms, self.duration_ms]
            .into_iter()
            .flatten()
            .all(|value| value <= MAX_SAFE_INTEGER)
            && !matches!((self.started_at_ms, self.completed_at_ms), (Some(a), Some(b)) if b < a)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptPresentation {
    pub version: u8,
    pub provider: String,
    pub turn_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_tool_use_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phase: Option<PresentationPhase>,
    pub state: PresentationState,
    pub final_eligible: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timing: Option<PresentationTiming>,
}

impl TranscriptPresentation {
    pub fn is_valid(&self) -> bool {
        self.version == 1
            && !self.provider.is_empty()
            && !self.turn_id.is_empty()
            && self
                .parent_tool_use_id
                .as_ref()
                .is_none_or(|id| !id.is_empty())
            && self
                .timing
                .as_ref()
                .is_none_or(PresentationTiming::is_valid)
    }

    pub fn same_turn(&self, other: &Self) -> bool {
        self.provider == other.provider
            && self.turn_id == other.turn_id
            && self.parent_tool_use_id == other.parent_tool_use_id
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresentationSourceIdentity {
    pub source_message_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_record: Option<bool>,
    pub source_block_index: usize,
    pub presentation: TranscriptPresentation,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub streaming: Option<bool>,
}

impl PresentationSourceIdentity {
    pub fn is_valid(&self) -> bool {
        !self.source_message_id.is_empty() && self.presentation.is_valid()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum PresentationTarget {
    Text {
        #[serde(rename = "contentBlockIndex")]
        content_block_index: usize,
        #[serde(rename = "startUtf16")]
        start_utf16: usize,
        #[serde(rename = "endUtf16")]
        end_utf16: usize,
    },
    Block {
        #[serde(rename = "contentBlockIndex")]
        content_block_index: usize,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PresentationSource {
    #[serde(flatten)]
    pub identity: PresentationSourceIdentity,
    pub target: PresentationTarget,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PresentationSources {
    pub version: u8,
    pub sources: Vec<PresentationSource>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DisplayPresentationSource {
    #[serde(flatten)]
    pub identity: PresentationSourceIdentity,
    pub path: Vec<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DisplayPresentationSources {
    pub version: u8,
    pub sources: Vec<DisplayPresentationSource>,
}

impl DisplayPresentationSources {
    pub fn from_value(value: &serde_json::Value) -> Option<Self> {
        let parsed: Self = serde_json::from_value(value.clone()).ok()?;
        (parsed.version == 1
            && parsed
                .sources
                .iter()
                .all(|s| s.identity.is_valid() && !s.path.is_empty()))
        .then_some(parsed)
    }
}

pub fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PresentationUpdate {
    pub presentation: TranscriptPresentation,
    pub source_message_ids: Option<Vec<String>>,
}

pub(crate) fn deserialize_sources<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<PresentationSources>, D::Error> {
    let value = serde_json::Value::deserialize(deserializer)?;
    let parsed = serde_json::from_value::<PresentationSources>(value)
        .ok()
        .filter(|s| {
            s.version == 1
                && s.sources.iter().all(|source| {
                    source.identity.is_valid()
                        && match source.target {
                            PresentationTarget::Text {
                                start_utf16,
                                end_utf16,
                                ..
                            } => start_utf16 <= end_utf16,
                            PresentationTarget::Block { .. } => true,
                        }
                })
        });
    Ok(parsed)
}

/// Record `count` blocks about to be appended to `message` as one child
/// record (`uuid`) of a resumed sub-agent round under `parent` (#1054): the
/// live stream does this as each record arrives, and history for each record
/// of a resumed round it reads back, so both encode the same. `false` when
/// the record is already there.
pub fn record_child_sources(
    message: &mut crate::chat::ChatMessage,
    parent: &str,
    uuid: &str,
    is_user: bool,
    count: usize,
) -> bool {
    let value = message
        .metadata
        .get_or_insert_default()
        .entry(PRESENTATION_SOURCES_KEY.into())
        .or_insert_with(|| serde_json::json!({"version":1,"sources":[]}));
    let Some(sources) = value["sources"].as_array_mut() else {
        return true;
    };
    if sources
        .iter()
        .any(|source| source["sourceMessageId"] == uuid)
    {
        return false;
    }
    let presentation = TranscriptPresentation {
        version: 1,
        provider: "claude".into(),
        turn_id: uuid.into(),
        parent_tool_use_id: Some(parent.into()),
        phase: None,
        state: PresentationState::Unknown,
        final_eligible: false,
        timing: None,
    };
    sources.extend((0..count).filter_map(|index| {
        serde_json::to_value(DisplayPresentationSource {
            identity: PresentationSourceIdentity {
                source_message_id: uuid.into(),
                user_record: Some(is_user),
                source_block_index: index,
                presentation: presentation.clone(),
                streaming: None,
            },
            path: vec![message.content.len() + index],
        })
        .ok()
    }));
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn malformed_optional_presentation_does_not_reject_legacy_metadata() {
        for value in [
            serde_json::json!({"version":9}),
            serde_json::json!({"version":1,"sources":[{}]}),
        ] {
            let meta: crate::acp::extensions::ItemMeta = serde_json::from_value(serde_json::json!({"containerId":"legacy","streaming":true,"presentationSources":value})).unwrap();
            assert_eq!(meta.streaming, Some(true));
            assert_eq!(meta.container_id.as_deref(), Some("legacy"));
            assert!(meta.presentation_sources.is_none());
        }
    }
    #[test]
    fn utf16_offsets_count_astral_characters_without_splitting_surrogates() {
        assert_eq!(utf16_len("🦀\n\ne\u{301}"), 6);
    }
}
