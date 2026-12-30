use crate::project_bots::strip_instructions;

/// The tasks whose results a message is made of: every block a
/// `<mainframe-task-result task="…" chat="…" status="…" effort="…">…</…>`
/// (no effort when unknown), or none.
pub fn task_results(text: &str) -> Vec<String> {
    task_result_statuses(text)
        .into_iter()
        .map(|(task, _)| task)
        .collect()
}

const OPEN: &str = "<mainframe-task-result ";
const CLOSE: &str = "</mainframe-task-result>";

/// [`task_results`], with the status each result carries. A result's text
/// can quote the markers: valid blocks nest wherever they open, and a marker
/// inside an inline code span is text. Only whitespace may sit between
/// blocks, so prose beside a complete block makes the message the user's own
/// words. The TypeScript client agrees.
pub fn task_result_statuses(text: &str) -> Vec<(String, String)> {
    let text = text.trim_matches(is_js_whitespace);
    let mut results = Vec::new();
    let mut block = None;
    let mut depth = 0usize;
    let mut quoted = false;
    let mut scanned = 0;
    for (at, _) in text.match_indices('<') {
        let tag = &text[at..];
        let is_close = tag.starts_with(CLOSE);
        if !is_close && !tag.starts_with(OPEN) {
            continue;
        }
        let between = &text[scanned..at];
        scanned = at;
        if block.is_none() {
            let blank = between.chars().all(is_js_whitespace);
            let Some((open, len)) = opening(tag).filter(|_| blank) else {
                return Vec::new();
            };
            block = Some(open);
            (depth, quoted, scanned) = (1, false, at + len);
            continue;
        }
        quoted = in_code_span(quoted, between);
        if quoted {
            continue;
        }
        if !is_close {
            depth += usize::from(opening(tag).is_some());
            continue;
        }
        depth -= 1;
        if depth == 0 {
            results.extend(block.take());
            scanned = at + CLOSE.len();
        }
    }
    if block.is_some() || !text[scanned..].chars().all(is_js_whitespace) {
        return Vec::new();
    }
    results
}

/// Whether an inline code span is open after `between`, given whether one was open before it.
fn in_code_span(open: bool, between: &str) -> bool {
    let line = between.rfind('\n');
    let ticks = between[line.map_or(0, |n| n + 1)..].matches('`').count();
    (line.is_none() && open) != (ticks % 2 == 1)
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

/// The container's text blocks form one or more task results, behind any
/// private text the turn carried.
pub fn is_task_result<'a>(blocks: impl IntoIterator<Item = Option<&'a str>>) -> bool {
    let mut blocks = blocks.into_iter().flatten().map(strip_instructions);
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
