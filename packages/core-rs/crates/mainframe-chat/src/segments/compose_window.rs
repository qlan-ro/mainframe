//! A composed chat's newest messages, read from its newest segments only.
//!
//! `compose` loads every native session before the first window can be
//! answered. The window needs only the newest messages, so this walks the
//! segments newest first and stops once `enough` accepts what it holds:
//!
//! Page an owned native session up to the handoff that opened its latest
//! segment. Borrowed sessions and ambiguous boundaries use the full split.
//!
//! An older segment is read only when the newer ones do not fill the window,
//! so a provider switch's earlier transcript stays unread on most opens. The
//! result is a suffix of `compose`'s list. Like any window read from pages it
//! is for the first resume reply only: the full compose follows in the
//! background, and its window-marker check resyncs the client on any page an
//! adapter read differently from its whole transcript.

use std::collections::HashMap;
use std::sync::Arc;

use mainframe_adapter_api::{AdapterSession, HistoryPage, WindowRequest};
use mainframe_types::chat::{Chat, ChatMessage};
use mainframe_types::segment::{NativeSessionRecord, SegmentLayout, SegmentRecord};

use super::compose::{native_cwd, native_session, natives_in_use, segments_on, slices_of};
use super::divider::divider_for;
use super::partition::{copied_start, opened_segment};
use crate::chat_manager::{ChatManagerDeps, remap_history_for};

/// When a window read may stop: it accepts the composed messages read so far.
pub type Enough<'a> = &'a (dyn Fn(&[ChatMessage]) -> bool + Send + Sync);

/// Whether a window read can leave any native session unread, which is what
/// makes it cheaper than the full compose: only a layout over more than one.
pub fn can_skip_natives(layout: &SegmentLayout) -> bool {
    natives_in_use(layout).len() > 1
}

/// The newest composed messages, oldest first, once `enough` accepts them or
/// the chat starts; `older` is whether messages before them exist. `None`
/// declines (a pending fork, no working directory, a read that failed): the
/// caller reads the whole history.
pub async fn compose_window(
    deps: &dyn ChatManagerDeps,
    chat: &Chat,
    layout: &SegmentLayout,
    turns: usize,
    enough: Enough<'_>,
) -> Option<HistoryPage> {
    // An unsent fork's history comes from its source; the full compose owns it.
    if !matches!(deps.get_pending_fork(&chat.id), Ok(None)) {
        return None;
    }
    let reader = Reader {
        deps,
        chat,
        layout,
        cwd: native_cwd(deps, chat)?,
        turns,
    };
    let mut whole: HashMap<String, HashMap<String, Vec<ChatMessage>>> = HashMap::new();
    let mut tail: Vec<ChatMessage> = Vec::new();
    for (index, segment) in layout.segments.iter().enumerate().rev() {
        let slice = match layout.native(&segment.native_session_ref) {
            None => Vec::new(),
            Some(native) => match reader.page(native, segment, &tail, enough).await? {
                Some(page) if page.older => {
                    let mut messages = page.messages;
                    messages.extend(tail);
                    return Some(HistoryPage {
                        messages,
                        older: true,
                    });
                }
                Some(page) => page.messages,
                None => reader.whole_slice(native, segment, &mut whole).await?,
            },
        };
        tail.splice(0..0, slice);
        if index > 0
            && let Some(divider) = divider_for(&chat.id, layout, &segment.id, &|adapter_id| {
                deps.adapter_fork_info(adapter_id).name
            })
        {
            tail.insert(0, divider);
        }
        if enough(&tail) {
            return Some(HistoryPage {
                messages: tail,
                older: index > 0,
            });
        }
    }
    Some(HistoryPage {
        messages: tail,
        older: false,
    })
}

struct Reader<'a> {
    deps: &'a dyn ChatManagerDeps,
    chat: &'a Chat,
    layout: &'a SegmentLayout,
    cwd: String,
    turns: usize,
}

