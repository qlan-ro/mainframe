//! Command and attachment tags carried by normalized transcripts.

// ── hand-rolled tag helpers ─────────────────────────────────────────────────

/// `<open>[^<]*<close>` — remove every non-overlapping occurrence (regex `g`).
fn replace_tag_all(text: &str, open: &str, close: &str) -> String {
    let mut out = String::new();
    let mut i = 0;
    while i < text.len() {
        if text[i..].starts_with(open) {
            let after = i + open.len();
            let rest = &text[after..];
            if let Some(lt) = rest.find('<')
                && rest[lt..].starts_with(close)
            {
                i = after + lt + close.len();
                continue;
            }
        }
        let ch = text[i..].chars().next().unwrap_or('\0');
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

/// `<open>([^<]*)<close>` — capture the (slash-stripped) inner text of the first match.
fn capture_tag(text: &str, open: &str, close: &str, strip_leading_slash: bool) -> Option<String> {
    let oi = text.find(open)?;
    let after = oi + open.len();
    let mut rest = &text[after..];
    if strip_leading_slash && rest.starts_with('/') {
        rest = &rest[1..];
    }
    let lt = rest.find('<')?;
    if !rest[lt..].starts_with(close) {
        return None;
    }
    Some(rest[..lt].to_string())
}

pub struct ParsedCommand {
    pub command_name: String,
    pub user_text: String,
}

/// The CLI writes a slash command as a message that opens with its envelope;
/// a prompt that only quotes the tags is the user's own text.
pub(crate) fn parse_command_message(text: &str) -> Option<ParsedCommand> {
    let body = text.trim_start();
    if !body.starts_with("<command-name>") && !body.starts_with("<command-message>") {
        return None;
    }
    // COMMAND_NAME_RE = /<command-name>\/?([^<]*)<\/command-name>/
    let command_name = capture_tag(text, "<command-name>", "</command-name>", true)?;

    // /<command-args>([^<]*)<\/command-args>/
    let command_args = capture_tag(text, "<command-args>", "</command-args>", false)
        .map(|s| s.trim().to_string())
        .unwrap_or_default();

    let user_text = {
        let s = replace_tag_all(text, "<command-message>", "</command-message>");
        let s = replace_tag_all(&s, "<command-name>", "</command-name>");
        let s = replace_tag_all(&s, "<command-args>", "</command-args>");
        let s = replace_tag_all(&s, "<local-command-caveat>", "</local-command-caveat>");
        let s = replace_tag_all(&s, "<local-command-stdout>", "</local-command-stdout>");
        s.trim().to_string()
    };

    Some(ParsedCommand {
        command_name,
        user_text: if command_args.is_empty() {
            user_text
        } else {
            command_args
        },
    })
}

pub(crate) fn decode_xml_attr(value: &str) -> String {
    value
        .replace("&quot;", "\"")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
}

#[path = "message_parsing_attachments.rs"]
mod attachments;
pub(crate) use attachments::parse_attached_file_path_tags;

const IMAGE_NOTE_OPEN: &str = "[Image:";

/// A fixed-template note the CLI injects after an attached image.
/// Pattern: `\[Image:\s*original\s+\d+x\d+,\s*displayed at\s+\d+x\d+\.\s*Multiply
/// coordinates by\s+[0-9.]+\s+to map to original image\.\]`
fn strip_image_coordinate_note(text: &str) -> String {
    if !text.contains(IMAGE_NOTE_OPEN) {
        return text.to_string();
    }
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        if let Some(end) = match_image_note(&chars, i) {
            i = end;
            continue;
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

fn match_image_note(c: &[char], start: usize) -> Option<usize> {
    let mut i = start;

    i = lit(c, i, IMAGE_NOTE_OPEN)?;
    i = ws_star(c, i);
    i = lit(c, i, "original")?;
    i = ws_plus(c, i)?;
    i = digits(c, i)?;
    i = lit(c, i, "x")?;
    i = digits(c, i)?;
    i = lit(c, i, ",")?;
    i = ws_star(c, i);
    i = lit(c, i, "displayed at")?;
    i = ws_plus(c, i)?;
    i = digits(c, i)?;
    i = lit(c, i, "x")?;
    i = digits(c, i)?;
    i = lit(c, i, ".")?;
    i = ws_star(c, i);
    i = lit(c, i, "Multiply coordinates by")?;
    i = ws_plus(c, i)?;
    i = num(c, i)?;
    i = ws_plus(c, i)?;
    i = lit(c, i, "to map to original image")?;
    i = lit(c, i, ".")?;
    i = lit(c, i, "]")?;
    Some(i)
}

/// A reply to a Mainframe command opens with the response tag the command asked
/// for (`mainframe-services` `wrap_mainframe_command`). Only a leading tag is
/// one; a tag later in the text is prose about it and stays.
pub(crate) fn strip_mainframe_command_tags(text: &str) -> String {
    let body = text.trim_start();
    if !body.starts_with(COMMAND_TAG) {
        return text.trim().to_string();
    }
    if let Some(captured) = capture_mainframe_response(body) {
        return captured.trim().to_string();
    }
    remove_mainframe_wrapper(body).trim().to_string()
}

const COMMAND_TAG: &str = "<mainframe-command";

/// The name in the envelope a Mainframe command goes out in.
pub(crate) fn mainframe_command_name(text: &str) -> Option<String> {
    let attrs = text.strip_prefix(COMMAND_TAG)?.strip_prefix(" name=\"")?;
    attrs.split_once('"').map(|(name, _)| decode_xml_attr(name))
}

fn capture_mainframe_response(text: &str) -> Option<&str> {
    const TAG: &str = "<mainframe-command-response";
    const CLOSE: &str = "</mainframe-command-response>";
    let after_tag = text.find(TAG)? + TAG.len();
    let content_start = after_tag + text[after_tag..].find('>')? + 1;
    let close_rel = text[content_start..].find(CLOSE)?;
    Some(&text[content_start..content_start + close_rel])
}

/// Streaming-safe: a leading wrapper whose open tag or body has not closed
/// yet drops to the end of input, so a chunk boundary never leaks it.
fn remove_mainframe_wrapper(text: &str) -> String {
    const CLOSE: &str = "</mainframe-command>";
    let Some(tag_start) = text.find(COMMAND_TAG) else {
        return text.to_string();
    };
    let after_tag = tag_start + COMMAND_TAG.len();
    let Some(gt) = text[after_tag..].find('>') else {
        return text[..tag_start].to_string();
    };
    let content_start = after_tag + gt + 1;
    let Some(close_rel) = text[content_start..].find(CLOSE) else {
        return text[..tag_start].to_string();
    };
    let close_end = content_start + close_rel + CLOSE.len();
    let mut out = String::with_capacity(text.len());
    out.push_str(&text[..tag_start]);
    out.push_str(&text[close_end..]);
    out
}

#[cfg(test)]
#[path = "message_parsing_tests.rs"]
mod tests;

fn lit(c: &[char], i: usize, s: &str) -> Option<usize> {
    let mut j = i;
    for expected in s.chars() {
        if c.get(j) != Some(&expected) {
            return None;
        }
        j += 1;
    }
    Some(j)
}

fn ws_star(c: &[char], mut i: usize) -> usize {
    while i < c.len() && c[i].is_whitespace() {
        i += 1;
    }
    i
}

fn ws_plus(c: &[char], i: usize) -> Option<usize> {
    if i < c.len() && c[i].is_whitespace() {
        Some(ws_star(c, i))
    } else {
        None
    }
}

fn digits(c: &[char], i: usize) -> Option<usize> {
    let mut j = i;
    while j < c.len() && c[j].is_ascii_digit() {
        j += 1;
    }
    if j > i { Some(j) } else { None }
}

fn num(c: &[char], i: usize) -> Option<usize> {
    // [0-9.]+
    let mut j = i;
    while j < c.len() && (c[j].is_ascii_digit() || c[j] == '.') {
        j += 1;
    }
    if j > i { Some(j) } else { None }
}
