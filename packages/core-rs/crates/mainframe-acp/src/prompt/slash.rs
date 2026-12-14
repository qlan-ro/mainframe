//! The slash command a prompt names, if any: its first text block starts
//! with `/` and a name that whitespace or the end of the block closes, so
//! `/web foo` names `web`, `/webfoo` names `webfoo` and `/web-search foo`
//! names `web-search`. Whether that name runs a command is the session's
//! list to say; an unlisted name is an ordinary prompt.

use mainframe_types::content::prompt_text;
use serde_json::Value;

/// A named command and its input: the rest of the first text block after the
/// name and the whitespace following it, then the prompt's other blocks in
/// order, rendered as the agent would read them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SlashInvocation {
    pub name: String,
    pub input: Option<String>,
}

impl SlashInvocation {
    /// What a prompt whose only block is `text` names: a queued prompt's
    /// edit, which replaces everything that prompt typed.
    pub fn of_text(text: &str) -> Option<Self> {
        invocation(&[serde_json::json!({ "type": "text", "text": text })])
    }
}

/// Only called on blocks [`super::content::parse`] already accepted.
pub(super) fn invocation(blocks: &[Value]) -> Option<SlashInvocation> {
    let index = blocks.iter().position(|block| block["type"] == "text")?;
    let text = blocks[index]["text"].as_str()?;
    let after_slash = text.strip_prefix('/')?;
    let name_end = after_slash
        .find(char::is_whitespace)
        .unwrap_or(after_slash.len());
    let name = &after_slash[..name_end];
    if name.is_empty() {
        return None;
    }
    let mut rest = blocks.to_vec();
    rest[index]["text"] = Value::from(after_slash[name_end..].trim_start());
    let input = prompt_text(&super::content::parse(&rest).ok()?);
    let input = input.trim();
    Some(SlashInvocation {
        name: name.to_owned(),
        input: (!input.is_empty()).then(|| input.to_owned()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn text(text: &str) -> Value {
        json!({ "type": "text", "text": text })
    }

    fn named(blocks: &[Value]) -> Option<(String, Option<String>)> {
        invocation(blocks).map(|found| (found.name, found.input))
    }

    #[test]
    fn the_name_ends_at_whitespace_or_the_end_of_the_first_text_block() {
        let some =
            |name: &str, input: Option<&str>| Some((name.to_owned(), input.map(str::to_owned)));
        let link = json!({ "type": "resource_link", "uri": "file:///a.rs", "name": "a.rs" });
        let cases = [
            ("bare name", vec![text("/web")], some("web", None)),
            (
                "name then input",
                vec![text("/web  agent  protocol ")],
                some("web", Some("agent  protocol")),
            ),
            (
                "input on the next line",
                vec![text("/web\nfirst\nsecond")],
                some("web", Some("first\nsecond")),
            ),
            (
                "a longer name is its own",
                vec![text("/webfoo bar")],
                some("webfoo", Some("bar")),
            ),
            (
                "a hyphenated name",
                vec![text("/web-search foo")],
                some("web-search", Some("foo")),
            ),
            (
                "a namespaced skill",
                vec![text("/plugin:skill x")],
                some("plugin:skill", Some("x")),
            ),
            ("leading space is no command", vec![text(" /web")], None),
            ("a lone slash", vec![text("/ web")], None),
            ("no slash", vec![text("web /web")], None),
            (
                "later blocks join the input",
                vec![text("/review see "), link.clone()],
                some("review", Some("see [a.rs](file:///a.rs)")),
            ),
            (
                "the first text block counts, after a link",
                vec![link.clone(), text("/review now")],
                some("review", Some("[a.rs](file:///a.rs) now")),
            ),
            (
                "only the first text block counts",
                vec![text("hi"), text("/web")],
                None,
            ),
            ("a link alone", vec![link], None),
        ];
        for (case, blocks, expected) in cases {
            assert_eq!(named(&blocks), expected, "{case}");
        }
    }
}
