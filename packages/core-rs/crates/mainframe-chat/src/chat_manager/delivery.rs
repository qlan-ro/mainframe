//! How a plain-text send reaches its adapter: a new turn (carrying any
//! pending provider-switch handoff) or a steer into the running one.

use mainframe_types::content::LeafContent;
use mainframe_types::skill::SkillInvocation;
use mainframe_types::turn_context::TurnContext;

use super::send_entry::LiveSession;
use super::{ChatManager, Invocation, SendError};

/// The user message a send stores: the id its caller chose, and the blocks
/// it shows when the caller typed more than its text (an ACP prompt's
/// resource links). Without blocks it shows the text.
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct NewMessage<'a> {
    pub(super) id: Option<&'a str>,
    pub(super) blocks: Option<&'a [LeafContent]>,
    /// The sender's private context, read by the provider and never stored.
    pub(super) context: Option<&'a TurnContext>,
    /// Refused where it would have to wait in the queue.
    pub(super) unheld: bool,
    pub(super) read_only: bool,
    /// Goes to the agent ahead of the queue, whatever its background agents do.
    pub(super) steered: bool,
}

impl<'a> NewMessage<'a> {
    pub(super) fn with_id(id: Option<&'a str>) -> Self {
        Self {
            id,
            ..Self::default()
        }
    }

    pub(super) fn references_file(&self) -> bool {
        self.context.is_some_and(|c| c.file_reference.is_some())
    }
}

/// Who a turn's text comes from.
#[derive(Clone, Copy)]
pub(super) enum TurnSource<'a> {
    /// A person's client, with the private context it sent along.
    Client(Option<&'a TurnContext>),
    /// The daemon itself, for a delegated task that ended.
    TaskResult,
}

/// How a plain-text send reaches the adapter.
pub(super) enum Delivery<'a> {
    /// A new turn (or a CLI-queued one). `handoff` is the pending provider
    /// switch context, prepended for the provider only.
    Turn {
        handoff: Option<&'a str>,
        message: NewMessage<'a>,
        /// A skill the turn also runs, selected for the runtime.
        skill: Option<&'a SkillInvocation>,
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

    pub(super) fn source(&self) -> TurnSource<'_> {
        match self {
            Self::Turn { message, .. } | Self::Steer(message) => {
                TurnSource::Client(message.context)
            }
            Self::InputSteer(_) => TurnSource::TaskResult,
        }
    }
}

/// A prompt as the user typed it, and the user message it is stored as.
#[derive(Clone, Copy)]
pub(super) struct Typed<'a> {
    pub(super) content: &'a str,
    pub(super) attachment_ids: Option<&'a [String]>,
    pub(super) message: NewMessage<'a>,
}

impl ChatManager {
    /// [`Self::send_message`] that also runs `skill`, selected for the runtime.
    pub async fn send_skill_message(
        &self,
        chat_id: &str,
        content: &str,
        skill: SkillInvocation,
    ) -> Result<(), SendError> {
        let invocation = Some(Invocation::Skill(skill));
        let message = NewMessage::default();
        self.send_turn(chat_id, content, None, invocation, false, message)
            .await
            .map(|_| ())
    }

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
            message: typed.message,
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
