use super::bot_exchanges::{self, Exchange, Loss};
use crate::routes::branch_sources::visible;
use mainframe_types::{
    chat::{ChatMessage, ChatMessageType, MessageContent},
    content::LeafContent,
    private_fork::ForkRole,
};

fn names(message: &ChatMessage) -> Vec<String> {
    let mut files = Vec::new();
    let mut images = 0;
    for part in &message.content {
        match part {
            MessageContent::Leaf(LeafContent::Text {
                text,
                parent_tool_use_id: None,
            }) => files.extend(mainframe_display::attached_file_names(text)),
            MessageContent::Leaf(LeafContent::Image {
                parent_tool_use_id: None,
                ..
            }) => images += 1,
            _ => {}
        }
    }
    let named_images = merge_metadata(&mut files, message);
    files.extend((named_images..images).map(|_| "Image".to_owned()));
    files
        .into_iter()
        .map(|name| {
            name.rsplit(['/', '\\'])
                .next()
                .unwrap_or("File")
                .replace(['\r', '\n'], " ")
        })
        .collect()
}

fn merge_metadata(files: &mut Vec<String>, message: &ChatMessage) -> usize {
    let mut named_images = 0;
    if let Some(meta) = &message.metadata {
        for key in ["attachments", "attachedFiles"] {
            let Some(items) = meta.get(key).and_then(|v| v.as_array()) else {
                continue;
            };
            let mut remaining = files.clone();
            for item in items {
                let image = item["kind"] == "image"
                    || item["mediaType"]
                        .as_str()
                        .is_some_and(|t| t.starts_with("image/"));
                let name = item["name"]
                    .as_str()
                    .filter(|n| !n.is_empty())
                    .unwrap_or(if image { "Image" } else { "File" });
                if let Some(index) = remaining.iter().position(|n| n == name) {
                    remaining.swap_remove(index);
                } else {
                    files.push(name.to_owned());
                    named_images += usize::from(image);
                }
            }
        }
    }
    named_images
}

pub(super) fn annotate(mut text: String, role: ForkRole, message: &ChatMessage) -> String {
    if role == ForkRole::User {
        for name in names(message) {
            text.push_str("\n[Attachment left behind: ");
            text.push_str(&name);
            text.push(']');
        }
    }
    text
}

pub(super) fn losses(messages: &[ChatMessage], exchanges: &[Exchange]) -> Vec<Loss> {
    let mut lost = bot_exchanges::losses(exchanges);
    let prompts = messages
        .iter()
        .filter(|m| m.r#type == ChatMessageType::User && visible(m));
    lost.extend(
        prompts
            .flat_map(names)
            .map(|name| Loss::Attachment { name }),
    );
    lost
}
