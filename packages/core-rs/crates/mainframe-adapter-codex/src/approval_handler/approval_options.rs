//! Adapter-supplied option lists for Codex `ControlRequest`s: approvals offer
//! accept/acceptForSession/decline; `requestUserInput` offers its own real
//! question choices — no synthetic decline (decline is scoped to approvals
//! only; a generic client declines a question via `session/cancel`, the
//! ACP-mandated path).

use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use mainframe_types::acp::permission::{PermissionOption, PermissionOptionKind};
use serde_json::json;

/// `item/commandExecution/requestApproval` and `item/fileChange/requestApproval`'s
/// fixed triad. Option ids are Codex's own decision strings, so `resolve`
/// needs no separate id-to-decision table.
pub(crate) fn approval_triad() -> Vec<PermissionOption> {
    vec![
        PermissionOption {
            option_id: "accept".to_string(),
            name: "Accept".to_string(),
            kind: PermissionOptionKind::AllowOnce,
            meta: None,
        },
        PermissionOption {
            option_id: "acceptForSession".to_string(),
            name: "Accept for session".to_string(),
            kind: PermissionOptionKind::AllowAlways,
            meta: None,
        },
        PermissionOption {
            option_id: "decline".to_string(),
            name: "Decline".to_string(),
            kind: PermissionOptionKind::RejectOnce,
            meta: None,
        },
    ]
}

/// `AskUserQuestion`'s options: one per flattened Codex choice that carries
/// a label, all `AllowOnce` — selecting any offered choice picks an answer,
/// never a decline. Each option's meta carries `updatedInput.answers`
/// keyed by the question text, which `question_answers` reads as an older
/// client's text-keyed answer (it reaches a single question).
pub(crate) fn ask_user_question_options(
    request_id: &str,
    question_text: &str,
    flat_labels: &[String],
) -> Vec<PermissionOption> {
    if unanswerable("AskUserQuestion", request_id, flat_labels) {
        return Vec::new();
    }
    flat_labels
        .iter()
        .enumerate()
        .filter(|(_, label)| !label.trim().is_empty())
        .map(|(i, label)| PermissionOption {
            option_id: format!("choice-{i}"),
            name: label.clone(),
            kind: PermissionOptionKind::AllowOnce,
            meta: Some(json!({
                MAINFRAME_META_NAMESPACE: {
                    "updatedInput": { "answers": { question_text: label } }
                }
            })),
        })
        .collect()
}

/// `ExitPlanMode`'s options: one per labelled Codex choice. `resolve`'s
/// ExitPlanMode branch reads `behavior` alone and ignores `updated_input`
/// (`find_by_prefix`'s yes/no label matching), so a choice whose label starts
/// with "no" maps to `RejectOnce` and everything else to `AllowOnce`,
/// matching that branch's own effect exactly.
pub(crate) fn exit_plan_mode_options(
    request_id: &str,
    flat_labels: &[String],
) -> Vec<PermissionOption> {
    if unanswerable("ExitPlanMode", request_id, flat_labels) {
        return Vec::new();
    }
    flat_labels
        .iter()
        .enumerate()
        .filter(|(_, label)| !label.trim().is_empty())
        .map(|(i, label)| PermissionOption {
            option_id: format!("choice-{i}"),
            name: label.clone(),
            kind: if label.to_lowercase().starts_with("no") {
                PermissionOptionKind::RejectOnce
            } else {
                PermissionOptionKind::AllowOnce
            },
            meta: None,
        })
        .collect()
}

/// Whether there is nothing here a client could pick: Codex sent no options,
/// or every label arrived blank — the labels are read with `unwrap_or("")`,
/// so an option object carrying no string label reaches us as an empty one.
/// Said out loud, because the facade turns an empty option list into a gate
/// offering reject alone (`mainframe_acp::gates`); without this line that gate
/// reads as a daemon bug rather than as the labels Codex never sent.
fn unanswerable(tool_name: &str, request_id: &str, flat_labels: &[String]) -> bool {
    if flat_labels.iter().any(|label| !label.trim().is_empty()) {
        return false;
    }
    tracing::warn!(
        tool_name,
        request_id,
        "codex sent no usable option labels; the gate can only be rejected"
    );
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An option object without a string label arrives as a blank label; its
    /// button would be nameless and answer with an empty string.
    #[test]
    fn only_labelled_choices_are_offered_and_they_keep_their_index() {
        let kept = "No, keep planning";
        for (labels, expected) in [
            (vec![], vec![]),
            (vec!["", "   "], vec![]),
            (vec!["   ", kept], vec![("choice-1", kept)]),
        ] {
            let labels: Vec<String> = labels.into_iter().map(str::to_owned).collect();
            for options in [
                exit_plan_mode_options("req_1", &labels),
                ask_user_question_options("req_1", "Which file?", &labels),
            ] {
                let offered: Vec<_> = options
                    .iter()
                    .map(|option| (option.option_id.as_str(), option.name.as_str()))
                    .collect();
                assert_eq!(offered, expected, "{labels:?}");
            }
        }
    }
}
