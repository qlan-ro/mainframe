//! The live half of the parity tests: a chat driven the way a running one is.

use std::sync::{Arc, Mutex};

use mainframe_chat::chat_surface::{ChatSurface, ChatSurfaceEvent};
use mainframe_chat::{event_handler::EventHandler, message_cache::MessageCache};
use mainframe_types::display::{DisplayMessage, ToolCategories};

/// Records the last `DisplayRevision` snapshot: the display list the live
/// facade encodes from.
#[derive(Default)]
pub struct LastRevision(Mutex<Option<Vec<DisplayMessage>>>);

impl LastRevision {
    pub fn messages(&self) -> Vec<DisplayMessage> {
        self.0.lock().unwrap().clone().unwrap_or_default()
    }
}

impl ChatSurface for LastRevision {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        if let ChatSurfaceEvent::DisplayRevision { delta, .. } = event {
            *self.0.lock().unwrap() = Some(delta.snapshot.materialize());
        }
    }
}

/// The live half: a real `EventHandler` over a real `MessageCache`, projected
/// incrementally exactly as a running chat is.
pub struct LiveChat {
    pub cache: Arc<Mutex<MessageCache>>,
    pub handler: EventHandler,
    pub surface: Arc<LastRevision>,
}

impl LiveChat {
    pub fn new(categories: ToolCategories) -> Self {
        let cache = Arc::new(Mutex::new(MessageCache::new()));
        let handler = mainframe_chat::test_support::presentation_handler(
            cache.clone(),
            || Box::new(mainframe_display::incremental::IncrementalProjector::new()),
            Some(categories),
        );
        let surface = Arc::new(LastRevision::default());
        handler.set_chat_surface(surface.clone());
        Self {
            cache,
            handler,
            surface,
        }
    }

    /// The user message the daemon's send path appends before the CLI sees
    /// it, under the id the send path gives it.
    pub fn send_user(&self, chat_id: &str, text: &str, id: &str) {
        let mut cache = self.cache.lock().unwrap();
        let message = cache.create_transient_message_with_vendor_id(
            chat_id,
            mainframe_types::chat::ChatMessageType::User,
            vec![mainframe_types::chat::MessageContent::Leaf(
                mainframe_types::content::LeafContent::Text {
                    text: text.to_string(),
                    parent_tool_use_id: None,
                },
            )],
            None,
            Some(id.to_string()),
        );
        cache.append(chat_id, message);
    }

    /// The display list a client would be shown now: the last revision the
    /// handler emitted, or a full projection of the cache when none was.
    pub fn display(&self, chat_id: &str, categories: &ToolCategories) -> Vec<DisplayMessage> {
        let last = self.surface.messages();
        if !last.is_empty() {
            return last;
        }
        let raw = self
            .cache
            .lock()
            .unwrap()
            .get(chat_id)
            .cloned()
            .unwrap_or_default();
        mainframe_display::display_pipeline::prepare_messages_for_client(&raw, Some(categories))
    }
}
