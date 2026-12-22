//! The HTML document each chat's agent is writing right now, so clients can render it as
//! it grows. One per chat, in memory only: it goes once the call that wrote it returns, when
//! the saved file or the published preview takes over, or its turn ends.

use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use mainframe_adapter_api::adapter::HtmlStreamEvent;
use mainframe_types::sync::LockExt as _;
use tokio::sync::watch;

/// Text past this is not kept: a finished file has no such limit and replaces the stream.
const MAX_LIVE_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LiveHtmlText {
    pub html: String,
    pub finished: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LiveHtmlInfo {
    pub tool_call_id: String,
    pub path: Option<String>,
}

struct Document {
    info: LiveHtmlInfo,
    session: String,
    text: watch::Sender<LiveHtmlText>,
}

#[derive(Default)]
pub struct LiveHtml {
    enabled: AtomicBool,
    documents: Mutex<HashMap<String, Document>>,
}

impl LiveHtml {
    /// Whether HTML files render in the chat by themselves (`general.autoHtmlPreviews`).
    /// Off, a document is still kept, for a viewer who opens it.
    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Relaxed);
    }

    /// Applies one stream event; reports whether the chat now writes a different document.
    pub fn apply(&self, chat_id: &str, session: &str, event: HtmlStreamEvent) -> bool {
        let mut documents = self.documents.lock_recover();
        match event {
            HtmlStreamEvent::Started { tool_call_id, path } => {
                let document = Document {
                    info: LiveHtmlInfo { tool_call_id, path },
                    session: session.to_string(),
                    text: watch::Sender::default(),
                };
                documents.insert(chat_id.to_string(), document);
                return true;
            }
            HtmlStreamEvent::Appended(text) => {
                if let Some(document) = documents.get(chat_id) {
                    document.text.send_modify(|state| {
                        if state.html.len() + text.len() > MAX_LIVE_BYTES {
                            state.finished = true;
                        }
                        if !state.finished {
                            state.html.push_str(&text);
                        }
                    });
                }
            }
            HtmlStreamEvent::Finished => {
                if let Some(document) = documents.get(chat_id) {
                    document.text.send_modify(|state| state.finished = true);
                }
            }
        }
        false
    }

    /// Drops the document `session` was writing, only that of `call` when given; reports
    /// whether there was one.
    pub(crate) fn clear(&self, chat_id: &str, session: &str, call: Option<&str>) -> bool {
        let mut documents = self.documents.lock_recover();
        let owned = documents.get(chat_id).is_some_and(|document| {
            document.session == session
                && call.is_none_or(|call| document.info.tool_call_id == call)
        });
        owned && documents.remove(chat_id).is_some()
    }

    pub fn current(&self, chat_id: &str) -> Option<LiveHtmlInfo> {
        self.documents
            .lock_recover()
            .get(chat_id)
            .map(|document| document.info.clone())
    }

    /// Follows the text of `tool_call_id`'s document. The receiver closes when it is dropped.
    pub fn follow(
        &self,
        chat_id: &str,
        tool_call_id: &str,
    ) -> Option<watch::Receiver<LiveHtmlText>> {
        self.documents
            .lock_recover()
            .get(chat_id)
            .filter(|document| document.info.tool_call_id == tool_call_id)
            .map(|document| document.text.subscribe())
    }
}

#[cfg(test)]
#[path = "live_html_tests.rs"]
mod tests;
