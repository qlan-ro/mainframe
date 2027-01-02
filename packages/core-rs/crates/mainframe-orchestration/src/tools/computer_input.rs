//! What `computer_act` takes: one flat shape for every action, and keys the way
//! models usually write them.

use mainframe_computer::protocol::{
    Action, MAX_ACTIONS, MAX_SCROLL, MAX_TEXT_CHARS, Modifier, Private, Target,
};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::errors::ToolError;
use crate::input::object_schema;

const INVALID: &str = "computer_act needs observationId and 1 to 20 actions. Examples: \
    {\"kind\":\"press\",\"element\":\"e7\"}, {\"kind\":\"setText\",\"element\":\"e5\",\"text\":\"Lamp\"}, \
    {\"kind\":\"key\",\"key\":\"command+s\"}, {\"kind\":\"scroll\",\"element\":\"e9\",\"dy\":400}.";
const _: () = assert!(MAX_ACTIONS == 20);

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct RawInput {
    observation_id: String,
    actions: Vec<RawAction>,
    #[serde(default)]
    image: bool,
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum RawAction {
    Press {
        element: String,
    },
    SetText {
        element: String,
        text: String,
    },
    Key {
        key: String,
    },
    Scroll {
        element: String,
        #[serde(default)]
        dx: i32,
        #[serde(default)]
        dy: i32,
    },
}

pub(super) struct ActInput {
    pub observation_id: String,
    pub actions: Vec<Action>,
    pub image: bool,
}

impl ActInput {
    pub(super) fn parse(args: Value) -> Result<Self, ToolError> {
        // serde's own message would quote the text to type.
        let input: RawInput =
            serde_json::from_value(args).map_err(|_| ToolError::invalid(INVALID))?;
        let actions = input.actions.into_iter().map(RawAction::action);
        Ok(Self {
            observation_id: input.observation_id,
            actions: actions.collect::<Option<_>>().ok_or_else(|| {
                ToolError::invalid(
                    "Before the last + of a key only command, shift, option and control can stand.",
                )
            })?,
            image: input.image,
        })
    }
}

impl RawAction {
    fn action(self) -> Option<Action> {
        Some(match self {
            Self::Press { element } => Action::Press {
                target: Target::Element(element),
            },
            Self::SetText { element, text } => Action::SetText {
                element,
                text: Private(text),
            },
            Self::Key { key } => {
                let (key, modifiers) = stroke(&key)?;
                Action::Key {
                    key: Private(key),
                    modifiers,
                }
            }
            Self::Scroll { element, dx, dy } => Action::Scroll {
                target: Target::Element(element),
                dx,
                dy,
            },
        })
    }
}

/// `command+shift+z` as a key with its modifiers.
fn stroke(text: &str) -> Option<(String, Vec<Modifier>)> {
    let split = text
        .char_indices()
        .rev()
        .skip(1)
        .find(|(_, c)| *c == '+')
        .map_or(0, |(at, _)| at + 1);
    let (before, key) = text.split_at(split);
    let modifiers = before
        .split_terminator('+')
        .map(modifier)
        .collect::<Option<Vec<_>>>()?;
    let mut key = named(key);
    if key.len() == 1 && !modifiers.is_empty() && !modifiers.contains(&Modifier::Shift) {
        key.make_ascii_lowercase();
    }
    Some((key, modifiers))
}

fn modifier(name: &str) -> Option<Modifier> {
    Some(match name.trim().to_ascii_lowercase().as_str() {
        "command" | "cmd" | "meta" => Modifier::Command,
        "shift" => Modifier::Shift,
        "option" | "alt" => Modifier::Option,
        "control" | "ctrl" => Modifier::Control,
        _ => return None,
    })
}

/// The protocol's name of a key.
fn named(key: &str) -> String {
    let same = |name: &&&str| name.eq_ignore_ascii_case(key);
    if let Some(name) = mainframe_computer::NAMED_KEYS.iter().find(same) {
        return (*name).to_owned();
    }
    match key.to_ascii_lowercase().as_str() {
        "enter" => "return",
        "esc" => "escape",
        "backspace" => "delete",
        " " => "space",
        _ => key,
    }
    .to_owned()
}

fn scroll_schema(shows: &str) -> Value {
    json!({
        "type": "integer",
        "minimum": -MAX_SCROLL,
        "maximum": MAX_SCROLL,
        "description": format!("scroll: pixels {shows}, negative for the other way. A page is about 600.")
    })
}

pub(super) fn schema() -> Value {
    let action = object_schema(
        json!({
            "kind": { "enum": ["press", "setText", "key", "scroll"] },
            "element": {
                "type": "string",
                "description": "press, setText, scroll: an element's ID, such as e12."
            },
            "text": {
                "type": "string",
                "maxLength": MAX_TEXT_CHARS,
                "description": "setText: replaces all of the field's text."
            },
            "key": {
                "type": "string",
                "description": "key: one character or return, tab, space, escape, delete, up, down, \
                    left, right, home, end, pageUp or pageDown, with modifiers as in command+b. \
                    Copy, paste, open, print and quit are not allowed."
            },
            "dx": scroll_schema("to the right"),
            "dy": scroll_schema("down")
        }),
        &["kind"],
    );
    object_schema(
        json!({
            "observationId": { "type": "string", "description": "From the latest view." },
            "actions": {
                "type": "array",
                "minItems": 1,
                "maxItems": MAX_ACTIONS,
                "items": action
            },
            "image": super::computer_use::image_schema()
        }),
        &["observationId", "actions"],
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_read_the_way_models_write_them() {
        use Modifier::{Command, Control, Option, Shift};
        for (text, key, modifiers) in [
            ("a", "a", vec![]),
            ("command+s", "s", vec![Command]),
            ("Cmd+Z", "z", vec![Command]),
            ("Cmd+W", "w", vec![Command]),
            ("Cmd+S", "s", vec![Command]),
            ("Ctrl+A", "a", vec![Control]),
            ("Alt+X", "x", vec![Option]),
            ("Z", "Z", vec![]),
            ("Cmd+Shift+Z", "Z", vec![Command, Shift]),
            ("ctrl+alt+PageDown", "pageDown", vec![Control, Option]),
            ("+", "+", vec![]),
            ("command++", "+", vec![Command]),
            ("Enter", "return", vec![]),
            ("esc", "escape", vec![]),
        ] {
            assert_eq!(stroke(text), Some((key.to_owned(), modifiers)), "{text}");
        }
        assert_eq!(stroke("hyper+s"), None);
    }
}
