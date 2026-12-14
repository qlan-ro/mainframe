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

/// [`task_results`], with the status each result carries. A result's text can
/// quote the markers, so a block ends only where the message does or where
/// another valid opening follows a closing tag; the TypeScript client agrees.
pub fn task_result_statuses(text: &str) -> Vec<(String, String)> {
    let text = text.trim_matches(is_js_whitespace);
    if !text.starts_with(OPEN) || !text.ends_with(CLOSE) {
        return Vec::new();
    }
    let opens: Vec<_> = text
        .match_indices(OPEN)
        .filter(|&(at, _)| {
            at == 0
                || text[..at]
                    .trim_end_matches(is_js_whitespace)
                    .ends_with(CLOSE)
        })
        .filter_map(|(at, _)| opening(&text[at..]).map(|tag| (at, tag)))
        .collect();
    match opens.first() {
        Some((0, _)) => opens.into_iter().map(|(_, tag)| tag).collect(),
        _ => Vec::new(),
    }
}

/// The task and status of the valid opening tag `text` starts with.
fn opening(text: &str) -> Option<(String, String)> {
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
    after.strip_prefix('>')?;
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
    .then(|| (task.to_string(), status.to_string()))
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
