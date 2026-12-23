//! What the fake shows and answers unless a test says otherwise.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_types::computer::{AlwaysAllowedApp, ComputerApp, ComputerMode};

use crate::blocked::is_blocked;
use crate::protocol::{
    AppAnswer, AppTarget, Element, FromHelper, Observation, Outcome, OutcomeStatus, Private,
    ToHelper, WindowImage,
};

/// What every fake window image holds, so a test can look for it anywhere.
pub const IMAGE_BYTES: &[u8] = b"\x89PNG\r\n\x1a\nfake window pixels nobody may keep";
pub const APP_NAME: &str = "Notes";

#[must_use]
pub fn image_base64() -> String {
    STANDARD.encode(IMAGE_BYTES)
}

/// A window with a Save button `e1` and a Title field `e2`.
#[must_use]
pub fn window(observation_id: &str) -> Observation {
    let element = |id: &str, role: &str, label: &str| Element {
        id: id.into(),
        role: role.into(),
        label: Private(label.into()),
        value: None,
        frame: [0, 0, 80, 20],
        enabled: true,
    };
    Observation {
        observation_id: observation_id.into(),
        image: WindowImage {
            mime_type: "image/png".into(),
            width: 800,
            height: 600,
            data: Private(image_base64()),
        },
        elements: vec![
            element("e1", "button", "Save"),
            element("e2", "textField", "Title"),
        ],
        truncated: false,
    }
}

/// The one app the person always allows.
#[must_use]
pub fn always_allowed() -> AlwaysAllowedApp {
    AlwaysAllowedApp {
        entry_id: "a_1".into(),
        name: APP_NAME.into(),
        bundle_id: "com.apple.Notes".into(),
        signer: Some("Apple".into()),
        mode: ComputerMode::SeeAndControl,
        allowed_at: 1_766_448_000_000,
    }
}

/// The default script: grants what is asked, shows [`window`], does everything.
#[must_use]
pub fn agreeable(message: &ToHelper) -> Option<FromHelper> {
    Some(match message {
        ToHelper::Status { id } => FromHelper::Status {
            id: *id,
            missing_permissions: Vec::new(),
        },
        ToHelper::RequestApp {
            id,
            app: AppTarget::BundleId(app),
            ..
        } if is_blocked(app) => FromHelper::Answer {
            id: *id,
            answer: AppAnswer::Blocked,
        },
        ToHelper::RequestApp { id, mode, .. } => FromHelper::Answer {
            id: *id,
            answer: AppAnswer::Approved {
                grant_id: format!("g{id}"),
                app: ComputerApp {
                    name: APP_NAME.into(),
                    bundle_id: "com.apple.Notes".into(),
                },
                mode: Some(*mode),
            },
        },
        ToHelper::ListAlwaysAllowed { id } => FromHelper::AlwaysAllowed {
            id: *id,
            apps: vec![always_allowed()],
        },
        ToHelper::RevokeAlwaysAllowed { id, entry_id } => FromHelper::AlwaysAllowed {
            id: *id,
            apps: [always_allowed()]
                .into_iter()
                .filter(|app| app.entry_id != *entry_id)
                .collect(),
        },
        ToHelper::Observe { id, .. } => FromHelper::Observed {
            id: *id,
            observation: window(&format!("o{id}")),
        },
        ToHelper::Act { id, actions, .. } => FromHelper::Acted {
            id: *id,
            outcomes: vec![
                Outcome {
                    status: OutcomeStatus::Done,
                    reason: None
                };
                actions.len()
            ],
        },
        _ => return None,
    })
}
