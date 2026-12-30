//! What cut a chat's last turn off while the chat waits to go on, and the
//! message that sends it on.

use serde::{Deserialize, Serialize};

use crate::adapter::ProviderQuota;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "by", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum CutOff {
    /// The provider's usage limit.
    Limit {
        /// Epoch ms, when the provider named the reset.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        resets_at: Option<i64>,
    },
    /// The provider refused the login on this computer.
    SignedOut,
}

impl ProviderQuota {
    /// When every used-up window has reset. `None` while the plan has room.
    #[must_use]
    pub fn blocked_until(&self, now: i64) -> Option<i64> {
        self.session
            .iter()
            .chain(&self.weekly)
            .chain(&self.model_windows)
            .filter(|window| window.used_percent >= 100.0)
            .filter_map(|window| window.resets_at)
            .filter(|resets_at| *resets_at > now)
            .max()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "by", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum StoppedBy {
    /// The provider's usage limit. The chat goes on by itself at `resets_at`
    /// (epoch ms, when the provider named one) unless it waits for the person.
    Limit {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        resets_at: Option<i64>,
        #[serde(default)]
        waits_for_you: bool,
    },
    /// Mainframe restarted, at `at` (epoch ms). Goes on only when asked.
    Restart { at: i64 },
    /// The provider's login. Goes on when asked, once the person signed in.
    SignedOut,
}

impl StoppedBy {
    /// When the chat goes on without being asked.
    #[must_use]
    pub fn continues_at(&self) -> Option<i64> {
        match self {
            Self::Limit {
                resets_at,
                waits_for_you: false,
            } => *resets_at,
            _ => None,
        }
    }

    #[must_use]
    pub fn resets_at(&self) -> Option<i64> {
        match self {
            Self::Limit { resets_at, .. } => *resets_at,
            Self::Restart { .. } | Self::SignedOut => None,
        }
    }

    /// The message that sends the chat on. Clients read the tag to show a line
    /// with the time, and what the agent was told.
    #[must_use]
    pub fn continuation(&self, at: i64, by_itself: bool) -> String {
        let (after, words) = match self {
            Self::Limit { .. } => (
                "limit",
                "The usage limit stopped you and has reset. Continue where you stopped.",
            ),
            Self::Restart { .. } => (
                "restart",
                "Mainframe restarted while you worked. See how far your last step came before you run it again.",
            ),
            Self::SignedOut => (
                "sign-in",
                "You were signed out and are signed in again. Continue where you stopped.",
            ),
        };
        continue_message(after, at, by_itself, words)
    }
}

/// The message that hands a chat a limit stopped to another provider.
#[must_use]
pub fn switched_continuation(at: i64) -> String {
    continue_message(
        "switch",
        at,
        false,
        "The usage limit stopped the agent before you. Continue where it stopped.",
    )
}

/// The message that sends an agent on after it asked for a key its program
/// reads from `.env.local`. It says that the key is there, never what it is.
#[must_use]
pub fn env_key_continuation(name: &str, filled: bool, at: i64) -> String {
    let (after, words) = if filled {
        (
            "env",
            format!(
                "The user filled in {name} in .env.local, in the folder you work in. Go on. Don't \
                 open or print that file: its values must stay out of the chat."
            ),
        )
    } else {
        (
            "env-skipped",
            format!("The user didn't fill in {name}. Go on without it, or say what needs it."),
        )
    };
    format!(
        "<mainframe-continue after=\"{after}\" at=\"{at}\" by=\"person\" key=\"{name}\">\n{words}\n</mainframe-continue>"
    )
}

/// The message that has an agent use a credential again whose value a service
/// refused and the person replaced. One attempt, so two refusals never loop.
#[must_use]
pub fn replaced_key_continuation(name: &str, at: i64) -> String {
    let words = format!(
        "The user replaced the value of the credential “{name}”. Make the request it was refused \
         for once more. If it is refused again, stop and say so."
    );
    let key = name.replace('"', "&quot;");
    format!(
        "<mainframe-continue after=\"key\" at=\"{at}\" by=\"person\" key=\"{key}\">\n{words}\n</mainframe-continue>"
    )
}

fn continue_message(after: &str, at: i64, by_itself: bool, words: &str) -> String {
    let by = if by_itself { "itself" } else { "person" };
    format!(
        "<mainframe-continue after=\"{after}\" at=\"{at}\" by=\"{by}\">\n{words}\n</mainframe-continue>"
    )
}

/// The words of a [`StoppedBy::continuation`], or `None` for any other text.
#[must_use]
pub fn continuation_words(text: &str) -> Option<&str> {
    let body = text.trim().strip_prefix("<mainframe-continue ")?;
    let (_, body) = body.split_once('>')?;
    Some(body.strip_suffix("</mainframe-continue>")?.trim())
}
