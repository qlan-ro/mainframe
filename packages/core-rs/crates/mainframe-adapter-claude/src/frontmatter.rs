//! Minimal SKILL.md / command YAML-frontmatter reader/writer: a single-pass,
//! line-anchored reader. Not a full YAML parser. Supported: inline `key: value`
//! scalars split at the first colon; `|`/`>` block scalars with `-`/`+`
//! chomping (clip, YAML's unmarked default, is treated as strip — see
//! `block_scalar`'s module doc); CRLF line endings. Not supported: explicit
//! indentation indicators (`|2`), quoting, nested maps, and lists — none of
//! these appear in agent or skill files. The closing fence is a line that is
//! exactly `---`, so a `---` inside the body or an indented block-scalar line
//! never truncates the frontmatter early.

use std::collections::HashMap;

mod block_scalar;

/// Parsed frontmatter: a flat `key: value` attribute map plus the body below the
/// closing fence.
pub struct Frontmatter {
    pub attributes: HashMap<String, String>,
    pub body: String,
}

pub fn parse_frontmatter(content: &str) -> Frontmatter {
    let content = content.strip_prefix('\u{feff}').unwrap_or(content);
    let lines: Vec<&str> = content
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
        .collect();

    let unfenced = || Frontmatter {
        attributes: HashMap::new(),
        body: content.to_string(),
    };

    if lines.first() != Some(&"---") {
        return unfenced();
    }
    let Some(fence_end) = lines
        .iter()
        .skip(1)
        .position(|line| *line == "---")
        .map(|i| i + 1)
    else {
        return unfenced();
    };

    let mut attributes = HashMap::new();
    let mut i = 1;
    while i < fence_end {
        i = parse_attribute_line(&lines, i, &mut attributes);
    }

    let body = lines[fence_end + 1..].join("\n").trim().to_string();
    Frontmatter { attributes, body }
}

/// Parses the attribute at `lines[i]` — an inline scalar or a block-scalar
/// header — and returns the index of the next unconsumed line.
fn parse_attribute_line(
    lines: &[&str],
    i: usize,
    attributes: &mut HashMap<String, String>,
) -> usize {
    let Some(colon_index) = lines[i].find(':') else {
        return i + 1;
    };
    let key = lines[i][..colon_index].trim();
    let value = lines[i][colon_index + 1..].trim();
    if key.is_empty() {
        return i + 1;
    }

    if let Some(header) = block_scalar::parse_header(value) {
        let (block_value, next) = block_scalar::read_block(lines, i + 1, &header);
        attributes.insert(key.to_string(), block_value);
        return next;
    }

    attributes.insert(key.to_string(), value.to_string());
    i + 1
}

/// Serialize ordered `key: value` attributes with the body below the fence.
///
/// Attributes are written in the given order, so this takes an ordered slice
/// rather than a `HashMap`; the sole caller (`create_skill`) passes
/// `[("name", …), ("description", …)]`.
pub fn build_frontmatter(attrs: &[(&str, &str)], body: &str) -> String {
    let lines: Vec<String> = attrs
        .iter()
        .map(|(k, v)| build_attribute_line(k, v))
        .collect();
    format!("---\n{}\n---\n\n{}", lines.join("\n"), body)
}

/// A single-line value is emitted inline; a colon inside it needs no quoting
/// because the reader splits at the first colon only. A multi-line value is
/// emitted as a `|-`/`|+` literal block scalar (`-` when it has no trailing
/// newline, `+` when it does) so `parse_frontmatter` reads it back unchanged.
fn build_attribute_line(key: &str, value: &str) -> String {
    if !value.contains('\n') && block_scalar::parse_header(value).is_none() {
        return format!("{key}: {value}");
    }

    let header = if value.ends_with('\n') { "|+" } else { "|-" };
    let mut line = format!("{key}: {header}");
    for content_line in value.split('\n') {
        line.push_str("\n  ");
        line.push_str(content_line);
    }
    line
}

/// `tests/frontmatter_parsing.rs` holds the file shapes agents and skills use.
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unusual_headers_and_indentation_still_read() {
        for (lines, expected) in [
            ("description: |2", "|2"),
            ("description: >4", ">4"),
            ("novalue\ndescription: d", "d"),
            ("description: >-\n  a\n  b\n", "a b"),
            ("description: >+\n  a\n  b\n", "a b\n"),
            (
                "description: |\n  outer\n    nested\n  outer2",
                "outer\n  nested\nouter2",
            ),
            ("description: |\n    outer\n  ✅ done", "outer\n✅ done"),
        ] {
            let parsed = parse_frontmatter(&format!("---\n{lines}\nname: X\n---\n\nbody"));
            let expected = [("description", expected), ("name", "X")];
            let expected = expected.map(|(key, value)| (key.to_string(), value.to_string()));
            assert_eq!(parsed.attributes, HashMap::from(expected), "{lines}");
            assert_eq!(parsed.body, "body", "{lines}");
        }
        for unfenced in ["plain markdown", "---\nname: X\nno closing fence"] {
            let parsed = parse_frontmatter(unfenced);
            assert!(parsed.attributes.is_empty(), "{unfenced}");
            assert_eq!(parsed.body, unfenced);
        }
    }

    #[test]
    fn written_attributes_keep_their_order_and_read_back() {
        let written = build_frontmatter(&[("name", "PDF"), ("description", "d")], "# Body");
        assert_eq!(written, "---\nname: PDF\ndescription: d\n---\n\n# Body");
        for value in ["|", ">-", "a\n", "a\n\n", "plain"] {
            let parsed = parse_frontmatter(&build_frontmatter(&[("description", value)], "body"));
            assert_eq!(parsed.attributes["description"], value);
        }
    }
}
