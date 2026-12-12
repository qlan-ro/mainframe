use std::path::Path;
use std::sync::Arc;

use mainframe_adapter_api::SessionSink;
use mainframe_types::chat::MessageContent;

use crate::generated_image;
use crate::history::{image_block, text_block, vendor_metadata};
use crate::item_types::ImageGenerationItem;

pub(crate) fn handle_image_generation(
    mut img: ImageGenerationItem,
    sink: &Arc<dyn SessionSink>,
    thread: Option<&str>,
    home: Option<&Path>,
) {
    if img.needs_file()
        && let Some(thread) = thread
    {
        let thread = thread.to_owned();
        let home = home.map(Path::to_owned);
        let sink = sink.clone();
        tokio::spawn(async move {
            generated_image::load(
                &mut img,
                &thread,
                home.as_deref(),
                &mut generated_image::ImageBudget::default(),
            )
            .await;
            emit_image(&img, &sink);
        });
    } else {
        emit_image(&img, sink);
    }
}

fn emit_image(img: &ImageGenerationItem, sink: &Arc<dyn SessionSink>) {
    let content = image_content(img);
    if !content.is_empty() {
        sink.on_message(content, vendor_metadata(&img.id));
    }
}

pub(crate) fn image_content(img: &ImageGenerationItem) -> Vec<MessageContent> {
    let mut content = Vec::new();
    if let Some(prompt) = img
        .revised_prompt
        .as_deref()
        .filter(|p| !p.trim().is_empty())
    {
        content.push(text_block(prompt));
    }
    if let Some(data) = img.inline_result() {
        let media = media_type_from_extension(img.saved_path.as_deref().unwrap_or_default());
        content.push(image_block(media, data));
    }
    content
}

fn media_type_from_extension(path: &str) -> &'static str {
    let ext = std::path::Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => "application/octet-stream",
    }
}
