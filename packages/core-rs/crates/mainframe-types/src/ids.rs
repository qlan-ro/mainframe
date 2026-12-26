/// Identifier segments accepted by daemon routes and attachment storage.
pub fn is_safe_identifier(value: &str) -> bool {
    !value.is_empty()
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

/// An id a client picks for a request it may send again.
pub fn is_request_id(value: &str) -> bool {
    !value.trim().is_empty() && value.chars().count() <= 128
}

#[cfg(test)]
mod tests {
    use super::is_safe_identifier;

    #[test]
    fn accepts_only_nonempty_ascii_identifier_segments() {
        assert!(is_safe_identifier("Ab9_-"));
        for invalid in ["", "a/b", "a b", "é", "a.b"] {
            assert!(!is_safe_identifier(invalid), "{invalid}");
        }
    }
}
