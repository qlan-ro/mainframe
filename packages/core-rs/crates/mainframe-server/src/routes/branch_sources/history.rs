//! Whether a chat still holds the history its owner reviewed for sharing.
//!
//! After a worker restart the history comes from the provider's own records,
//! which say the same thing differently: a steered prompt sits elsewhere in its
//! turn, a stopped reply or a tool call is missing, two texts are one, a command
//! or an attached file reads as tags. So only what was said counts. The prompts
//! must be the reviewed ones, in order, and every finished reply must still
//! follow its predecessor. A rewind or another branch breaks one of the two.

use super::rows::{LOST_ATTACHMENT, Row};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use mainframe_types::private_fork::ForkRole;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Stands in a reloaded prompt for an image whose file is gone.
const LOST_IMAGE: &str = "[Image unavailable]";
const HASH_BYTES: usize = 12;

/// The reviewed history as hashes, stored with the share.
#[derive(Serialize, Deserialize)]
pub(super) struct Reviewed {
    prompts: Vec<Prompt>,
    replies: Vec<Reply>,
}

#[derive(PartialEq, Serialize, Deserialize)]
struct Prompt {
    /// A slash command. A provider may keep no record of one it ran itself.
    command: bool,
    hash: String,
}

#[derive(Serialize, Deserialize)]
struct Reply {
    bytes: usize,
    hash: String,
}

/// The characters that carry meaning, so no trimming or joining shows.
fn essence(text: &str) -> String {
    text.replace(LOST_IMAGE, "")
        .replace(LOST_ATTACHMENT, "")
        .chars()
        .filter(|c| !c.is_whitespace() && !c.is_control())
        .collect()
}

fn hash(text: &str) -> String {
    URL_SAFE_NO_PAD.encode(&Sha256::digest(text)[..HASH_BYTES])
}

/// `/name` of a prompt that runs a command. A path is not one.
fn command(text: &str) -> Option<&str> {
    let name = text.split_whitespace().next()?;
    let bare = name.strip_prefix('/')?;
    (!bare.is_empty() && !bare.contains('/')).then_some(name)
}

fn prompts(rows: &[Row]) -> impl Iterator<Item = Prompt> {
    rows.iter()
        .filter(|row| row.role == ForkRole::User)
        .filter_map(|row| {
            let name = command(&row.text);
            let said = name.map_or_else(|| essence(&row.text), str::to_owned);
            (!said.is_empty()).then(|| Prompt {
                command: name.is_some(),
                hash: hash(&said),
            })
        })
}

/// Whether the first prompt is only an attachment, which has no hash.
fn opens_without_words(rows: &[Row]) -> bool {
    rows.first()
        .is_some_and(|row| row.role == ForkRole::User && essence(&row.text).is_empty())
}

impl Reviewed {
    pub(super) fn of(rows: &[Row]) -> Self {
        let replies = rows
            .iter()
            .filter(|row| row.role == ForkRole::Assistant && row.settled)
            .map(|row| essence(&row.text))
            .filter(|text| !text.is_empty())
            .map(|text| Reply {
                bytes: text.len(),
                hash: hash(&text),
            })
            .collect();
        Self {
            prompts: prompts(rows).collect(),
            replies,
        }
    }

    pub(super) fn holds(&self, rows: &[Row]) -> bool {
        let wordless = self.prompts.is_empty() && opens_without_words(rows);
        self.prompts_hold(rows)
            .is_some_and(|matched| matched > 0 || !self.replies.is_empty() || wordless)
            && self.replies_hold(rows)
    }

    /// How many reviewed prompts `rows` opens with, or `None` when it opens
    /// differently.
    fn prompts_hold(&self, rows: &[Row]) -> Option<usize> {
        let mut now = prompts(rows).peekable();
        let mut matched = 0;
        for reviewed in &self.prompts {
            loop {
                if now.next_if_eq(reviewed).is_some() {
                    matched += 1;
                    break;
                }
                if reviewed.command {
                    break;
                }
                now.next_if(|prompt| prompt.command)?;
            }
        }
        Some(matched)
    }

    fn replies_hold(&self, rows: &[Row]) -> bool {
        let (mut said, mut starts) = (String::new(), Vec::new());
        for row in rows.iter().filter(|row| row.role == ForkRole::Assistant) {
            starts.push(said.len());
            said.push_str(&essence(&row.text));
        }
        let mut from = 0;
        for reply in &self.replies {
            let later = starts.iter().copied().filter(|start| *start > from);
            let found = std::iter::once(from).chain(later).find(|start| {
                said.get(*start..start + reply.bytes)
                    .is_some_and(|text| hash(text) == reply.hash)
            });
            let Some(start) = found else {
                return false;
            };
            from = start + reply.bytes;
        }
        true
    }
}

#[cfg(test)]
#[path = "history_tests.rs"]
mod tests;
