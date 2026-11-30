/// The tasks whose results a message is made of: every block a
/// `<mainframe-task-result task="…" chat="…" status="…">…</…>`, or none.
pub fn task_results(text: &str) -> Vec<String> {
    let mut rest = text.trim();
    if !rest.starts_with("<mainframe-task-result ") {
        return Vec::new();
    }
    let mut tasks = Vec::new();
    while !rest.is_empty() {
        let Some(task) = one_result(&mut rest) else {
            return Vec::new();
        };
        tasks.push(task);
        rest = rest.trim_start();
    }
    tasks
}

/// Take one result block off the front of `rest`.
fn one_result(rest: &mut &str) -> Option<String> {
    const CLOSE: &str = "</mainframe-task-result>";
    let open = rest.strip_prefix("<mainframe-task-result task=\"")?;
    let (task, after) = open.split_once('"')?;
    let after = after.strip_prefix(" chat=\"")?;
    let (chat, after) = after.split_once('"')?;
    let after = after.strip_prefix(" status=\"")?;
    let (status, after) = after.split_once("\">")?;
    let valid_id = |id: &str, max: usize| {
        (1..=max).contains(&id.len())
            && id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    };
    let valid_status =
        !status.is_empty() && status.chars().all(|c| c.is_ascii_lowercase() || c == '_');
    if !valid_id(task, 128) || !valid_id(chat, 64) || !valid_status {
        return None;
    }
    let end = after.find(CLOSE)?;
    *rest = &after[end + CLOSE.len()..];
    Some(task.to_string())
}

/// A container consists entirely of text forming one or more task-result blocks.
pub fn is_task_result<'a>(blocks: impl IntoIterator<Item = Option<&'a str>>) -> bool {
    let mut blocks = blocks.into_iter();
    let Some(Some(first)) = blocks.next() else {
        return false;
    };
    if let Some(second) = blocks.next() {
        let text: Option<String> = std::iter::once(Some(first))
            .chain(std::iter::once(second))
            .chain(blocks)
            .collect();
        return text.is_some_and(|text| !task_results(&text).is_empty());
    }
    !task_results(first).is_empty()
}
