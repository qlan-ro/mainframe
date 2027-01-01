use serde_json::{Map, Value};

fn content(fields: &Map<String, Value>) -> impl Iterator<Item = &Value> {
    fields
        .get("content")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
}

pub fn text(fields: &Map<String, Value>) -> String {
    let blocks: Vec<_> = content(fields)
        .filter(|c| c["type"] == "content")
        .filter_map(|c| c["content"]["text"].as_str())
        .collect();
    if !blocks.is_empty() {
        return blocks.join("\n");
    }
    fields
        .get("rawOutput")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .into()
}

pub fn generic(fields: &Map<String, Value>) -> String {
    let chunks: Vec<_> = content(fields)
        .filter_map(|c| match c["type"].as_str()? {
            "content" => c["content"]["text"].as_str().map(String::from),
            "diff" => Some(format!(
                "{}\n{}",
                c["path"].as_str()?,
                c["newText"].as_str()?
            )),
            _ => None,
        })
        .collect();
    if !chunks.is_empty() {
        return chunks.join("\n");
    }
    match fields.get("rawOutput") {
        Some(Value::String(s)) => s.clone(),
        None | Some(Value::Null) => String::new(),
        Some(other) => other.to_string(),
    }
}

/// Antigravity heads a command's output with its exit code and ends lines with `\r\n`.
pub fn shell(fields: &Map<String, Value>) -> (String, Option<i64>) {
    let raw = fields.get("rawOutput");
    if let Some(output) = raw.and_then(super::grok::shell) {
        return output;
    }
    let exit = raw.and_then(|r| r.get("exit_code")).and_then(Value::as_i64);
    let Some(output) = raw.and_then(|r| r.get("output")).and_then(Value::as_str) else {
        return (text(fields), exit);
    };
    let body = exit
        .and_then(|code| {
            output.strip_prefix(&format!(
                "Command exited with code {code}.\n\nCommand output:\n"
            ))
        })
        .unwrap_or(output)
        .replace("\r\n", "\n");
    with_exit(body, exit)
}

/// A failed command's output opens with its code: how the shared shell row learns it.
pub fn with_exit(body: String, exit: Option<i64>) -> (String, Option<i64>) {
    match exit {
        Some(code) if code != 0 => (format!("Exit code {code}\n{body}"), exit),
        _ => (body, exit),
    }
}

/// Antigravity numbers lines `1: text`; the Read body numbers `1\ttext`.
pub fn read(text: &str) -> String {
    numbered(text)
        .or_else(|| super::grok::numbered(text))
        .unwrap_or_else(|| text.into())
}

fn numbered(text: &str) -> Option<String> {
    let (head, rest) = text.split_once('\n')?;
    let (span, total) = head.strip_prefix("Showing lines ")?.split_once(" of ")?;
    let (first, last) = span.split_once('-')?;
    let (first, last, total): (u64, u64, u64) =
        (first.parse().ok()?, last.parse().ok()?, total.parse().ok()?);
    let mut lines = rest.split('\n');
    let mut out = Vec::new();
    for n in first..=last {
        let line = lines.next()?;
        let body = line.strip_prefix(&format!("{n}:"))?;
        out.push(format!("{n}\t{}", body.strip_prefix(' ').unwrap_or(body)));
    }
    out.extend(lines.map(String::from));
    if first > 1 || last < total {
        out.push(head.into());
    }
    Some(out.join("\n"))
}
