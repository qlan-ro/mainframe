//! How a plain-text send reaches its adapter: a new turn (carrying any
//! pending provider-switch handoff) or a steer into the running one.

use super::send_entry::LiveSession;
use super::{ChatManager, Invocation, SendError};

/// How a plain-text send reaches the adapter.
pub(super) enum Delivery<'a> {
    /// A new turn (or a CLI-queued one). `handoff` is the pending provider
    /// switch context, prepended for the provider only. `id` is the message
    /// id the caller chose, if any.
    Turn {
        handoff: Option<&'a str>,
        id: Option<&'a str>,
        /// A skill the turn also runs, selected for the runtime.
        skill: Option<&'a mainframe_types::skill::SkillInvocation>,
    },
    /// Folded into the running turn. A turn is already under way, so no
    /// handoff can be pending for it.
    Steer { id: Option<&'a str> },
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
            Self::Turn { id, .. } | Self::Steer { id } => *id,
            Self::InputSteer(id) => Some(id),
        }
    }
}

/// A prompt as the user typed it, and the id its message takes when chosen.
#[derive(Clone, Copy)]
pub(super) struct Typed<'a> {
    pub(super) content: &'a str,
    pub(super) attachment_ids: Option<&'a [String]>,
    pub(super) message_id: Option<&'a str>,
}

impl ChatManager {
    /// Runs a built-in, or sends the typed text with any skill it selects.
    pub(super) async fn send_live(
        &self,
        live: &LiveSession,
        chat_id: &str,
        typed: Typed<'_>,
        invocation: Option<Invocation>,
        handoff: Option<&str>,
    ) -> Result<Option<String>, SendError> {
        let skill = match invocation {
            Some(Invocation::Builtin(cmd)) => {
                return self
                    .dispatch_command(cmd, live, chat_id, typed, handoff)
                    .await
                    .map(|_| None);
            }
            Some(Invocation::Skill(skill)) => Some(skill),
            None => None,
        };
        let delivery = Delivery::Turn {
            handoff,
            id: typed.message_id,
            skill: skill.as_ref(),
        };
        let (post, session) = live;
        self.send_plain_text(
            post,
            session,
            chat_id,
            typed.content,
            typed.attachment_ids,
            delivery,
        )
        .await
    }
}
