//! The additional worker-local folders a session reads beside its working
//! folder. The provider reads them as context each turn; they grant nothing.

use crate::project_bots::{after_close, bullets, escape_block};

const OPEN: &str = "<mainframe-session-folders>\nThe working folder is ";
const LAST: &str = "\nUse them by absolute path. Listing them grants no permissions.\n";
const CLOSE: &str = "</mainframe-session-folders>";

/// The block naming `inputs` beside `working`, or `None` without inputs.
#[must_use]
pub fn render(working: &str, inputs: &[String]) -> Option<String> {
    if inputs.is_empty() {
        return None;
    }
    let list = escape_block(&bullets(inputs), CLOSE);
    let working = escape_block(working, CLOSE);
    Some(format!(
        "{OPEN}{working}; terminal commands and Git run there. This session also uses these \
         folders on the same computer:\n{list}{LAST}{CLOSE}"
    ))
}

/// What follows a leading rendered block, or `None` without one.
pub(crate) fn after_block(text: &str) -> Option<&str> {
    after_close(text.strip_prefix(OPEN)?, LAST, CLOSE)
}

/// `preamble` followed by the block for `folders` (working folder, inputs).
#[must_use]
pub fn after(preamble: Option<String>, folders: Option<(String, Vec<String>)>) -> Option<String> {
    let folders = folders.and_then(|(working, inputs)| render(&working, &inputs));
    match (preamble, folders) {
        (Some(preamble), Some(folders)) => Some(format!("{preamble}\n\n{folders}")),
        (preamble, folders) => preamble.or(folders),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_bots::{prepend_instructions, strip_instructions};

    #[test]
    fn names_every_input_and_strips_from_history() {
        let block = render("/w/site", &["/w/briefs".into(), "/w/art".into()]).unwrap();
        assert!(block.contains("working folder is /w/site"));
        assert!(block.contains("- /w/briefs\n- /w/art"));
        let sent = prepend_instructions(&block, "build both");
        assert_eq!(strip_instructions(&sent), "build both");
        assert_eq!(render("/w/site", &[]), None);
    }
}
