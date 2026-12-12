use std::collections::{HashMap, hash_map::Entry};
use std::path::Path;

use mainframe_types::chat::{ChatMessage, ChatMessageType};
use serde_json::json;

use crate::generated_image::{self, ImageBudget};
use crate::history::make_message;
use crate::image_generation_render::image_content;
use crate::item_types::{ImageGenerationItem, ThreadItem};
use crate::jsonrpc::JsonRpcClient;
use crate::types::ThreadReadResult;

pub(crate) struct HistoryImages<'a> {
    home: Option<&'a Path>,
    budget: ImageBudget,
    parents: HashMap<String, Option<String>>,
    pub(crate) depends_on_files: bool,
}

impl<'a> HistoryImages<'a> {
    pub(crate) fn new(home: Option<&'a Path>) -> Self {
        Self {
            home,
            budget: ImageBudget::default(),
            parents: HashMap::new(),
            depends_on_files: false,
        }
    }

    pub(crate) async fn load<'i>(
        &mut self,
        items: impl Iterator<Item = &'i mut ThreadItem>,
        thread: &str,
        temp: &JsonRpcClient,
    ) {
        for item in items {
            let ThreadItem::ImageGeneration(img) = item else {
                continue;
            };
            if !img.needs_file() {
                continue;
            }
            self.depends_on_files = true;
            let owner = if img.saved_in(thread) {
                thread
            } else {
                let parent = match self.parents.entry(thread.to_owned()) {
                    Entry::Occupied(entry) => entry.into_mut(),
                    Entry::Vacant(entry) => entry.insert(read_parent(temp, thread).await),
                };
                let Some(parent) = parent.as_deref().filter(|id| img.saved_in(id)) else {
                    continue;
                };
                parent
            };
            generated_image::load(img, owner, self.home, &mut self.budget).await;
        }
    }
}

async fn read_parent(temp: &JsonRpcClient, thread: &str) -> Option<String> {
    let params = json!({"threadId":thread,"includeTurns":false});
    let result = temp
        .request("thread/read", Some(params))
        .await
        .map_err(mainframe_adapter_api::AdapterError::from)
        .and_then(crate::session::de::<ThreadReadResult>);
    match result {
        Ok(read) => read.thread.fork_parent(thread).map(str::to_owned),
        Err(error) => {
            tracing::debug!(chat_id = thread, error = %error, "fork metadata unavailable");
            None
        }
    }
}

pub(crate) fn image_generation_message(
    img: &ImageGenerationItem,
    chat_id: &str,
) -> Option<ChatMessage> {
    let content = image_content(img);
    (!content.is_empty())
        .then(|| make_message(&img.id, chat_id, ChatMessageType::Assistant, content))
}
