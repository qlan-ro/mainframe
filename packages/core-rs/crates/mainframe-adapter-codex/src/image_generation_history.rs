use std::path::Path;

use mainframe_types::chat::{ChatMessage, ChatMessageType};
use serde_json::json;
use tokio::sync::OnceCell;

use crate::generated_image::{self, ImageBudget};
use crate::history::make_message;
use crate::image_generation_render::image_content;
use crate::item_types::{ImageGenerationItem, ThreadItem};
use crate::jsonrpc::JsonRpcClient;
use crate::types::{ThreadReadResult, ThreadReadTurn};

pub(crate) struct HistoryImages<'a> {
    home: Option<&'a Path>,
    budget: ImageBudget,
    page_parent: OnceCell<Option<String>>,
    pub(crate) depends_on_files: bool,
}

impl<'a> HistoryImages<'a> {
    pub(crate) fn new(home: Option<&'a Path>) -> Self {
        Self {
            home,
            budget: ImageBudget::default(),
            page_parent: OnceCell::new(),
            depends_on_files: false,
        }
    }

    pub(crate) async fn load_page(
        &mut self,
        turns: &mut [ThreadReadTurn],
        thread: &str,
        temp: &JsonRpcClient,
    ) {
        let needs_parent = turns.iter().flat_map(|t| &t.items).any(|item| {
            matches!(item, ThreadItem::ImageGeneration(img) if img.needs_file() && !img.saved_in(thread))
        });
        let parent = if needs_parent {
            self.page_parent
                .get_or_init(|| read_parent(temp, thread))
                .await
                .clone()
        } else {
            None
        };
        self.load(
            turns.iter_mut().flat_map(|t| &mut t.items),
            thread,
            parent.as_deref(),
        )
        .await;
    }

    pub(crate) async fn load<'i>(
        &mut self,
        items: impl Iterator<Item = &'i mut ThreadItem>,
        thread: &str,
        parent: Option<&str>,
    ) {
        for item in items {
            if let ThreadItem::ImageGeneration(img) = item
                && img.needs_file()
            {
                self.depends_on_files = true;
                let owner = parent.filter(|id| img.saved_in(id)).unwrap_or(thread);
                generated_image::load(img, owner, self.home, &mut self.budget).await;
            }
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
