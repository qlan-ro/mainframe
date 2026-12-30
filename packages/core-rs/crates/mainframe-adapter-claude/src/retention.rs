//! How long the CLI keeps its transcripts: `cleanupPeriodDays` in the person's own
//! `settings.json`. A number below 1 makes the CLI reject the whole file.

use std::io;
use std::ops::Range;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Deserializer};
use serde_json::value::RawValue;

use crate::transcript::{claude_config_dir, claude_projects_root};

const KEY: &str = "cleanupPeriodDays";
/// The CLI's own rule, without the setting.
pub const DEFAULT_DAYS: u32 = 30;
/// A century, which stands for "always": the CLI has no word for it.
pub const LONGEST_DAYS: u32 = 36_500;

#[derive(Debug, thiserror::Error)]
pub enum RetentionError {
    #[error("Claude’s settings.json can’t be read: {0}")]
    Unreadable(io::Error),
    #[error("Claude’s settings.json isn’t valid, so it was left as it is: {0}")]
    Invalid(serde_json::Error),
    #[error("Claude’s settings.json couldn’t be written: {0}")]
    Unwritable(#[from] mainframe_runtime::fs::AtomicWriteError),
}

/// The folder that holds every transcript.
pub fn transcripts_folder() -> PathBuf {
    claude_projects_root()
}

pub async fn keep_days() -> Result<u32, RetentionError> {
    let text = read(&settings_file()).await?;
    Ok(stored(&text)?.map_or(DEFAULT_DAYS, |(_, days)| days))
}

/// Changes that one number and leaves every other byte of the file as it was.
pub async fn keep_for(days: u32) -> Result<(), RetentionError> {
    // A settings file kept elsewhere is often linked here. The link stays.
    let named = settings_file();
    let file = tokio::fs::canonicalize(&named).await.unwrap_or(named);
    let text = read(&file).await?;
    let changed = match stored(&text)? {
        Some((_, now)) if now == days => return Ok(()),
        None if days == DEFAULT_DAYS => return Ok(()),
        Some((value, _)) => {
            format!("{}{days}{}", &text[..value.start], &text[value.end..])
        }
        None => with_key(&text, days),
    };
    if let Some(folder) = file.parent() {
        tokio::fs::create_dir_all(folder)
            .await
            .map_err(RetentionError::Unreadable)?;
    }
    mainframe_runtime::fs::write_atomic(&file, changed.as_bytes(), false).await?;
    Ok(())
}

fn settings_file() -> PathBuf {
    claude_config_dir().join("settings.json")
}

async fn read(file: &Path) -> Result<String, RetentionError> {
    match tokio::fs::read_to_string(file).await {
        Ok(text) if text.trim().is_empty() => Ok("{}\n".into()),
        Ok(text) => Ok(text),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok("{}\n".into()),
        Err(error) => Err(RetentionError::Unreadable(error)),
    }
}

#[derive(Deserialize)]
struct Stored<'a> {
    #[serde(
        default,
        borrow,
        rename = "cleanupPeriodDays",
        deserialize_with = "as_written"
    )]
    days: Option<&'a RawValue>,
}

/// `null` too: a second key beside it would be ambiguous.
fn as_written<'de, D: Deserializer<'de>>(value: D) -> Result<Option<&'de RawValue>, D::Error> {
    <&RawValue>::deserialize(value).map(Some)
}

/// Where the number stands in the file, and what it is.
fn stored(text: &str) -> Result<Option<(Range<usize>, u32)>, RetentionError> {
    if !text.trim_start().starts_with('{') {
        let not_an_object = serde::de::Error::custom("it isn’t an object");
        return Err(RetentionError::Invalid(not_an_object));
    }
    let stored: Stored<'_> = serde_json::from_str(text).map_err(RetentionError::Invalid)?;
    let Some(value) = stored.days.map(RawValue::get) else {
        return Ok(None);
    };
    let start = value.as_ptr() as usize - text.as_ptr() as usize;
    // Anything but a number is the CLI's to complain about; it keeps nothing longer.
    let days = value.parse().unwrap_or(0);
    Ok(Some((start..start + value.len(), days)))
}

/// The key goes first, on a line indented as the file's first key is.
fn with_key(text: &str, days: u32) -> String {
    let open = text.find('{').map_or(0, |at| at + 1);
    let (before, after) = text.split_at(open);
    let rest = after.trim_start();
    if rest.starts_with('}') {
        return format!("{before}\n  \"{KEY}\": {days}\n{rest}");
    }
    let space = &after[..after.len() - rest.len()];
    format!(
        "{before}{space}\"{KEY}\": {days},{}{rest}",
        if space.is_empty() { " " } else { space }
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_choice_changes_one_number_and_nothing_else() {
        let mine = "{\n\t\"model\": \"opus\",\n\t\"env\": { \"cleanupPeriodDays\": \"5\" }\n}\n";
        let added = with_key(mine, 365);
        assert_eq!(
            added,
            "{\n\t\"cleanupPeriodDays\": 365,\n\t\"model\": \"opus\",\n\t\"env\": { \"cleanupPeriodDays\": \"5\" }\n}\n"
        );
        let (at, days) = stored(&added).unwrap().unwrap();
        assert_eq!((&added[at], days), ("365", 365));
        assert!(stored(mine).unwrap().is_none());
        for (text, expected) in [
            ("{}", "{\n  \"cleanupPeriodDays\": 90\n}"),
            ("{\"a\":1}", "{\"cleanupPeriodDays\": 90, \"a\":1}"),
        ] {
            assert_eq!(with_key(text, 90), expected);
            assert_eq!(stored(expected).unwrap().unwrap().1, 90);
        }
    }

    #[test]
    fn a_broken_file_is_refused() {
        for text in ["{ \"model\": ", "[]", "{} // mine"] {
            assert!(
                matches!(stored(text), Err(RetentionError::Invalid(_))),
                "{text}"
            );
        }
    }
}
