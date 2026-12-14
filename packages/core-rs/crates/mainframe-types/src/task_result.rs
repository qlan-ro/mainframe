/// The tasks whose results a message is made of: every block a
/// `<mainframe-task-result task="…" chat="…" status="…" effort="…">…</…>`
/// (no effort when unknown), or none.
pub fn task_results(text: &str) -> Vec<String> {
    task_result_statuses(text)
        .into_iter()
        .map(|(task, _)| task)
        .collect()
}

const CLOSE: &str = "</mainframe-task-result>";

/// [`task_results`], with the status each result carries. A result's text
/// can quote the markers: a nested block opens on its own line inside it, and
/// a closing tag within a later line is text. A closing tag that starts its
/// line, or shares the block's opening line, ends the block, and anything but
/// another block after it makes the message the user's own words. The
/// TypeScript client agrees.
pub fn task_result_statuses(text: &str) -> Vec<(String, String)> {
    let text = text.trim_matches(is_js_whitespace);
    let mut results = Vec::new();
    let mut at = 0;
    while at < text.len() {
        let Some((tag, len)) = opening(&text[at..]) else {
            return Vec::new();
        };
        let Some(close) = block_end(text, at + len) else {
            return Vec::new();
        };
        results.push(tag);
        at = text.len()
            - text[close + CLOSE.len()..]
                .trim_start_matches(is_js_whitespace)
                .len();
    }
    results
}

/// Where the block whose body starts at `from` closes, or `None` when it
/// never does or prose follows its boundary.
fn block_end(text: &str, from: usize) -> Option<usize> {
    let mut depth = 1usize;
    let mut scanned = from;
    let mut opening_line = true;
    for (offset, _) in text[from..].match_indices('<') {
        let at = from + offset;
        // Only the stretch since the previous '<' is searched, so long lines stay linear.
        let own_line = text[scanned..at].rfind('\n').is_some_and(|newline| {
            opening_line = false;
            text[scanned + newline..at].chars().all(is_js_whitespace)
        });
        scanned = at;
        let tag = &text[at..];
        if !tag.starts_with(CLOSE) {
            if own_line && opening(tag).is_some() {
                depth += 1;
            }
            continue;
        }
        depth -= 1;
        if depth > 0 {
            continue;
        }
        let boundary = own_line || opening_line;
        let rest = text[at + CLOSE.len()..].trim_start_matches(is_js_whitespace);
        if rest.is_empty() || (boundary && opening(rest).is_some()) {
            return Some(at);
        }
        if boundary {
            return None;
        }
        depth = 1;
    }
    None
}

/// The task and status of the valid opening tag `text` starts with, and the tag's length.
fn opening(text: &str) -> Option<((String, String), usize)> {
    let open = text.strip_prefix("<mainframe-task-result task=\"")?;
    let (task, after) = open.split_once('"')?;
    let after = after.strip_prefix(" chat=\"")?;
    let (chat, after) = after.split_once('"')?;
    let after = after.strip_prefix(" status=\"")?;
    let (status, after) = after.split_once('"')?;
    let (effort, after) = match after.strip_prefix(" effort=\"") {
        Some(after) => after.split_once('"').map(|(e, rest)| (Some(e), rest))?,
        None => (None, after),
    };
    let len = text.len() - after.strip_prefix('>')?.len();
    let valid_id = |id: &str, max: usize| {
        (1..=max).contains(&id.len())
            && id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    };
    let valid_word =
        |word: &str| !word.is_empty() && word.chars().all(|c| c.is_ascii_lowercase() || c == '_');
    (valid_id(task, 128)
        && valid_id(chat, 64)
        && valid_word(status)
        && effort.is_none_or(valid_word))
    .then(|| ((task.to_string(), status.to_string()), len))
}

// ECMAScript WhiteSpace and LineTerminator characters used by String.prototype.trim.
fn is_js_whitespace(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200a}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202f}'
                | '\u{205f}'
                | '\u{3000}'
                | '\u{feff}'
    )
}

/// The container's text blocks form one or more task results.
pub fn is_task_result<'a>(blocks: impl IntoIterator<Item = Option<&'a str>>) -> bool {
    let mut blocks = blocks.into_iter().flatten();
    let Some(first) = blocks.next() else {
        return false;
    };
    if let Some(second) = blocks.next() {
        let text: String = [first, second].into_iter().chain(blocks).collect();
        return !task_results(&text).is_empty();
    }
    !task_results(first).is_empty()
}

#[cfg(test)]
#[path = "task_result_tests.rs"]
mod tests;
