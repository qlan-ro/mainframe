//! What the agent saw, and which actions fit it.

use std::collections::{HashMap, HashSet};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_types::computer::ComputerApp;

use crate::error::ComputerError;
use crate::protocol::{
    Action, Element, MAX_ACTIONS, MAX_ELEMENT_TEXT_CHARS, MAX_ELEMENTS, MAX_ID_CHARS,
    MAX_IMAGE_BASE64_BYTES, MAX_IMAGE_EDGE, MAX_SCROLL, MAX_TEXT_CHARS, Modifier, Observation,
    Outcome, Private, Reason, Target, WindowImage,
};

/// One answer to [`crate::ComputerUse::observe`].
#[derive(Debug, Clone)]
pub struct Seen {
    pub app: ComputerApp,
    /// The transcript's words for it, safe to keep.
    pub row: String,
    pub observation: Observation,
}

/// One answer to [`crate::ComputerUse::act`]: an outcome for every action.
#[derive(Debug, Clone)]
pub struct Acted {
    pub row: String,
    pub outcomes: Vec<Outcome>,
    pub offset: usize,
    /// The window after the actions, or why nobody saw it.
    pub view: Result<Observation, Reason>,
}

/// What the daemon keeps of the latest observation to check actions against.
/// Neither the image nor any value.
#[derive(Debug)]
pub(crate) struct Look {
    pub id: String,
    pub offset: usize,
    elements: HashMap<String, (String, Private)>,
}

impl Look {
    pub(crate) fn of(observation: &Observation, offset: usize) -> Self {
        let named = |element: &Element| {
            let name = (element.role.clone(), element.label.clone());
            (element.id.clone(), name)
        };
        Self {
            id: observation.observation_id.clone(),
            offset,
            elements: observation.elements.iter().map(named).collect(),
        }
    }

    /// The look after `observation`, which may list only what changed since
    /// this one. `None` when it builds on another.
    pub(crate) fn followed_by(mut self, observation: &Observation) -> Option<Self> {
        let next = Self::of(observation, self.offset);
        match &observation.since {
            None => Some(next),
            Some(since) if *since == self.id => {
                for gone in &observation.removed {
                    self.elements.remove(gone);
                }
                self.elements.extend(next.elements);
                self.id = next.id;
                Some(self)
            }
            Some(_) => None,
        }
    }

    /// An element's role and label.
    pub(crate) fn element(&self, id: &str) -> Option<(&str, &str)> {
        let (role, label) = self.elements.get(id)?;
        Some((role, &label.0))
    }

    /// How many of `actions` can be sent: those before the first that names an
    /// element this look doesn't have, often one the actions before bring up.
    pub(crate) fn check(&self, actions: &[Action]) -> Result<usize, ComputerError> {
        if actions.is_empty() || actions.len() > MAX_ACTIONS {
            return Err(ComputerError::InvalidActions);
        }
        let mut known = actions.len();
        for (index, action) in actions.iter().enumerate() {
            match self.check_one(action) {
                Err(ComputerError::UnknownElement) if index > 0 => known = known.min(index),
                checked => checked?,
            }
        }
        Ok(known)
    }

    fn check_one(&self, action: &Action) -> Result<(), ComputerError> {
        let valid = match action {
            Action::Press { target } => return self.check_target(target),
            Action::SetText { element, text } => {
                self.check_element(element)?;
                text.0.chars().count() <= MAX_TEXT_CHARS
            }
            Action::Key { key, modifiers } => {
                if is_refused_shortcut(&key.0, modifiers) {
                    return Err(ComputerError::ShortcutNotAllowed);
                }
                is_key(&key.0) && modifiers.len() <= 4
            }
            Action::Scroll { target, dx, dy } => {
                self.check_target(target)?;
                (*dx, *dy) != (0, 0)
                    && [dx, dy]
                        .iter()
                        .all(|d| d.unsigned_abs() <= MAX_SCROLL.unsigned_abs())
            }
        };
        valid.then_some(()).ok_or(ComputerError::InvalidActions)
    }

    fn check_element(&self, id: &str) -> Result<(), ComputerError> {
        self.element(id)
            .map(|_| ())
            .ok_or(ComputerError::UnknownElement)
    }

    fn check_target(&self, target: &Target) -> Result<(), ComputerError> {
        let Target::Element(id) = target;
        self.check_element(id)
    }
}

pub const NAMED_KEYS: [&str; 15] = [
    "return",
    "tab",
    "space",
    "escape",
    "delete",
    "forwardDelete",
    "up",
    "down",
    "left",
    "right",
    "home",
    "end",
    "pageUp",
    "pageDown",
    "help",
];

/// A named key, or one printable ASCII character.
fn is_key(key: &str) -> bool {
    NAMED_KEYS.contains(&key) || (key.len() == 1 && key.bytes().all(|b| b.is_ascii_graphic()))
}

/// Command with these reaches past the app: the clipboard, a file dialog, the
/// other apps, or the app's end. The helper refuses them too. Plain Command-S
/// passes, because it saves a document that has a name; the helper reports it
/// when a save panel comes up instead.
fn is_refused_shortcut(key: &str, modifiers: &[Modifier]) -> bool {
    if key == "s" && modifiers == [Modifier::Command] {
        return false;
    }
    let key = key.to_ascii_lowercase();
    modifiers.contains(&Modifier::Command)
        && ["c", "x", "v", "o", "s", "p", "q", "tab", "space"].contains(&key.as_str())
}

/// The first of the protocol's limits the helper broke, by a name that is safe to log.
pub(crate) fn broken_limit(observation: &Observation) -> Option<&'static str> {
    let elements = &observation.elements;
    let mut ids = HashSet::new();
    [
        ("observationId", is_id(&observation.observation_id)),
        (
            "image",
            observation.image.as_ref().is_none_or(is_valid_image),
        ),
        (
            "removed",
            observation.removed.len() <= MAX_ELEMENTS
                && observation.removed.iter().all(|id| is_id(id)),
        ),
        ("elementCount", elements.len() <= MAX_ELEMENTS),
        ("element", elements.iter().all(is_valid_element)),
        (
            "repeatedElementId",
            elements.iter().all(|element| ids.insert(&element.id)),
        ),
    ]
    .into_iter()
    .find_map(|(limit, is_kept)| (!is_kept).then_some(limit))
}

pub(crate) fn is_id(id: &str) -> bool {
    id.len() <= MAX_ID_CHARS && mainframe_types::ids::is_safe_identifier(id)
}

fn is_valid_element(element: &Element) -> bool {
    let short = |text: &Private| text.0.chars().count() <= MAX_ELEMENT_TEXT_CHARS;
    is_id(&element.id)
        && is_id(&element.role)
        && short(&element.label)
        && element.value.as_ref().is_none_or(short)
        && element
            .after
            .as_ref()
            .is_none_or(|id| id.is_empty() || is_id(id))
}

fn is_valid_image(image: &WindowImage) -> bool {
    let edges = 1..=MAX_IMAGE_EDGE;
    if !edges.contains(&image.width)
        || !edges.contains(&image.height)
        || image.data.0.len() > MAX_IMAGE_BASE64_BYTES
    {
        return false;
    }
    let magic: &[u8] = match image.mime_type.as_str() {
        "image/png" => b"\x89PNG\r\n\x1a\n",
        "image/jpeg" => b"\xff\xd8\xff",
        _ => return false,
    };
    STANDARD
        .decode(&image.data.0)
        .is_ok_and(|bytes| bytes.starts_with(magic))
}
