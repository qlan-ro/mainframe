//! A chat's first display window built from the adapter's own history pages.
//!
//! An uncached open used to read the whole transcript before the first window
//! could be answered. An adapter that can page its history (Codex, through
//! `thread/turns/list`) lets that window come from the newest turns alone. A
//! chat composed from several segments reads its newest segments the same
//! way, and older ones only when the window reaches them (`compose_window`).
//! The result is never stored: the chat's message cache still fills through
//! the usual full load, which the resume starts right after, so nothing that
//! needs the whole history (search, older pages, plans, compaction, the PR
//! scan, a send) ever sees a partial list.
use super::*;
use crate::segments::compose_window::{can_skip_natives, compose_window};
use crate::window_marker;
use mainframe_adapter_api::WindowRequest;
use mainframe_types::sync::LockExt as _;

/// Turns asked for per page: on the benchmark fixture one page of this size
/// covers a window plus its snap margin.
const PAGE_TURNS: usize = 16;

/// The last raw list and display built while paging, kept so a window no
/// idle record changes is not projected twice.
type Probed = std::sync::Mutex<Option<(Vec<ChatMessage>, Vec<DisplayMessage>)>>;

/// What a first window is read from: one session's pages, or a composed
/// chat's newest segments.
enum WindowSource {
    Session(Arc<dyn AdapterSession>),
    Composed(Box<(Chat, mainframe_types::segment::SegmentLayout)>),
}

/// The newest part of a chat's display history, and whether older turns exist.
pub struct AdapterWindow {
    pub messages: Vec<DisplayMessage>,
    pub has_older: bool,
}

impl ChatManager {
    /// The newest display messages, from the adapter's pages, once at least
    /// `containers` of them exist or the transcript starts. `None` when this
    /// open is not a candidate (a cached chat, a warm snapshot, a chat the
    /// cache must not serve, or an adapter that cannot page): the caller
    /// takes the normal load.
    pub async fn adapter_first_window(
        &self,
        chat_id: &str,
        containers: usize,
    ) -> Option<AdapterWindow> {
        self.adapter_first_window_by(chat_id, PAGE_TURNS, &move |messages| {
            messages.len() >= containers
        })
        .await
    }

    /// As [`Self::adapter_first_window`], stopping once `enough` accepts the
    /// display messages read so far, asking the adapter for `page_turns` turns
    /// a page.
    pub async fn adapter_first_window_by(
        &self,
        chat_id: &str,
        page_turns: usize,
        enough: &(dyn Fn(&[DisplayMessage]) -> bool + Send + Sync),
    ) -> Option<AdapterWindow> {
        let source = self.window_source(chat_id).await?;
        let categories = self.shared.deps.get_tool_categories(chat_id);
        let last = Probed::default();
        let probe = |raw: &[ChatMessage]| {
            let raw = remap_history_for(raw.to_vec(), chat_id);
            let display = self.display_of(chat_id, &raw, categories.as_ref());
            let done = enough(&display);
            *last.lock_recover() = Some((raw, display));
            done
        };
        let composed = matches!(source, WindowSource::Composed(_));
        let page = match source {
            WindowSource::Session(session) => session
                .load_history_window(WindowRequest {
                    turns: page_turns,
                    enough: &probe,
                })
                .await
                .inspect_err(|error| {
                    tracing::warn!(chat_id, %error, "failed to load adapter history window");
                })
                .ok()??,
            WindowSource::Composed(composed) => {
                let (chat, layout) = *composed;
                let deps = self.shared.deps.as_ref();
                compose_window(deps, &chat, &layout, page_turns, &probe).await?
            }
        };
        if page.messages.is_empty() {
            return None;
        }
        let raw = (page.messages, page.older);
        let messages = self.window_display(chat_id, raw, composed, &last)?;
        // A load that filled the cache while the pages were read has already
        // settled this chat; a marker left now would judge the wrong window.
        if self.shared.messages.lock_recover().get(chat_id).is_some() {
            return None;
        }
        // The full load that follows decides whether this window held up.
        self.shared
            .history_cache
            .mark_window(chat_id, window_marker::fingerprint(&messages));
        Some(AdapterWindow {
            messages,
            has_older: page.older,
        })
    }

    /// Whether the first window of this open may come from the adapter's
    /// pages: an idle chat with no history in memory and no current snapshot,
    /// on a session the adapter expects to page (`will_page_history`). The
    /// viewing warm-up uses it to leave the full restore to the resume that
    /// follows, as it does for a persisted tail; a chat the adapter will not
    /// page keeps the full warm-up. A read that still declines makes the
    /// resume read the whole history itself.
    pub async fn adapter_window_candidate(&self, chat_id: &str) -> bool {
        self.window_source(chat_id).await.is_some()
    }

    /// Where this open's first window may come from. A composed chat reads
    /// its newest segments (`compose_window`) when that can leave a native
    /// session unread; it has no snapshot to prefer, since snapshots are
    /// single-session.
    async fn window_source(&self, chat_id: &str) -> Option<WindowSource> {
        if self.shared.messages.lock_recover().get(chat_id).is_some() {
            return None;
        }
        if let Some(layout) = self.multi_segment_layout(chat_id) {
            if !self.initial_history_eligible(chat_id) || !can_skip_natives(&layout) {
                return None;
            }
            let chat = self.get_chat(chat_id)?;
            return Some(WindowSource::Composed(Box::new((chat, layout))));
        }
        if !self.initial_history_eligible(chat_id) {
            return None;
        }
        let session = self.history_session(chat_id)?;
        if !session.will_page_history().await {
            return None;
        }
        // A current snapshot loads faster than any page; a stale one is no
        // better than a miss, so only a current one sends the open to it.
        let context = self.shared.history_context(chat_id);
        let current = self
            .shared
            .history_cache
            .has_current_snapshot(chat_id, session.as_ref(), context.as_deref())
            .await;
        (!current).then_some(WindowSource::Session(session))
    }

    /// The display of the page with the idle-compaction records the normal
    /// load folds in, as it would fold them into the full list: markers
    /// settled before the page stay out. A held prompt is the one thing left
    /// out, because whether it was delivered cannot be told from a partial
    /// list; the full load's tail then differs and the client resyncs. A
    /// composed page gets no records, as the full compose folds none in.
    fn window_display(
        &self,
        chat_id: &str,
        (messages, older): (Vec<ChatMessage>, bool),
        composed: bool,
        probed: &Probed,
    ) -> Option<Vec<DisplayMessage>> {
        let raw = Arc::new(remap_history_for(messages, chat_id));
        let raw = if composed {
            raw
        } else {
            self.shared
                .merge_idle_window(chat_id, raw, older)
                .inspect_err(|error| {
                    tracing::warn!(chat_id, %error, "failed to merge adapter history window");
                })
                .ok()?
        };
        let reused = probed
            .lock_recover()
            .take()
            .filter(|(seen, _)| *seen == *raw)
            .map(|(_, display)| display);
        Some(reused.unwrap_or_else(|| {
            let categories = self.shared.deps.get_tool_categories(chat_id);
            self.display_of(chat_id, &raw, categories.as_ref())
        }))
    }

    fn display_of(
        &self,
        chat_id: &str,
        raw: &[ChatMessage],
        categories: Option<&ToolCategories>,
    ) -> Vec<DisplayMessage> {
        self.shared
            .deps
            .prepare_messages_for_client(chat_id, raw, categories)
    }
}
