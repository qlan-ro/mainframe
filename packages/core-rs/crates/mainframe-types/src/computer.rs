//! Computer Use: an agent sees and controls one Mac app a person approved
//! (`docs/guides/computer-use-protocol.md`). This module holds what clients
//! read, and what a transcript may keep of the tool calls: never an image,
//! never the screen's text, never what was typed.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::chat::{MessageContent, MessageContentNode};
use crate::html_preview::strip_html_render_input;
use crate::orchestration::MCP_SERVER_NAME;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ComputerMode {
    SeeOnly,
    SeeAndControl,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerApp {
    pub name: String,
    pub bundle_id: String,
}

/// What a panel on the Mac's screen asks the person to approve.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ComputerQuestion {
    App,
    /// One press of a risky button, in the app the chat already has.
    Press,
}

/// A macOS permission the helper needs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ComputerPermission {
    ScreenRecording,
    Accessibility,
    /// One a newer helper needs.
    #[serde(other)]
    Unknown,
}

/// Why a chat no longer has its app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StopReason {
    /// The person's Stop. The chat can't ask again before they write to it.
    Person,
    AppQuit,
    AppReplaced,
    ScreenLocked,
    /// The chat's own process ended.
    ProcessEnded,
    /// Nobody answered the question for an app.
    NotAnswered,
}

/// Where Computer Use stands for one chat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ComputerState {
    /// Switched off, or this chat or computer can't have it.
    Off,
    HelperMissing,
    /// The helper speaks another version of the protocol.
    HelperIncompatible,
    /// The person hasn't confirmed in the helper's panel that Computer Use is on.
    Unconfirmed,
    PermissionMissing {
        missing: Vec<ComputerPermission>,
    },
    /// The helper is connected and this chat has no app.
    Ready,
    WaitingForApproval,
    Active {
        app: ComputerApp,
        mode: ComputerMode,
        /// One risky button waits for its own approval.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        press_waiting: bool,
    },
    Stopped {
        reason: StopReason,
        /// The name of the app the chat had, if it had one.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        app: Option<String>,
    },
    /// The helper went away while this chat was using it.
    Disconnected,
}

/// An app the person always allows. Only the helper adds one, by the person's
/// answer in its panel; the daemon can list and take back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlwaysAllowedApp {
    pub entry_id: String,
    pub name: String,
    pub bundle_id: String,
    /// Who signed the app. `None` for one no known developer signed: that
    /// entry covers a single build.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signer: Option<String>,
    pub mode: ComputerMode,
    /// Milliseconds since 1970.
    pub allowed_at: i64,
}

/// Where Computer Use stands on this computer, whatever a chat does with it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerHost {
    /// Whether this computer can have it: a person's own Mac.
    pub supported: bool,
    /// Never a state of one chat's own app or question.
    pub state: ComputerState,
}

/// `computer.updated`: whose state to read again. Without a chat, everyone's:
/// the setting, the helper, its permissions or the always allowed apps changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerUpdate {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
}

/// Starts every `computer_observe` and `computer_act` result. The rest of its
/// line is all a transcript keeps, so the daemon never puts private text there.
pub const COMPUTER_ROW_MARK: &str = "[mainframe computer] ";

/// The transcript text of a result whose own row text got lost.
const FALLBACK_ROW: &str = "Used the computer";

/// Whether `name` is the transcript's name for a tool whose result shows the
/// screen or whose input may hold typed text.
#[must_use]
pub fn is_private_computer_tool(name: &str) -> bool {
    let tool = name
        .strip_prefix("mcp__")
        .and_then(|rest| rest.strip_prefix(MCP_SERVER_NAME))
        .and_then(|rest| rest.strip_prefix("__"));
    matches!(tool, Some("computer_observe" | "computer_act"))
}

/// Drops from a Mainframe tool call's input what no transcript may keep.
pub fn strip_private_input(name: &str, input: &mut HashMap<String, Value>) {
    strip_html_render_input(name, input);
    if !is_private_computer_tool(name) {
        return;
    }
    let count = input.get("actions").and_then(Value::as_array).map(Vec::len);
    input.clear();
    if let Some(count) = count {
        input.insert("actionCount".into(), json!(count));
    }
}

/// A waiting call's input as JSON for anyone but the person who is asked:
/// another agent or an external client.
#[must_use]
pub fn input_for_others(name: &str, input: &HashMap<String, Value>) -> String {
    let mut stripped;
    let mut shown = input;
    if is_private_computer_tool(name) {
        stripped = input.clone();
        strip_private_input(name, &mut stripped);
        shown = &stripped;
    }
    serde_json::to_string(shown).unwrap_or_default()
}

