//! Adapter-agnostic: truncates an oversized tool-result string for display. No
//! Claude event/JSONL shapes.

pub const TRUNCATE_THRESHOLD_BYTES: usize = 32 * 1024;
const HEAD_LINES: usize = 100;
const TAIL_LINES: usize = 100;

#[derive(Debug, Clone, PartialEq)]
pub struct TruncateResult {
    pub content: String,
    pub truncated: bool,
    pub full_bytes: Option<i64>,
}

pub fn truncate_tool_content(content: &str) -> TruncateResult {
    let full_bytes = content.len();
    if full_bytes <= TRUNCATE_THRESHOLD_BYTES {
        return TruncateResult {
            content: content.to_string(),
            truncated: false,
            full_bytes: None,
        };
    }

    let lines: Vec<&str> = content.split('\n').collect();
    // Round to whole KB, half away from zero (byte counts are non-negative, so
    // this is the same as rounding half up).
    let kb = ((full_bytes as f64) / 1024.0).round() as i64;
    let half = TRUNCATE_THRESHOLD_BYTES / 2;

    if lines.len() > HEAD_LINES + TAIL_LINES {
        let head = lines[..HEAD_LINES].join("\n");
        let tail = lines[lines.len() - TAIL_LINES..].join("\n");
        // A line too long for the budget makes the line count meaningless.
        if head.len() <= half && tail.len() <= half {
            let omitted = lines.len() - HEAD_LINES - TAIL_LINES;
            return TruncateResult {
                content: format!(
                    "{head}\n…[truncated {omitted} lines · {kb} KB — expand]…\n{tail}"
                ),
                truncated: true,
                full_bytes: Some(full_bytes as i64),
            };
        }
    }
    let (head, tail) = (prefix(content, half), suffix(content, half));
    TruncateResult {
        content: format!("{head}\n…[truncated · {kb} KB — expand]…\n{tail}"),
        truncated: true,
        full_bytes: Some(full_bytes as i64),
    }
}

/// At most `max` leading bytes, cut at a char boundary.
fn prefix(text: &str, max: usize) -> &str {
    &text[..text.floor_char_boundary(max)]
}

/// At most `max` trailing bytes, cut at a char boundary.
fn suffix(text: &str, max: usize) -> &str {
    &text[text.ceil_char_boundary(text.len().saturating_sub(max))..]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn truncates_above_threshold_to_head_100_marker_tail_100() {
        let big = (0..5000)
            .map(|i| format!("row {i}"))
            .collect::<Vec<_>>()
            .join("\n");
        assert!(big.len() > TRUNCATE_THRESHOLD_BYTES);
        let r = truncate_tool_content(&big);
        assert!(r.truncated);
        assert_eq!(r.full_bytes, Some(big.len() as i64));
        let lines: Vec<&str> = r.content.split('\n').collect();
        assert_eq!(lines[0], "row 0");
        assert_eq!(lines[99], "row 99");
        assert!(r.content.contains("truncated"));
        assert_eq!(lines[lines.len() - 1], "row 4999");
        assert_eq!(lines[lines.len() - 100], "row 4900");
    }

    #[test]
    fn treats_a_string_exactly_at_the_threshold_as_untruncated() {
        let exact = "x".repeat(TRUNCATE_THRESHOLD_BYTES);
        assert!(!truncate_tool_content(&exact).truncated);
        let just_over = "x".repeat(TRUNCATE_THRESHOLD_BYTES + 1);
        assert!(truncate_tool_content(&just_over).truncated);
    }

    #[test]
    fn the_preview_stays_within_the_threshold_for_multibyte_and_long_lines() {
        let cases = [
            ("one line of three-byte chars", "中".repeat(12_000)),
            (
                "a huge first line among many",
                format!("{}{}", "x".repeat(100_000), "\nrow".repeat(300)),
            ),
            (
                "emoji across both cut points",
                format!("{}🦀{}", "a".repeat(16_383), "😀".repeat(9_000)),
            ),
        ];
        for (name, text) in cases {
            let r = truncate_tool_content(&text);
            assert!(r.truncated, "{name}");
            assert!(
                r.content.len() <= TRUNCATE_THRESHOLD_BYTES + 64,
                "{name}: {} bytes",
                r.content.len()
            );
            assert!(!r.content.contains(" lines ·"), "{name}: {}", r.content);
        }
    }
}
