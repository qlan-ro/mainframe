//! How a plain-text send reaches its adapter: a new turn (carrying any
//! pending provider-switch handoff) or a steer into the running one.

use mainframe_types::content::LeafContent;

/// The user message a send stores: the id its caller chose, and the blocks
/// it shows when the caller typed more than its text (an ACP prompt's
/// resource links). Without blocks it shows the text.
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct NewMessage<'a> {
    pub(super) id: Option<&'a str>,
    pub(super) blocks: Option<&'a [LeafContent]>,
}

impl<'a> NewMessage<'a> {
    pub(super) fn with_id(id: Option<&'a str>) -> Self {
        Self { id, blocks: None }
    }
}

/// How a plain-text send reaches the adapter.
pub(super) enum Delivery<'a> {
    /// A new turn (or a CLI-queued one). `handoff` is the pending provider
    /// switch context, prepended for the provider only.
    Turn {
        handoff: Option<&'a str>,
        message: NewMessage<'a>,
    },
    /// Folded into the running turn. A turn is already under way, so no
    /// handoff can be pending for it.
    Steer(NewMessage<'a>),
    /// A steer whose provider input id the caller chose, so the provider's
    /// receipt for it can be matched (`ChatManager::steer_task_input`).
    InputSteer(&'a str),
}

impl Delivery<'_> {
    pub(super) fn is_steer(&self) -> bool {
        !matches!(self, Self::Turn { .. })
    }

    pub(super) fn is_task_result(&self) -> bool {
        matches!(self, Self::InputSteer(_))
    }

    /// The id the stored message and the provider input take, when chosen.
    pub(super) fn message_id(&self) -> Option<&str> {
        match self {
            Self::Turn { message, .. } | Self::Steer(message) => message.id,
            Self::InputSteer(id) => Some(id),
        }
    }

    pub(super) fn blocks(&self) -> Option<&[LeafContent]> {
        match self {
            Self::Turn { message, .. } | Self::Steer(message) => message.blocks,
            Self::InputSteer(_) => None,
        }
    }
}
