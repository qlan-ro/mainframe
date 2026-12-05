//! How a plain-text send reaches its adapter: a new turn (carrying any
//! pending provider-switch handoff) or a steer into the running one.

/// How a plain-text send reaches the adapter.
pub(super) enum Delivery<'a> {
    /// A new turn (or a CLI-queued one). `handoff` is the pending provider
    /// switch context, prepended for the provider only.
    Turn { handoff: Option<&'a str> },
    /// Folded into the running turn. A turn is already under way, so no
    /// handoff can be pending for it.
    Steer,
    /// A steer whose provider input id the caller chose, so the provider's
    /// receipt for it can be matched (`ChatManager::steer_task_input`).
    InputSteer(&'a str),
}

impl Delivery<'_> {
    pub(super) fn is_steer(&self) -> bool {
        matches!(self, Self::Steer | Self::InputSteer(_))
    }

    pub(super) fn input_id(&self) -> Option<&str> {
        match self {
            Self::InputSteer(id) => Some(id),
            Self::Turn { .. } | Self::Steer => None,
        }
    }
}
