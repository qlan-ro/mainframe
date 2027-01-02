//! The messages of `docs/guides/computer-use-protocol.md`, version 1.

use std::fmt;

use mainframe_types::computer::{AlwaysAllowedApp, ComputerApp, ComputerMode, ComputerPermission};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};

mod window;

pub use window::{
    Action, Element, Modifier, Observation, Outcome, OutcomeStatus, Reason, Target, WindowImage,
};

pub const PROTOCOL_VERSION: u32 = 1;

pub const MAX_ACTIONS: usize = 20;
pub const MAX_TEXT_CHARS: usize = 2_000;
pub const MAX_ELEMENTS: usize = 300;
pub const MAX_ELEMENT_TEXT_CHARS: usize = 200;
pub const MAX_ID_CHARS: usize = 64;
/// Longest edge of a window image, in pixels.
pub const MAX_IMAGE_EDGE: u32 = 1_280;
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
        /// Names the time Computer Use was switched on. The person confirms each one.
        #[serde(default)]
        switch_id: String,
    },
    /// The person switched Computer Use off. The connection ends after it.
    SwitchedOff,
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
        /// Who gets the pictures, by name.
        provider: String,
        /// Who else gets the account of a goal, by name.
        #[serde(skip_serializing_if = "Option::is_none")]
        reports_to: Option<String>,
        app: AppTarget,
        mode: ComputerMode,
    },
    Observe {
        offset: usize,
        id: u64,
        chat_id: String,
        grant_id: String,
        /// Without it an image comes only when the elements don't show enough.
        image: bool,
    },
    Act {
        id: u64,
        chat_id: String,
        grant_id: String,
        observation_id: String,
        actions: Vec<Action>,
        /// The same for the view that comes with the outcomes.
        image: bool,
    },
    /// Stop request `request_id`. When it asked for an app and was approved
    /// meanwhile, that grant ends too.
    Cancel {
        chat_id: String,
        request_id: u64,
    },
    /// End this grant.
    Release {
        chat_id: String,
        grant_id: String,
    },
    ListAlwaysAllowed {
        id: u64,
    },
    /// Take an app off the list. There is no message that adds one.
    RevokeAlwaysAllowed {
        id: u64,
        entry_id: String,
    },
    /// From a newer daemon.
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum FromHelper {
    /// Only `protocol` is sure to be there in another version's greeting.
    Hello {
        protocol: u32,
        #[serde(default)]
        helper_version: String,
        #[serde(default)]
        missing_permissions: Vec<ComputerPermission>,
    },
    Ping,
    /// Whether the person confirmed, in the helper's panel, that Computer Use is on.
    Switch {
        state: SwitchState,
    },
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
        /// The window after the actions, mostly as changes since the look they were for.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        observation: Option<Observation>,
        /// Why there is none.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        no_view: Option<Reason>,
    },
    /// A request the helper can't serve. Nothing was done for it.
    Failed {
        id: u64,
        reason: Reason,
    },
    Stopped {
        chat_id: String,
        grant_id: String,
    },
    TargetChanged {
        chat_id: String,
        grant_id: String,
        change: TargetChange,
    },
    /// The list as it is now.
    AlwaysAllowed {
        id: u64,
        #[serde(deserialize_with = "all_known")]
        apps: Vec<AlwaysAllowedApp>,
    },
    AlwaysAllowedChanged,
    /// Whether a panel for this chat is open and unanswered.
    WaitingForPerson {
        chat_id: String,
        waiting: bool,
    },
    ScreenLocked,
    PersonTookOver {
        chat_id: String,
        grant_id: String,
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
            | Self::AlwaysAllowed { id, .. }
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
    Approved {
        grant_id: String,
        app: ComputerApp,
        /// `None` for a mode this version doesn't know.
        #[serde(deserialize_with = "known")]
        mode: Option<ComputerMode>,
    },
    /// The person said no. Nothing else here means that.
    Denied,
    /// Nobody answered the panel.
    Expired,
    NotFound,
    /// The app didn't start, quit again, or doesn't run the code in its file.
    NotRunning,
    Blocked,
    /// Another chat has a question or a grant.
    Busy,
    /// Somebody said no a moment ago, to whichever chat.
    CoolingDown,
    PermissionMissing {
        missing_permissions: Vec<ComputerPermission>,
    },
    #[serde(other)]
    Unknown,
}

/// A value of `T`, or `None` for one a newer helper added.
fn known<'de, D: Deserializer<'de>, T: DeserializeOwned>(from: D) -> Result<Option<T>, D::Error> {
    let value = serde_json::Value::deserialize(from)?;
    Ok(serde_json::from_value(value).ok())
}

/// Leaves out what a newer helper describes in a way this version can't read.
fn all_known<'de, D: Deserializer<'de>, T: DeserializeOwned>(from: D) -> Result<Vec<T>, D::Error> {
    let values = Vec::<serde_json::Value>::deserialize(from)?;
    let known = values.into_iter().map(serde_json::from_value);
    Ok(known.filter_map(Result::ok).collect())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SwitchState {
    /// The panel is open, or opens once the screen is unlocked.
    Waiting,
    On,
    Refused,
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TargetChange {
    Quit,
    Replaced,
    #[serde(other)]
    Unknown,
}
