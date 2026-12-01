use super::{decode_xml_attr, strip_image_coordinate_note};
use serde_json::{Value, json};
use std::collections::HashMap;

pub struct AttachedFilePaths {
    pub files: Vec<Value>,
    pub clean_text: String,
}

fn parse_attributes(mut attrs: &str) -> HashMap<&str, &str> {
    let mut attributes = HashMap::new();
    while let Some((key, value)) = attrs.trim_start().split_once('=') {
        let value = value.trim_start();
        let (value, rest) = if let Some(quoted) = value.strip_prefix('"') {
            let Some(pair) = quoted.split_once('"') else {
                break;
            };
            pair
        } else {
            let end = value.find(char::is_whitespace).unwrap_or(value.len());
            value.split_at(end)
        };
        attributes.insert(key.trim_end(), value);
        attrs = rest;
    }
    attributes
}

fn attachment_metadata(attrs: &str) -> Option<Value> {
    let attributes = parse_attributes(attrs);
    let name = decode_xml_attr(attributes.get("name").filter(|name| !name.is_empty())?);
    let mut entry = json!({ "name": name });
    if let Some(id) = attributes.get("path").and_then(|path| attachment_id(path))
        && let Some(media_type) = attributes.get("media_type")
    {
        entry["id"] = json!(id);
        entry["kind"] = json!("file");
        entry["mediaType"] = json!(decode_xml_attr(media_type));
        if let Some(size) = attributes
            .get("size_bytes")
            .and_then(|size| size.parse::<u64>().ok())
        {
            entry["sizeBytes"] = json!(size);
        }
    }
    Some(entry)
}

fn attachment_id(path: &str) -> Option<&str> {
    let (parent, file) = path.rsplit_once('/')?;
    let mut components = parent.rsplit('/');
    if components.next()? != "files"
        || components.next()?.is_empty()
        || components.next()? != "attachments"
    {
        return None;
    }
    // AttachmentStore materializes each file under its 21-character Nano ID.
    let id = file.get(..21)?;
    (file.as_bytes().get(21) == Some(&b'-')
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_')))
    .then_some(id)
}

pub(crate) fn parse_attached_file_path_tags(text: &str) -> AttachedFilePaths {
    // ATTACHED_FILE_PATH_RE = /<attached_file_path\s+([^>]+?)\/?>/g
    let mut files: Vec<Value> = Vec::new();
    let mut out = String::new();
    let mut i = 0;
    const OPEN: &str = "<attached_file_path";
    while i < text.len() {
        if text[i..].starts_with(OPEN) {
            let after = i + OPEN.len();
            let rest = &text[after..];
            // require \s+
            let ws_len = rest.chars().take_while(|c| c.is_whitespace()).count();
            let ws_bytes: usize = rest.chars().take(ws_len).map(|c| c.len_utf8()).sum();
            if ws_len >= 1
                && let Some(gt) = rest[ws_bytes..].find('>')
                && gt >= 1
            {
                let mut attrs = &rest[ws_bytes..ws_bytes + gt];
                // `\/?>` — an optional trailing slash is not part of the capture.
                if attrs.ends_with('/') {
                    attrs = &attrs[..attrs.len() - 1];
                }
                if let Some(entry) = attachment_metadata(attrs) {
                    files.push(entry);
                }
                i = after + ws_bytes + gt + 1; // consume through '>'
                continue;
            }
        }
        let ch = text[i..].chars().next().unwrap_or('\0');
        out.push(ch);
        i += ch.len_utf8();
    }

    let clean_text = strip_image_coordinate_note(&out).trim().to_string();
    AttachedFilePaths { files, clean_text }
}
