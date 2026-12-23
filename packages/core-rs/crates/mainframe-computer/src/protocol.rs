//! The messages of `docs/guides/computer-use-protocol.md`, version 1.

use std::fmt;

use mainframe_types::computer::{ComputerApp, ComputerMode, ComputerPermission};
use serde::{Deserialize, Serialize};

pub const PROTOCOL_VERSION: u32 = 1;

pub const MAX_ACTIONS: usize = 5;
pub const MAX_TEXT_CHARS: usize = 2_000;
pub const MAX_ELEMENTS: usize = 300;
pub const MAX_ELEMENT_TEXT_CHARS: usize = 200;
pub const MAX_ID_CHARS: usize = 64;
/// Longest edge of a window image, in pixels.
pub const MAX_IMAGE_EDGE: u32 = 1_568;
pub const MAX_IMAGE_BASE64_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_SCROLL: i32 = 2_000;

/// Text from the screen or typed into it: `Debug` never prints it, so no log
/// line can.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Private(pub String);

impl fmt::Debug for Private {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("***")
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ToHelper {
    Hello {
        protocol: u32,
        daemon_version: String,
        heartbeat_ms: u64,
    },
    /// Names the chat whose process is alive and may hold the grant.
    Ping {
        chat_id: Option<String>,
    },
    Status {
        id: u64,
    },
    RequestApp {
        id: u64,
        chat_id: String,
        chat_title: String,
        app: AppTarget,
        mode: ComputerMode,
    },
    Observe {
        id: u64,
        chat_id: String,
        grant_id: String,
    },
    Act {
        id: u64,
        chat_id: String,
        grant_id: String,
        observation_id: String,
        actions: Vec<Action>,
    },
    /// Stop whatever runs or waits for this chat. Keeps its grant.
    Cancel {
        chat_id: String,
    },
    /// End this chat's grant or its open question.
    Release {
        chat_id: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum FromHelper {
    Hello {
        protocol: u32,
        helper_version: String,
        missing_permissions: Vec<ComputerPermission>,
    },
    Ping,
    Status {
        id: u64,
        missing_permissions: Vec<ComputerPermission>,
    },
    Answer {
        id: u64,
        answer: AppAnswer,
    },
    Observed {
        id: u64,
        observation: Observation,
    },
    Acted {
        id: u64,
        outcomes: Vec<Outcome>,
    },
    /// An `observe` that gave nothing.
    Failed {
        id: u64,
        reason: Reason,
    },
    Stopped {
        chat_id: String,
    },
    TargetChanged {
        chat_id: String,
        change: TargetChange,
    },
    ScreenLocked,
    PersonTookOver {
        chat_id: String,
    },
    PermissionsChanged {
        missing_permissions: Vec<ComputerPermission>,
    },
    /// From a newer helper.
    #[serde(other)]
    Unknown,
}

impl FromHelper {
    /// The request this message answers.
    pub(crate) fn reply_to(&self) -> Option<u64> {
        match self {
            Self::Status { id, .. }
            | Self::Answer { id, .. }
            | Self::Observed { id, .. }
            | Self::Acted { id, .. }
            | Self::Failed { id, .. } => Some(*id),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AppTarget {
    BundleId(String),
    Path(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "answer",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum AppAnswer {
    Granted {
        grant_id: String,
        app: ComputerApp,
        mode: ComputerMode,
    },
    Denied,
    Expired,
    PermissionMissing {
        missing_permissions: Vec<ComputerPermission>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TargetChange {
    Quit,
    Replaced,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Observation {
    pub observation_id: String,
    pub image: WindowImage,
    pub elements: Vec<Element>,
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
    /// x, y, width, height in the image's pixels.
    pub frame: [i32; 4],
    #[serde(default = "enabled")]
    pub enabled: bool,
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

/// Where an action goes. A point is in the pixels of the latest image.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Target {
    Element(String),
    Point { x: u32, y: u32 },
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
    /// It may or may not have happened. Never retried automatically.
    Unknown,
}

/// Codes instead of sentences, so no text from the screen can travel as one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Reason {
    ElementGone,
    OutsideWindow,
    SecureField,
    NotAllowed,
    NoGrant,
    NoWindow,
    PersonTookOver,
    TimedOut,
    Disconnected,
    #[serde(other)]
    Other,
}
