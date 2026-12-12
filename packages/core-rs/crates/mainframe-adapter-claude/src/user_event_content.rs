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

fn skill_header(text: &str) -> Option<(&str, &str)> {
    const BASE_DIR: &str = "Base directory for this skill:";
    let mut rest = text.trim_start();
    while let Some(open) = rest.strip_prefix('<') {
        let (tag, body) = open.split_once('>')?;
        let close = match tag {
            "command-name" => "</command-name>",
            "command-message" => "</command-message>",
            "command-args" => "</command-args>",
            "skill-format" => "</skill-format>",
            _ => return None,
        };
        let (value, tail) = body.split_once(close)?;
        if (tag == "skill-format" && value != "true")
            || (tag != "command-args" && value.contains('<'))
        {
            return None;
        }
        rest = tail.trim_start();
    }
    let rest = rest.strip_prefix(BASE_DIR)?;
    let (dir, body) = rest.split_once('\n').unwrap_or((rest, ""));
    let dir = dir.trim();
    (!dir.is_empty()).then_some((dir, body))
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

const SKILL_FORMAT: &str = "<skill-format>true</skill-format>";

pub(super) fn is_skill_wrapper(text: &str) -> bool {
    skill_header(text).is_some()
        || (text.trim_start().starts_with('<')
            && text.contains(SKILL_FORMAT)
            && command_name(text).is_some())
}

pub(super) fn extract_skill_block(text: &str, skills: &SkillLookup) -> Option<LoadedSkill> {
    let header = skill_header(text);
    if header.is_none() && !text.contains(SKILL_FORMAT) {
        return None;
    }
    let (skill_name, final_path) =
        skills.injection(command_name(text), header.map(|(dir, _)| dir))?;
    let content = if let Some((_, body)) = header {
        body.trim().to_owned()
    } else {
        let content = strip_tag(text, "command-message");
        let content = strip_tag(&content, "command-name");
        strip_tag(&content, "skill-format").trim().to_owned()
    };
    Some(LoadedSkill {
        skill_name,
        path: final_path,
        content,
    })
}

pub(super) fn command_block(text: &str, skills: &SkillLookup) -> Option<LoadedSkill> {
    if skill_header(text).is_some() {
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
    skill_header(text)?;
    extract_skill_block(text, skills)
}
