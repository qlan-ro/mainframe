use std::path::Path;

use mainframe_types::chat::{ChatMessage, ChatMessageType};

use crate::generated_image;
use crate::history::make_message;
use crate::image_generation_render::image_content;
use crate::item_types::{ImageGenerationItem, ThreadItem};

pub(crate) async fn load_turn_images(
    turns: &mut [crate::types::ThreadReadTurn],
    thread: &str,
    home: Option<&Path>,
) {
    load_images(turns.iter_mut().flat_map(|t| &mut t.items), thread, home).await;
}

pub(crate) async fn load_images<'a>(
    items: impl Iterator<Item = &'a mut ThreadItem>,
    thread: &str,
    home: Option<&Path>,
) {
    for item in items {
        if let ThreadItem::ImageGeneration(img) = item
            && img.needs_file()
        {
            generated_image::load(img, thread, home).await;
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
