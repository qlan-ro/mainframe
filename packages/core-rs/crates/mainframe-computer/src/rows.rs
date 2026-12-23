//! The transcript's one line for a call: "Pressed Save in Notes".

use mainframe_types::computer::computer_row_text;

use crate::protocol::{Action, Outcome, OutcomeStatus, Target};
use crate::view::Look;

const LABEL_CHARS: usize = 40;
/// A longer batch ends with how many more there were.
const NAMED_ACTIONS: usize = 6;

/// Roles whose label is the app's own wording. A row or a text field may be
/// labelled with what someone typed, so those are named by their role.
const NAMED_ROLES: [&str; 8] = [
    "button",
    "checkBox",
    "link",
    "menuButton",
    "menuItem",
    "popUpButton",
    "radioButton",
    "tab",
];

pub(crate) fn looked(app: &str) -> String {
    format!("Looked at {app}")
}

pub(crate) fn acted(app: &str, look: &Look, actions: &[Action], outcomes: &[Outcome]) -> String {
    let failed = outcomes.iter().find(|o| o.status != OutcomeStatus::Done);
    let mut done = actions
        .iter()
        .zip(outcomes)
        .take_while(|(_, outcome)| outcome.status == OutcomeStatus::Done)
        .map(|(action, _)| past(look, action))
        .collect::<Vec<_>>();
    if done.len() > NAMED_ACTIONS {
        let more = done.len() + 1 - NAMED_ACTIONS;
        done.truncate(NAMED_ACTIONS - 1);
        done.push(format!("{more} more actions"));
    }
    let done = done.join(", ");
    let ended = failed.map(|outcome| match outcome.status {
        OutcomeStatus::Refused => "refused",
        OutcomeStatus::Cancelled => "cancelled",
        _ => "result unknown",
    });
    match (done.is_empty(), ended) {
        (false, None) => capitalized(&format!("{done} in {app}")),
        (false, Some(ended)) => capitalized(&format!("{done} in {app}, then {ended}")),
        (true, Some(ended)) => format!("Tried an action in {app}: {ended}"),
        (true, None) => format!("Did nothing in {app}"),
    }
}

fn past(look: &Look, action: &Action) -> String {
    match action {
        Action::Press { target } => format!("pressed {}", name(look, target)),
        Action::SetText { .. } => "typed text".into(),
        Action::Key { .. } => "pressed a key".into(),
        Action::Scroll { .. } => "scrolled".into(),
    }
}

fn name(look: &Look, target: &Target) -> String {
    let Target::Element(id) = target;
    let Some((role, label)) = look.element(id) else {
        return "an item".into();
    };
    let label = computer_row_text(label, LABEL_CHARS);
    if !label.is_empty() && NAMED_ROLES.contains(&role) {
        label
    } else {
        "an item".into()
    }
}

fn capitalized(text: &str) -> String {
    let mut chars = text.chars();
    chars.next().map_or_else(String::new, |first| {
        first.to_uppercase().chain(chars).collect()
    })
}
