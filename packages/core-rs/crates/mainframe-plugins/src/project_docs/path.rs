//! Document path validation. A document path is relative, uses `/` between
//! plain segments and ends in `.md`, so joining it to a root can only name a
//! file below that root. Symlinks are checked separately when the path is
//! resolved on disk.

use std::fmt;

use super::DocumentError;

const EXTENSION: &str = ".md";
const MAX_LEN: usize = 1024;

/// A validated document path such as `plans/2026-12-01-storage.md`.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct DocumentPath(String);

impl DocumentPath {
    /// Rejects absolute paths, empty, `.` and `..` segments, segments that
    /// start with `.` (dot-files hold the store's temporary files),
    /// backslashes, control characters, and anything not ending in `.md`.
    pub fn parse(raw: &str) -> Result<Self, DocumentError> {
        let invalid = || DocumentError::InvalidPath(raw.to_string());
        if raw.len() > MAX_LEN || !raw.ends_with(EXTENSION) || raw.len() == EXTENSION.len() {
            return Err(invalid());
        }
        if raw.chars().any(|c| c == '\\' || c == ':' || c.is_control()) {
            return Err(invalid());
        }
        let plain = |segment: &str| !segment.is_empty() && !segment.starts_with('.');
        if !raw.split('/').all(plain) {
            return Err(invalid());
        }
        Ok(Self(raw.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    pub(super) fn segments(&self) -> impl Iterator<Item = &str> {
        self.0.split('/')
    }
}

impl fmt::Display for DocumentPath {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}
