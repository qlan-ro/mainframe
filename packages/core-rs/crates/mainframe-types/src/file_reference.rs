//! One text file a member explicitly referenced for a single turn on another
//! worker. The provider reads it on that turn; Mainframe never stores or
//! shows it, and the worker never reads the member's computer for it.

use std::fmt;

use serde::{Deserialize, Serialize};

use crate::project_bots::{after_close, escape_block};

/// The most text one reference may carry, in UTF-8 bytes.
pub const FILE_REFERENCE_MAX_BYTES: usize = 128 * 1024;
const NAME_MAX_CHARS: usize = 255;

const OPEN: &str = "<mainframe-private-reference>\n\
    The person sending this turn chose this one file for it. It is the only \
    file from their computer you can see; you cannot open others or read it again \
    later. Do not repeat it into shared files, messages or other people's \
    conversations.\n\nFile: ";
const CLOSE: &str = "</mainframe-private-reference>";

/// A file's bare name and its text. The name never carries a path.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FileReference {
    pub name: String,
    pub text: String,
}

// Never prints the text, so a logged prompt cannot leak it.
impl fmt::Debug for FileReference {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "FileReference({} bytes)", self.text.len())
    }
}

impl FileReference {
    /// Why this reference cannot be sent, in the sender's words.
    pub fn problem(&self) -> Option<&'static str> {
        let name = self.name.as_str();
        if name.is_empty()
            || name.chars().count() > NAME_MAX_CHARS
            || matches!(name, "." | "..")
            || name
                .chars()
                .any(|c| matches!(c, '/' | '\\') || c.is_control())
        {
            return Some("fileReference name must be a bare file name");
        }
        if self.text.len() > FILE_REFERENCE_MAX_BYTES {
            return Some("fileReference text must be at most 131072 bytes");
        }
        if self.text.contains('\0') {
            return Some("fileReference must be a text file");
        }
        None
    }

    pub(crate) fn render(&self) -> String {
        let name = escape_block(&self.name, CLOSE);
        let text = escape_block(&self.text, CLOSE);
        format!("{OPEN}{name}\n\n{text}\n{CLOSE}")
    }
}

/// What follows a leading rendered block, or `None` without one.
pub(crate) fn after_block(text: &str) -> Option<&str> {
    after_close(text.strip_prefix(OPEN)?, "\n", CLOSE)
}

#[cfg(test)]
#[path = "file_reference_tests.rs"]
mod tests;
