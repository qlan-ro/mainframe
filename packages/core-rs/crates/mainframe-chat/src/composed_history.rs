//! A composed chat's full history, pinned to everything it read
//! (`segments::pins`), so it can back a persisted first window as a single
//! session's history does.
use std::sync::Arc;

use mainframe_adapter_api::AdapterError;
use mainframe_types::chat::Chat;
use mainframe_types::segment::SegmentLayout;
use mainframe_types::sync::LockExt as _;

use crate::chat_manager::{ChatShared, composed_chat};
use crate::history_validation::HistoryValidation;
use crate::segments::compose::Composed;
use crate::segments::pins;

type Pinned = (Composed, Option<HistoryValidation>);

impl ChatShared {
    /// A multi-segment chat's full compose and its pin, read without touching
    /// the message cache. `None` for a single-segment chat.
    pub(crate) async fn compose_pinned(
        &self,
        chat_id: &str,
        background: bool,
    ) -> Option<Result<Pinned, AdapterError>> {
        let (chat, layout) = composed_chat(self.deps.as_ref(), chat_id)?;
        Some(self.pin_compose(&chat, &layout, background).await)
    }

    /// The compose a load into the message cache takes: the chat's pin is
    /// replaced by this read's, or dropped when the read was partial. Held
    /// prompts join the active segment and their queue rows are restored.
    pub(crate) async fn compose_and_pin(
        &self,
        chat_id: &str,
    ) -> Option<Result<Composed, AdapterError>> {
        let (chat, layout) = composed_chat(self.deps.as_ref(), chat_id)?;
        self.history_cache.validated.lock_recover().remove(chat_id);
        let pinned = self.pin_compose(&chat, &layout, false).await;
        Some(pinned.and_then(|(mut composed, validation)| {
            let mut messages = Arc::new(composed.messages);
            self.restore_held_queue(chat_id, &mut messages)?;
            composed.messages = Arc::unwrap_or_clone(messages);
            if let Some(validation) = validation {
                self.history_cache.remember(chat_id, validation);
            }
            Ok(composed)
        }))
    }

    pub(crate) async fn validate_composed(
        &self,
        chat_id: &str,
        layout: &SegmentLayout,
        validation: &HistoryValidation,
    ) -> bool {
        let (Some(chat), Some(context)) = (
            self.deps.chats_get(chat_id).ok().flatten(),
            self.pin_context(chat_id, layout),
        ) else {
            return false;
        };
        pins::validate(self.deps.as_ref(), &chat, layout, &context, validation).await
    }

    /// The pin holds only if the chat row and layout the read started from are
    /// still the chat's when it ends.
    async fn pin_compose(
        &self,
        chat: &Chat,
        layout: &SegmentLayout,
        background: bool,
    ) -> Result<Pinned, AdapterError> {
        let context = self.pin_context(&chat.id, layout);
        let deps = self.deps.as_ref();
        let (composed, validation) =
            pins::compose_pinned(deps, chat, layout, context.clone(), background).await?;
        let held = || {
            let now = composed_chat(deps, &chat.id)?;
            self.pin_context(&chat.id, &now.1)
        };
        Ok((composed, validation.filter(|_| held() == context)))
    }

    fn pin_context(&self, chat_id: &str, layout: &SegmentLayout) -> Option<String> {
        pins::pin_context(&self.history_context(chat_id)?, layout)
    }
}
