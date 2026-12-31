//! What the agent of an assistant's automation hears about its answer: who reads it, and what its
//! last one said.

use chrono::{DateTime, Local};
use mainframe_types::chat_text::truncate_with_ellipsis;

use crate::domain::{AutomationDefinition, ChipPart, Step};
use crate::error::StoreError;
use crate::service::news::last_answer;
use crate::store::RunStore;

const PREVIOUS_MAX_CHARS: usize = 4_000;

/// Only for an automation that is one question, the same each time: the answers of several steps go
/// to the steps after them, and a value filled in makes it another question.
fn is_one_question(definition: &AutomationDefinition) -> bool {
    match definition.steps.as_slice() {
        [Step::AskAgent(step)] => {
            let asks_the_same = |part: &ChipPart| matches!(part, ChipPart::Text(_));
            step.expects.as_ref().is_none_or(Vec::is_empty) && step.prompt.iter().all(asks_the_same)
        }
        _ => false,
    }
}

pub(super) async fn report_note(store: &RunStore, run_id: &str) -> Result<String, StoreError> {
    let run = store.reporting_run(run_id).await?;
    if !run.is_some_and(|run| is_one_question(&run.checkpoint.definition)) {
        return Ok(String::new());
    }
    let mut note = String::from(
        "\n\nThis runs by itself. Your final answer goes to the user's assistant, who tells the user.",
    );
    let told = store.last_told_run(run_id).await?;
    if let Some((run, answer)) = told.as_ref().and_then(|run| Some((run, last_answer(run)?))) {
        let at =
            DateTime::from_timestamp_millis(run.finished_at.unwrap_or(run.started_at)).map(|at| {
                at.with_timezone(&Local)
                    .format(", from %A, %B %-d, %Y at %H:%M,")
            });
        note.push_str(&format!(
            " Your last answer{} was:\n<last_answer>\n{}\n</last_answer>\nIt is \
             only there to compare with. If this task looks for something new or changed, start with \
             what is new since then, or with one sentence that nothing is. Give your full answer again \
             below that, because the next run compares with it. A reminder, or anything else that is \
             wanted each time, you do as if for the first time, without a word about the last one.",
            at.map(|at| at.to_string()).unwrap_or_default(),
            truncate_with_ellipsis(answer, PREVIOUS_MAX_CHARS)
        ));
    }
    Ok(note)
}
