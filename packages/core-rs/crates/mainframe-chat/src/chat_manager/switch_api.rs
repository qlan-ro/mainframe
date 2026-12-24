//! `switch_provider`: continue a chat on another provider. The switch kills
//! the current CLI and spawns nothing; the next send spawns the target
//! (fresh, or resuming its earlier native session) and carries the handoff.
//! An unsent fork's pin becomes a borrowed view of its parent first.
use super::*;
use mainframe_services::settings::read_setting;
use mainframe_types::sync::LockExt as _;

use mainframe_types::segment::{
    BorrowConversion, SegmentLayout, SwitchCommit, SwitchProviderRequest,
};

use crate::segments::divider::{divider_for, divider_id};
use crate::segments::fork_borrow::{BorrowInput, apply_to_layout, borrow_conversion};
use crate::segments::switch_plan::{SwitchPlanInput, plan_switch};
use crate::segments::switch_rules::{SwitchCheck, SwitchError, check_switch_allowed};

enum SwitchOutcome {
    Done(Box<Chat>),
    /// No native session has started yet: an ordinary config edit. Carries
    /// the plan mode to write, already narrowed to the target's capability
    /// (see `plan_switch`'s own `plan_mode: chat.plan_mode && target_plan_mode`,
    /// which this path must match: spec "Plan mode: kept when
    /// `capabilities.planMode`, else `false`").
    BeforeFirstMessage {
        plan_mode: bool,
    },
}

impl ChatManager {
    pub async fn switch_provider(
        &self,
        chat_id: &str,
        req: &SwitchProviderRequest,
    ) -> Result<Chat, SwitchError> {
        self.switch_provider_checked(chat_id, req, &|_| Ok(()))
            .await
    }

    pub async fn switch_provider_checked<F>(
        &self,
        chat_id: &str,
        req: &SwitchProviderRequest,
        guard: &F,
    ) -> Result<Chat, SwitchError>
    where
        F: Fn(&Chat) -> Result<(), ConfigError> + Send + Sync,
    {
        // An unsent fork's pre-send history bounds its borrowed pin. Read it
        // before the claim: a history read waits out the claim.
        let fork_history = match self.shared.deps.get_pending_fork(chat_id)? {
            Some(_) => self.get_messages(chat_id).await,
            None => Arc::default(),
        };
        let outcome = {
            let _config = self.config.lock_changes(chat_id).await;
            guard(&self.check_switch(chat_id, req)?)?;
            // Exclusive with sends, loads and spawns, like an idle offload;
            // a send that arrives meanwhile waits for the release.
            let Some(claim) = self.lifecycle.try_claim_offload(chat_id) else {
                return Err(SwitchError::TurnInFlight);
            };
            let outcome = self.switch_claimed(chat_id, req, &fork_history).await;
            drop(claim);
            outcome?
        };
        match outcome {
            SwitchOutcome::Done(chat) => Ok(*chat),
            SwitchOutcome::BeforeFirstMessage { plan_mode } => {
                self.update_chat_config_checked(
                    chat_id,
                    crate::config_manager::ConfigUpdate {
                        adapter_id: Some(req.adapter_id.clone()),
                        model: req.model.clone(),
                        permission_mode: None,
                        plan_mode: Some(plan_mode),
                    },
                    guard,
                )
                .await?;
                self.get_chat(chat_id)
                    .ok_or_else(|| SwitchError::NotFound(chat_id.to_string()))
            }
        }
    }

    /// The refusal table, on fresh (enriched) state.
    fn check_switch(
        &self,
        chat_id: &str,
        req: &SwitchProviderRequest,
    ) -> Result<Chat, SwitchError> {
        let chat = self
            .get_chat(chat_id)
            .ok_or_else(|| SwitchError::NotFound(chat_id.to_string()))?;
        let target = self.shared.deps.adapter_info(&req.adapter_id);
        let from_name = self.shared.deps.adapter_fork_info(&chat.adapter_id).name;
        let queued = self.shared.queued_for_chat(chat_id).len();
        check_switch_allowed(&SwitchCheck {
            chat: &chat,
            target_id: &req.adapter_id,
            target: target.as_ref(),
            model: req.model.as_deref(),
            queued,
            from_name: &from_name,
        })?;
        Ok(chat)
    }

    async fn switch_claimed(
        &self,
        chat_id: &str,
        req: &SwitchProviderRequest,
        fork_history: &[ChatMessage],
    ) -> Result<SwitchOutcome, SwitchError> {
        self.lifecycle.await_starting(chat_id).await;
        let chat = self.check_switch(chat_id, req)?;
        if req.adapter_id == chat.adapter_id {
            return Ok(SwitchOutcome::Done(Box::new(chat)));
        }
        let store = self
            .shared
            .deps
            .segment_store()
            .ok_or(SwitchError::Unavailable)?;
        let unsent_fork = self.shared.deps.get_pending_fork(chat_id)?.is_some();
        if !unsent_fork && !store.has_native_id(chat_id) {
            let target_plan_mode = self
                .shared
                .deps
                .adapter_info(&req.adapter_id)
                .is_some_and(|a| a.capabilities.plan_mode);
            let plan_mode = chat.plan_mode.unwrap_or(false) && target_plan_mode;
            return Ok(SwitchOutcome::BeforeFirstMessage { plan_mode });
        }
        let mut layout = store
            .layout(chat_id)
            .ok_or_else(|| SwitchError::NotFound(chat_id.to_string()))?;
        let borrow = self.unsent_fork_borrow(&chat, &mut layout, fork_history);
        if unsent_fork && borrow.is_none() {
            return Err(SwitchError::UnsentFork);
        }
        let default_model = read_setting(
            self.shared.deps.settings(),
            "provider",
            &format!("{}.defaultModel", req.adapter_id),
        )
        .await;
        let mut commit = self.plan_commit(&chat, &layout, req, default_model)?;
        commit.borrow_pinned = borrow;
        self.detach_session(chat_id).await;
        let layout = store.commit_switch(&commit)?;
        let chat = self.apply_switch(chat_id, &commit, &layout)?;
        Ok(SwitchOutcome::Done(Box::new(chat)))
    }

