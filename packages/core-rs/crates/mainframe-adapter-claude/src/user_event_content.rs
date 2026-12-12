use super::*;

pub(super) fn event_bool(event: &Value, keys: &[&str]) -> bool {
    keys.iter()
        .any(|k| event.get(*k).and_then(Value::as_bool) == Some(true))
}
pub(super) fn command_name(text: &str) -> Option<String> {
    let start = text.find("<command-name>")? + "<command-name>".len();
    let rest = &text[start..];
    let end = rest.find("</command-name>")?;
    let inner = &rest[..end];
    if inner.contains('<') {
        return None; // `[^<]+` forbids `<`
    }
    let inner = inner.strip_prefix('/').unwrap_or(inner).trim();
    if inner.is_empty() {
        None
    } else {
        Some(inner.to_string())
    }
}
pub(super) fn base_dir(text: &str) -> Option<&str> {
    const PREFIX: &str = "Base directory for this skill:";
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix(PREFIX) {
            let v = rest.trim();
            if !v.is_empty() {
                return Some(v);
            }
        }
    }
    None
}
pub(super) fn strip_tag(text: &str, tag: &str) -> String {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let mut out = String::new();
    let mut rest = text;
    while let Some(i) = rest.find(&open) {
        let after_open = &rest[i + open.len()..];
        if let Some(j) = after_open.find(&close) {
            let inner = &after_open[..j];
            if !inner.contains('<') {
                out.push_str(&rest[..i]);
                let mut tail = &after_open[j + close.len()..];
                tail = tail.strip_prefix('\n').unwrap_or(tail);
                rest = tail;
                continue;
            }
        }
        out.push_str(&rest[..i + open.len()]);
        rest = &rest[i + open.len()..];
    }
    out.push_str(rest);
    out
}
pub(super) fn strip_base_dir_line(text: &str) -> String {
    const PREFIX: &str = "Base directory for this skill:";
    let mut result = String::with_capacity(text.len());
    let mut removed = false;
    let mut chars = text;
    while !chars.is_empty() {
        let line_end = chars.find('\n').map(|i| i + 1).unwrap_or(chars.len());
        let line = &chars[..line_end];
        if !removed && line.trim_end_matches('\n').starts_with(PREFIX) {
            removed = true; // drop this line (incl. its newline)
        } else {
            result.push_str(line);
        }
        chars = &chars[line_end..];
    }
    result
}

const SKILL_FORMAT: &str = "<skill-format>true</skill-format>";

pub(super) fn is_skill_wrapper(text: &str) -> bool {
    base_dir(text).is_some()
        || (text.trim_start().starts_with('<')
            && text.contains(SKILL_FORMAT)
            && command_name(text).is_some())
}

pub(super) fn extract_skill_block(text: &str, skills: &SkillLookup) -> Option<LoadedSkill> {
    let base = base_dir(text);
    if !text.contains(SKILL_FORMAT) && base.is_none() {
        return None;
    }
    let (skill_name, final_path) = skills.injection(command_name(text), base)?;

    let content = strip_tag(text, "command-message");
    let content = strip_tag(&content, "command-name");
    let content = strip_tag(&content, "skill-format");
    let content = strip_base_dir_line(&content);
    let content = content.trim().to_string();

    Some(LoadedSkill {
        skill_name,
        path: final_path,
        content,
    })
}

pub(super) fn command_block(text: &str, skills: &SkillLookup) -> Option<LoadedSkill> {
    if base_dir(text).is_some() {
        return extract_skill_block(text, skills);
    }
    let skill_name = command_name(text)?;
    let (path, content) = skills.command(&skill_name)?;
    Some(LoadedSkill {
        skill_name,
        path,
        content,
    })
}

pub(crate) fn history_skill(text: &str, skills: &SkillLookup) -> Option<LoadedSkill> {
    base_dir(text)?;
    extract_skill_block(text, skills)
}
