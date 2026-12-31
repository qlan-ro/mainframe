use std::time::Duration;

use super::display_pace::{Lane, Lanes};
use super::display_projection::streaming_leaf_kind;
use super::*;

/// How long past its rest a chat waits for its stream to send what is held,
/// before a task does. A streaming adapter's own next event is the better
/// sender: nothing else touches the history while it works.
const QUIET: Duration = Duration::from_millis(100);

/// Brings chats' display projections current and hands them to the chat
/// surface (the ACP facade's per-connection `SessionStream` owns all diffing).
/// A chat's updates and events take its [`Lane`], so they stay in order and
/// wait on no other chat.
pub(super) struct DisplayFeed {
    pub(super) shared: Arc<ChatShared>,
    pub(super) overlays: PartialOverlays,
    pub(super) surface: OnceLock<Arc<dyn ChatSurface>>,
    pub(super) lanes: Lanes,
}

impl DisplayFeed {
    /// Show the chat as it is now.
    pub(super) fn emit(&self, chat_id: &str) {
        let lane = self.lanes.of(chat_id);
        self.send(&mut lane.lock_recover(), chat_id);
    }

    /// Show the chat as it is once its pace allows. What arrives meanwhile
    /// joins the same update; an event that must follow it sends it early.
    pub(super) fn emit_paced(self: &Arc<Self>, chat_id: &str) {
        let lane = self.lanes.of(chat_id);
        let mut turn = lane.lock_recover();
        let resting = turn.rest(Instant::now()).is_some();
        match tokio::runtime::Handle::try_current() {
            Ok(runtime) if resting => {
                turn.held = true;
                if !std::mem::replace(&mut turn.watched, true) {
                    runtime.spawn(Arc::clone(self).send_when_quiet(chat_id.to_string()));
                }
            }
            _ => self.send(&mut turn, chat_id),
        }
    }

    async fn send_when_quiet(self: Arc<Self>, chat_id: String) {
        let lane = self.lanes.of(&chat_id);
        loop {
            let rest = {
                let mut turn = lane.lock_recover();
                if !turn.held {
                    turn.watched = false;
                    return;
                }
                turn.rest(Instant::now()).unwrap_or_default()
            };
            tokio::time::sleep(rest + QUIET).await;
            let (feed, chat_id, lane) = (Arc::clone(&self), chat_id.clone(), Arc::clone(&lane));
            let sent = tokio::task::spawn_blocking(move || {
                let mut turn = lane.lock_recover();
                if turn.held && turn.rest(Instant::now()).is_none() {
                    feed.send(&mut turn, &chat_id);
                }
            });
            if let Err(error) = sent.await {
                warn!(%error, "a held display update failed");
            }
        }
    }

    /// Send what is held, if anything.
    pub(super) fn flush(&self, chat_id: &str) {
        let lane = self.lanes.of(chat_id);
        let mut turn = lane.lock_recover();
        if turn.held {
            self.send(&mut turn, chat_id);
        }
    }

    /// Hand `event` to the surface, behind every update that came before it.
    pub(super) fn notify(&self, event: ChatSurfaceEvent) {
        if let Some(chat_id) = event.follows_display() {
            self.flush(chat_id);
        }
        chat_surface::notify(self.surface.get(), event);
    }

    /// Remove a session's overlay for a caller that then emits. Under the
    /// lane, so no update shows the chat between the overlay's end and the
    /// message that replaces it.
    pub(super) fn take_overlay(&self, chat_id: &str, session_key: &str) -> bool {
        let lane = self.lanes.of(chat_id);
        let mut turn = lane.lock_recover();
        let taken = self.overlays.take(chat_id, session_key);
        turn.held &= !taken;
        taken
    }

    pub(super) fn forget(&self, chat_id: &str) {
        self.lanes.of(chat_id).lock_recover().held = false;
        self.overlays.remove_chat(chat_id);
        self.lanes.forget(chat_id);
    }

    fn send(&self, turn: &mut Lane, chat_id: &str) {
        let started = Instant::now();
        turn.held = false;
        let deps = &self.shared.deps;
        let categories = deps.get_tool_categories(chat_id);
        // The in-flight partial content projects as a synthetic tail message: it
        // groups into the current assistant turn (or opens it, under the API
        // message id the completed message will keep), so the surface streams
        // the growing block instead of waiting for its completion.
        let overlay = self.overlays.message_for(chat_id);
        let mut run = self
            .shared
            .messages
            .lock_recover()
            .begin_projection(chat_id);
        let history = std::mem::take(&mut run.history);
        let delta = run.project(&history, overlay.as_ref(), categories.as_ref(), || {
            deps.display_projector(chat_id)
        });
        let messages = history.len();
        let inserted = {
            let mut cache = self.shared.messages.lock_recover();
            cache.end_projection(chat_id, run, None);
            cache.take_inserted(chat_id, &history)
        };
        // Held any longer, it would make an append copy the whole history.
        drop(history);
        // The streaming rule reads only the current last container (ordinal
        // `len - 1`), via the snapshot's cheap `read` peek — never a full
        // `materialize()` clone of settled history.
        let streaming = overlay.as_ref().and_then(|o| {
            delta
                .snapshot
                .read(|list| streaming_leaf_kind(Some(o), list.last()))
        });
        chat_surface::notify(
            self.surface.get(),
            ChatSurfaceEvent::DisplayRevision {
                chat_id: chat_id.to_string(),
                delta,
                streaming,
            },
        );
        inserted.settle();
        let now = Instant::now();
        turn.sent(now, now - started, messages);
    }
}
