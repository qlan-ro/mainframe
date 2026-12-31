//! What the agent of an assistant's automation hears about its answer: who reads it, what the last
//! one with news said, and how to say that nothing is new. The last costs no turn in the
//! assistant's chat.

use crate::domain::{AutomationDefinition, Step};
use crate::error::StoreError;
use crate::service::news::last_answer;
use crate::store::RunStore;
use mainframe_types::chat_text::truncate_with_ellipsis;

const PREVIOUS_MAX_CHARS: usize = 4_000;
/// How far back a last answer with news is looked for.
const LOOK_BACK: u32 = 60;

pub(crate) fn is_nothing_new(answer: &str) -> bool {
    let bare = answer.trim_matches(|c: char| !c.is_alphanumeric());
    bare.eq_ignore_ascii_case("nothing new")
}

/// Only for an automation that is one question: the answers of several steps go to the steps after them.
fn is_one_question(definition: &AutomationDefinition) -> bool {
    match definition.steps.as_slice() {
        [Step::AskAgent(step)] => step.expects.as_ref().is_none_or(Vec::is_empty),
        _ => false,
    }
}

pub(super) async fn report_note(store: &RunStore, run_id: &str) -> Result<String, StoreError> {
    let Some(earlier) = store.earlier_reporting_runs(run_id, LOOK_BACK).await? else {
        return Ok(String::new());
    };
    let run = store.get_run(run_id).await?;
    if !run.is_some_and(|run| is_one_question(&run.checkpoint.definition)) {
        return Ok(String::new());
    }
    let previous = earlier
        .iter()
        .filter_map(last_answer)
        .find(|answer| !answer.trim().is_empty() && !is_nothing_new(answer));
    let intro = "\n\nThis runs by itself. Your final answer goes to the user's assistant, who tells \
                 the user.";
    Ok(match previous {
        Some(answer) => format!(
            "{intro} Your last answer with news was:\n<last_answer>\n{}\n</last_answer>\nIf \
             nothing has changed since then, answer with exactly: Nothing new.",
            truncate_with_ellipsis(answer, PREVIOUS_MAX_CHARS)
        ),
        None => format!("{intro} If there is nothing to tell, answer with exactly: Nothing new."),
    })
}

#[cfg(test)]
#[path = "report_note_tests.rs"]
mod tests;
