use rusqlite::{Transaction, params};

use crate::error::ApiError;
use crate::validate::NAME_MAX;

/// Characters that show nothing, or that reorder the text around them.
fn invisible(c: char) -> bool {
    matches!(c, '\u{61c}' | '\u{200b}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}'
        | '\u{2060}'..='\u{2069}' | '\u{feff}')
}

/// One line of at most `NAME_MAX` characters without control characters, or `None` when nothing is left.
pub(super) fn clean(raw: &str) -> Option<String> {
    let spaced: String = raw
        .chars()
        .filter(|c| !invisible(*c))
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let line = spaced.split_whitespace().collect::<Vec<_>>().join(" ");
    let cut: String = line.chars().take(NAME_MAX).collect();
    let title = cut.trim_end();
    (!title.is_empty()).then(|| title.to_owned())
}

/// Stores what the worker calls the session now. The share's revision counts its audience only.
pub(crate) fn set(tx: &Transaction<'_>, share: &str, raw: &str) -> Result<(), ApiError> {
    tx.execute(
        "UPDATE shares SET title = ?2 WHERE id = ?1 AND revoked_at IS NULL AND title IS NOT ?2",
        params![share, clean(raw)],
    )?;
    Ok(())
}