/// [`strip_private_input`] for every call among `blocks`.
pub fn strip_private_inputs(blocks: &mut [MessageContent]) {
    for block in blocks {
        if let MessageContent::Node(MessageContentNode::ToolUse { name, input, .. }) = block {
            strip_private_input(name, input);
        }
    }
}

/// The row text when `content` is a computer result, wherever it came from.
#[must_use]
pub fn computer_row(content: &str) -> Option<String> {
    content.strip_prefix(COMPUTER_ROW_MARK).map(row_line)
}

/// The row text of a result known to come from [`is_private_computer_tool`],
/// which a provider may have wrapped in JSON or a header.
#[must_use]
pub fn wrapped_computer_row(content: &str) -> String {
    content
        .split_once(COMPUTER_ROW_MARK)
        .map_or_else(|| FALLBACK_ROW.to_owned(), |(_, rest)| row_line(rest))
}

/// The row of a wrapped result whose tool is not known: the mark then has to
/// come first but for the wrapping, not somewhere in a file someone printed.
#[must_use]
pub fn leading_computer_row(content: &str) -> Option<String> {
    let mark = content.find(COMPUTER_ROW_MARK)?;
    (mark <= 120).then(|| wrapped_computer_row(content))
}

/// [`computer_row_text`] keeps quotes and backslashes out of a row, so one
/// ends the row in a JSON-wrapped result.
fn row_line(rest: &str) -> String {
    let end = rest.find(['\n', '\r', '"', '\\']).unwrap_or(rest.len());
    rest[..end].trim().to_owned()
}

/// `text` from outside (an app or button name), made safe for a row.
#[must_use]
pub fn computer_row_text(text: &str, max: usize) -> String {
    let clean: String = text
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .filter(|c| !matches!(c, '"' | '\\'))
        .take(max)
        .collect();
    clean.trim().to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_state_is_tagged_and_camel_case() {
        let active = ComputerState::Active {
            app: ComputerApp {
                name: "Notes".into(),
                bundle_id: "com.apple.Notes".into(),
            },
            mode: ComputerMode::SeeOnly,
            press_waiting: false,
        };
        assert_eq!(
            serde_json::to_value(active).unwrap(),
            json!({"state":"active","app":{"name":"Notes","bundleId":"com.apple.Notes"},"mode":"seeOnly"})
        );
        let missing = ComputerState::PermissionMissing {
            missing: vec![ComputerPermission::ScreenRecording],
        };
        assert_eq!(
            serde_json::to_value(missing).unwrap(),
            json!({"state":"permissionMissing","missing":["screenRecording"]})
        );
    }

    #[test]
    fn a_call_keeps_only_how_many_actions_it_had() {
        let input = json!({"observationId":"o1","actions":[{"kind":"setText","text":"hunter2"}]});
        let mut input: HashMap<String, Value> = serde_json::from_value(input).unwrap();
        let mut other = input.clone();
        strip_private_input("mcp__mainframe__computer_act", &mut input);
        assert_eq!(
            serde_json::to_value(input).unwrap(),
            json!({"actionCount":1})
        );
        strip_private_input("mcp__other__computer_act", &mut other);
        assert!(other.contains_key("actions"));
    }

    #[test]
    fn a_result_keeps_only_its_row() {
        let result = format!("{COMPUTER_ROW_MARK}Looked at Notes\n\nsecret text");
        assert_eq!(computer_row(&result).as_deref(), Some("Looked at Notes"));
        assert_eq!(computer_row("Looked at Notes\nsecret"), None);

        let wrapped = json!([{"type":"text","text":result},{"type":"image","data":"QUJD"}]);
        let wrapped = format!("Wall time: 0.1\nOutput:\n{wrapped}");
        assert_eq!(wrapped_computer_row(&wrapped), "Looked at Notes");
        assert_eq!(
            leading_computer_row(&wrapped).as_deref(),
            Some("Looked at Notes")
        );
        let printed = format!("{}{result}", "line\n".repeat(40));
        assert_eq!(leading_computer_row(&printed), None);
        assert_eq!(wrapped_computer_row("secret"), FALLBACK_ROW);
    }

    #[test]
    fn a_name_from_outside_stays_on_its_row() {
        let name = computer_row_text(" Evil\n\"x\"\\ app ", 80);
        assert_eq!(name, "Evil x app");
        let row = format!("{COMPUTER_ROW_MARK}Looked at {name}\nrest");
        assert_eq!(computer_row(&row).as_deref(), Some("Looked at Evil x app"));
    }
}