impl Reader<'_> {
    fn session(&self, native: &NativeSessionRecord) -> Option<Arc<dyn AdapterSession>> {
        native_session(self.deps, self.chat, &self.cwd, native, None)
    }

    /// The segment's slice as `compose` would build it from `messages`.
    fn slice(
        &self,
        native: &NativeSessionRecord,
        segment: &SegmentRecord,
        messages: Vec<ChatMessage>,
    ) -> Vec<ChatMessage> {
        let messages = remap_history_for(messages, &self.chat.id);
        slices_of(self.layout, native, messages)
            .remove(&segment.id)
            .unwrap_or_default()
    }

    /// The segment's newest messages from the adapter's pages, ahead of
    /// `tail`. `Some(None)` when this native session must be read whole
    /// instead; `None` when the read failed.
    async fn page(
        &self,
        native: &NativeSessionRecord,
        segment: &SegmentRecord,
        tail: &[ChatMessage],
        enough: Enough<'_>,
    ) -> Option<Option<HistoryPage>> {
        let segments = segments_on(self.layout, native);
        if !pageable(native, segment, &segments) {
            return Some(None);
        }
        let Some(session) = self.session(native) else {
            // `compose` reads nothing from a session it cannot create.
            return Some(Some(HistoryPage {
                messages: Vec::new(),
                older: false,
            }));
        };
        if !session.will_page_history().await {
            return Some(None);
        }
        let shared = segments.len() > 1;
        let at_start = |raw: &[ChatMessage]| crossed_start(raw, segment, &segments);
        let probe = |raw: &[ChatMessage]| {
            let crossed = at_start(raw);
            if shared || crossed {
                return crossed;
            }
            let mut composed = self.slice(native, segment, raw.to_vec());
            composed.extend_from_slice(tail);
            enough(&composed)
        };
        let request = WindowRequest {
            turns: self.turns,
            enough: &probe,
        };
        match session.load_history_window(request).await {
            Ok(page) => Some(page.and_then(|page| {
                let crossed_start = at_start(&page.messages);
                // The adapter may stop at its page cap before it reaches the handoff.
                if shared && page.older && !crossed_start {
                    return None;
                }
                Some(HistoryPage {
                    messages: self.slice(native, segment, page.messages),
                    older: page.older && !crossed_start,
                })
            })),
            Err(error) => {
                tracing::debug!(%error, chat_id = %self.chat.id, native = %native.id, "segment window read failed");
                None
            }
        }
    }

    /// The segment's whole slice, loading its native session in full once
    /// for every segment it backs.
    async fn whole_slice(
        &self,
        native: &NativeSessionRecord,
        segment: &SegmentRecord,
        whole: &mut HashMap<String, HashMap<String, Vec<ChatMessage>>>,
    ) -> Option<Vec<ChatMessage>> {
        if !whole.contains_key(&native.id) {
            let messages = match self.session(native) {
                Some(session) => match session.load_history().await {
                    Ok(history) => remap_history_for(history, &self.chat.id),
                    Err(_) => {
                        tracing::debug!(chat_id = %self.chat.id, "segment history read failed");
                        return None;
                    }
                },
                None => Vec::new(),
            };
            whole.insert(native.id.clone(), slices_of(self.layout, native, messages));
        }
        Some(
            whole
                .get_mut(&native.id)
                .and_then(|slices| slices.remove(&segment.id))
                .unwrap_or_default(),
        )
    }
}

fn pageable(
    native: &NativeSessionRecord,
    segment: &SegmentRecord,
    segments: &[&SegmentRecord],
) -> bool {
    native.borrowed_from_chat_id.is_none()
        && (segments.len() == 1
            || (segments.last().is_some_and(|last| last.id == segment.id)
                && segment.start_marker.as_deref() == Some(segment.id.as_str())))
}

fn crossed_start(
    raw: &[ChatMessage],
    segment: &SegmentRecord,
    segments: &[&SegmentRecord],
) -> bool {
    if segments.len() == 1 {
        return copied_start(raw, segment).is_some();
    }
    raw.iter()
        .any(|message| opened_segment(message, segments) == Some(segment.id.as_str()))
}
