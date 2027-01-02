use super::display_helpers::with_parent_id;
use super::message_parsing::parse_attached_file_path_tags;
use mainframe_types::chat::MessageContent;
use mainframe_types::content::LeafContent;
use mainframe_types::display::DisplayContent;
use serde_json::{Value, json};
use std::collections::HashMap;

/// A prompt in the words the transcript shows, or `None` when it shows none. A
/// provider's history also holds the tags the message went out with: attached
/// file paths and the envelope of a command.
#[must_use]
pub fn shown_prompt(text: &str) -> Option<String> {
    let clean = parse_attached_file_path_tags(text).clean_text;
    if let Some(name) = super::message_parsing::mainframe_command_name(&clean) {
        return Some(format!("/{name}"));
    }
    let mut shown = Vec::new();
    let decoders = crate::decoders::MainframeDecoders;
    convert_user_text(text, &None, &mut shown, &mut HashMap::new(), &decoders);
    shown.into_iter().find_map(|content| match content {
        DisplayContent::Leaf(LeafContent::Text { text, .. }) => Some(text),
        _ => None,
    })
}

/// Whether `text` holds the tag of a file attached to the prompt.
#[must_use]
pub fn names_attached_file(text: &str) -> bool {
    !parse_attached_file_path_tags(text).files.is_empty()
}

#[must_use]
pub fn attached_file_names(text: &str) -> Vec<String> {
    parse_attached_file_path_tags(text)
        .files
        .into_iter()
        .filter_map(|file| Some(file.get("name")?.as_str()?.to_owned()))
        .collect()
}

pub(crate) fn convert_user_content(
    content: &[MessageContent],
    decoders: &dyn crate::ToolResultDecoders,
) -> (Vec<DisplayContent>, HashMap<String, Value>) {
    let mut metadata: HashMap<String, Value> = HashMap::new();
    let mut display_content: Vec<DisplayContent> = Vec::new();

    for block in content {
        match block {
            MessageContent::Leaf(LeafContent::Text {
                text,
                parent_tool_use_id,
            }) => {
                convert_user_text(
                    text,
                    parent_tool_use_id,
                    &mut display_content,
                    &mut metadata,
                    decoders,
                );
            }
            MessageContent::Leaf(LeafContent::Image {
                media_type,
                data,
                parent_tool_use_id,
            }) => {
                display_content.push(DisplayContent::Leaf(LeafContent::Image {
                    media_type: media_type.clone(),
                    data: data.clone(),
                    parent_tool_use_id: with_parent_id(parent_tool_use_id),
                }));
            }
            MessageContent::Leaf(link @ LeafContent::ResourceLink { .. }) => {
                display_content.push(DisplayContent::Leaf(link.clone()));
            }
            _ => {}
        }
    }

    (display_content, metadata)
}

fn convert_user_text(
    text: &str,
    parent_tool_use_id: &Option<String>,
    display_content: &mut Vec<DisplayContent>,
    metadata: &mut HashMap<String, Value>,
    decoders: &dyn crate::ToolResultDecoders,
) {
    if text.is_empty() || text.starts_with("[Request interrupted") {
        return;
    }

    let text = take_attached_files(text, metadata);
    if parse_user_command(
        &text,
        parent_tool_use_id,
        display_content,
        metadata,
        decoders,
    ) {
        return;
    }

    if !text.is_empty() {
        display_content.push(DisplayContent::Leaf(LeafContent::Text {
            text,
            parent_tool_use_id: with_parent_id(parent_tool_use_id),
        }));
    }
}

/// Moves the attached files `text` names into `metadata`; a command's
/// arguments can hold them too.
fn take_attached_files(text: &str, metadata: &mut HashMap<String, Value>) -> String {
    let parsed = parse_attached_file_path_tags(text);
    if parsed.files.is_empty() {
        return text.to_string();
    }
    if let Some(Value::Array(files)) = metadata.get_mut("attachedFiles") {
        files.extend(parsed.files);
    } else {
        metadata.insert("attachedFiles".into(), Value::Array(parsed.files));
    }
    parsed.clean_text
}

fn parse_user_command(
    text: &str,
    parent_tool_use_id: &Option<String>,
    display_content: &mut Vec<DisplayContent>,
    metadata: &mut HashMap<String, Value>,
    decoders: &dyn crate::ToolResultDecoders,
) -> bool {
    if let Some(cmd_info) = decoders.parse_command(text) {
        // Only synthesize a user bubble when the raw text includes a
        // <command-message> tag (present exclusively for user-typed slash
        // commands). Bare <command-name>…</command-name> echoes are internal
        // CLI metadata → suppressed.
        if !text.contains("<command-message>") {
            return true;
        }

        metadata.insert(
            "command".to_string(),
            json!({ "name": cmd_info.command_name, "userText": cmd_info.user_text }),
        );
        metadata.insert("cleanText".to_string(), json!(cmd_info.user_text));
        let args = cmd_info.user_text.trim();
        let rendered = if !args.is_empty() {
            format!("/{} {}", cmd_info.command_name, args)
        } else {
            format!("/{}", cmd_info.command_name)
        };
        display_content.push(DisplayContent::Leaf(LeafContent::Text {
            text: rendered,
            parent_tool_use_id: with_parent_id(parent_tool_use_id),
        }));
        return true;
    }

    false
}
