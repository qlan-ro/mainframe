//! What a look shows, what an action does, and how it ends.

use serde::{Deserialize, Serialize};

use super::Private;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Observation {
    pub observation_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<WindowImage>,
    pub elements: Vec<Element>,
    /// The observation `elements` lists the changes since: what is new or
    /// different. `None` for a whole list.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub since: Option<String>,
    /// What was there then and is gone.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub removed: Vec<String>,
    /// The window has more elements than the list.
    #[serde(default)]
    pub truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowImage {
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
    /// Base64.
    pub data: Private,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Element {
    pub id: String,
    pub role: String,
    pub label: Private,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<Private>,
    /// x, y, width, height in the image's pixels, rounded to integers.
    pub frame: [i32; 4],
    #[serde(default = "enabled")]
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub focused: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub selected: bool,
    /// In a list of changes: the element a new one comes right after, empty for
    /// the first of all. `None` right after another new one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<String>,
}

const fn enabled() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    Press {
        target: Target,
    },
    SetText {
        element: String,
        text: Private,
    },
    Key {
        key: Private,
        #[serde(default)]
        modifiers: Vec<Modifier>,
    },
    Scroll {
        target: Target,
        #[serde(default)]
        dx: i32,
        #[serde(default)]
        dy: i32,
    },
}

/// Where an action goes. The helper can't click at a position.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Target {
    Element(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Modifier {
    Command,
    Shift,
    Option,
    Control,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub status: OutcomeStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<Reason>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OutcomeStatus {
    Done,
    Refused,
    Cancelled,
    /// It may or may not have happened. Never retried automatically. Also what
    /// a status this version doesn't know counts as.
    #[serde(other)]
    Unknown,
}

/// Codes instead of sentences, so no text from the screen can travel as one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Reason {
    ElementGone,
    /// The window moved, was resized or replaced since the look.
    WindowChanged,
    SecureField,
    NotAllowed,
    /// The helper is asking the person about this one action.
    NeedsApproval,
    /// Command-S brought up a save panel, which only the person can use.
    SavePanel,
    /// It was posted, and nothing in the app changed.
    NothingChanged,
    NoGrant,
    NoWindow,
    /// The app is hidden or all its windows are minimised.
    AppHidden,
    PersonTookOver,
    /// The call was cancelled or the chat was stopped.
    Interrupted,
    TimedOut,
    Disconnected,
    #[serde(other)]
    Other,
}
