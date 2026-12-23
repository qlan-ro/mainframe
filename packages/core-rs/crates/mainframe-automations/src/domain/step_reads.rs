//! What a step reads: its token refs, and the scope they resolve in.

use std::borrow::Cow;

use super::scope::{TokenInfo, step_produces};
use super::step::Step;
use super::template::chip_tokens;
use super::token::TokenRef;

/// The scope a step's own refs resolve in. A loop's conditions are read after a
/// pass, so they see what the body produced as well as what came before it.
pub(crate) fn scope_of<'a>(step: &Step, before: &'a [TokenInfo]) -> Cow<'a, [TokenInfo]> {
    let Step::Loop(block) = step else {
        return Cow::Borrowed(before);
    };
    let mut scope = before.to_vec();
    scope.extend(block.steps.iter().flat_map(step_produces));
    Cow::Owned(scope)
}

/// Every `TokenRef` a step directly uses: chip-text fields plus the direct
/// refs (If condition tokens, Repeat `items`). Block bodies are walked
/// separately.
pub(crate) fn step_refs(step: &Step) -> Vec<&TokenRef> {
    match step {
        Step::AskAgent(s) => {
            let mut refs = chip_tokens(&s.prompt);
            if let Some(worktree) = &s.worktree {
                refs.extend(chip_tokens(&worktree.branch_name));
            }
            refs
        }
        Step::AskMe(_) | Step::Wait(_) | Step::Break(_) | Step::Retry(_) | Step::Parallel(_) => {
            Vec::new()
        }
        Step::RunAction(s) => s.params.values().flat_map(|p| chip_tokens(p)).collect(),
        Step::Notify(s) => chip_tokens(&s.message),
        Step::SetVariable(s) => chip_tokens(&s.value),
        Step::If(s) => s.conditions.iter().map(|c| &c.token).collect(),
        Step::Repeat(s) => vec![&s.items],
        Step::Loop(s) => s.conditions.iter().map(|c| &c.token).collect(),
    }
}