    fn plan_commit(
        &self,
        chat: &Chat,
        layout: &SegmentLayout,
        req: &SwitchProviderRequest,
        default_model: Option<String>,
    ) -> Result<SwitchCommit, SwitchError> {
        let caps = self
            .shared
            .deps
            .adapter_info(&req.adapter_id)
            .map(|a| a.capabilities);
        let now = now_iso8601();
        let new_segment_id = format!("seg_{}", nanoid::nanoid!());
        let new_native_id = format!("ns_{}", nanoid::nanoid!());
        plan_switch(&SwitchPlanInput {
            chat,
            layout,
            target_adapter: &req.adapter_id,
            requested_model: req.model.as_deref(),
            requested_tuning: req.tuning.as_ref(),
            default_model: default_model.as_deref(),
            target_auto_mode: caps.is_some_and(|c| c.auto_mode),
            target_plan_mode: caps.is_some_and(|c| c.plan_mode),
            now: &now,
            new_segment_id: &new_segment_id,
            new_native_id: &new_native_id,
        })
        .ok_or_else(|| SwitchError::NoActiveSegment(chat.id.clone()))
    }

    /// An unsent fork's pinned row as a borrowed view of its parent's source
    /// session, applied to `layout` so planning never resumes it (see
    /// `segments::fork_borrow`). `None` for a chat with no pending fork.
    fn unsent_fork_borrow(
        &self,
        chat: &Chat,
        layout: &mut SegmentLayout,
        messages: &[ChatMessage],
    ) -> Option<BorrowConversion> {
        let pending = storage_event!(
            self.shared,
            self.shared.deps.get_pending_fork(&chat.id),
            None
        )?;
        let parent_layout = chat
            .parent_chat_id
            .clone()
            .flatten()
            .and_then(|parent| self.shared.deps.segment_store()?.layout(&parent));
        let conversion = borrow_conversion(&BorrowInput {
            chat,
            layout,
            pending: &pending,
            parent_layout: parent_layout.as_ref(),
            messages,
        })?;
        apply_to_layout(layout, &conversion);
        Some(conversion)
    }

    /// Kills the CLI if one is spawned; the next send spawns the target.
    pub(super) async fn detach_session(&self, chat_id: &str) {
        let session = self
            .get_active(chat_id)
            .and_then(|cell| cell.lock_recover().session.take());
        if let Some(session) = session
            && let Err(err) = session.kill().await
        {
            tracing::warn!(error = ?err, chat_id, "failed to stop the session");
        }
    }

    /// Mirrors the committed row into the live cell and the message cache:
    /// the deleted pending segment's divider goes, the new one is appended.
    fn apply_switch(
        &self,
        chat_id: &str,
        commit: &SwitchCommit,
        layout: &SegmentLayout,
    ) -> Result<Chat, SwitchError> {
        let fresh = self
            .shared
            .deps
            .chats_get(chat_id)?
            .ok_or_else(|| SwitchError::NotFound(chat_id.to_string()))?;
        let adapter_id = fresh.adapter_id.clone();
        if let Some(cell) = self.get_active(chat_id) {
            cell.lock_recover().chat = fresh;
        }
        self.lifecycle.notify_adapter_changed(chat_id, &adapter_id);
        let changed = self.apply_divider_changes(chat_id, commit, layout);
        if changed {
            self.event_handler.emit_display(chat_id);
        }
        let chat = self
            .get_chat(chat_id)
            .ok_or_else(|| SwitchError::NotFound(chat_id.to_string()))?;
        self.emit(DaemonEvent::ChatUpdated {
            chat: chat.clone(),
            reason: None,
        });
        Ok(chat)
    }

    fn apply_divider_changes(
        &self,
        chat_id: &str,
        commit: &SwitchCommit,
        layout: &SegmentLayout,
    ) -> bool {
        let mut messages = self.shared.messages.lock_recover();
        // A cold chat composes its dividers on load; only a warm cache is edited.
        if messages.get(chat_id).is_none_or(Vec::is_empty) {
            return false;
        }
        let mut changed = false;
        if let Some(pending) = &commit.delete_pending {
            changed |= messages.remove_by_id(chat_id, &divider_id(&pending.segment_id));
        }
        if let Some(open) = &commit.open_segment {
            let name_of = |id: &str| self.shared.deps.adapter_fork_info(id).name;
            if let Some(divider) = divider_for(chat_id, layout, &open.id, &name_of) {
                messages.append(chat_id, divider);
                changed = true;
            }
        }
        changed
    }
}
