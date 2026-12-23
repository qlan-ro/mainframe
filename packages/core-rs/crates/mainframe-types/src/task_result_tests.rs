use super::*;

const A: &str = "<mainframe-task-result task=\"task_a\" chat=\"child_a\" status=\"completed\">\nAll good\n</mainframe-task-result>";
const B: &str = "<mainframe-task-result task=\"task_b\" chat=\"child_b\" status=\"failed\" effort=\"high\">\nBoom\n</mainframe-task-result>";

const SINGLE: &str = "<mainframe-task-result task=\"t\" chat=\"c\" status=\"completed\">done</mainframe-task-result>";
const SINGLE_A: &str = "<mainframe-task-result task=\"task_a\" chat=\"child_a\" status=\"completed\">OK</mainframe-task-result>";
const SINGLE_B: &str = "<mainframe-task-result task=\"task_b\" chat=\"child_b\" status=\"completed\">Done</mainframe-task-result>";
const TRAILING_CLOSE: &str = "<mainframe-task-result task=\"task_a\" chat=\"child_a\" status=\"completed\">\nOK</mainframe-task-result>";

fn quoting(body: &str) -> String {
    format!(
        "<mainframe-task-result task=\"task_c\" chat=\"child_c\" status=\"completed\" effort=\"medium\">\n{body}\n</mainframe-task-result>"
    )
}

fn pairs(list: &[(&str, &str)]) -> Vec<(String, String)> {
    list.iter()
        .map(|(t, s)| (t.to_string(), s.to_string()))
        .collect()
}

#[test]
fn reads_results_and_batches() {
    let cases = [
        (
            "one result",
            A.to_string(),
            pairs(&[("task_a", "completed")]),
        ),
        (
            "batch with effort",
            format!("\n {A}\n\n{B}\n"),
            pairs(&[("task_a", "completed"), ("task_b", "failed")]),
        ),
        (
            "quoted closing tag",
            format!(
                "{}\n\n{B}",
                quoting("Stopped at `</mainframe-task-result>` early.")
            ),
            pairs(&[("task_c", "completed"), ("task_b", "failed")]),
        ),
        (
            "quoted whole block",
            format!("{}\n\n{B}", quoting(&format!("Before:\n{A}\nAfter."))),
            pairs(&[("task_c", "completed"), ("task_b", "failed")]),
        ),
        (
            "quoted single-line block",
            format!("{}\n\n{B}", quoting(&format!("Before:\n{SINGLE}\nAfter."))),
            pairs(&[("task_c", "completed"), ("task_b", "failed")]),
        ),
        (
            "quoted single-line blocks within a line",
            quoting(&format!("See {SINGLE_A}{SINGLE_B}")),
            pairs(&[("task_c", "completed")]),
        ),
        (
            "block after inline prose",
            format!("{}\n\n{B}", quoting(&format!("Example: {A}\nAfter."))),
            pairs(&[("task_c", "completed"), ("task_b", "failed")]),
        ),
        (
            "adjacent blocks after inline prose",
            quoting(&format!("Example: {A}{B}\nAfter.")),
            pairs(&[("task_c", "completed")]),
        ),
        (
            "indented block within punctuation",
            quoting(&format!("Items:\n  - ({A}).")),
            pairs(&[("task_c", "completed")]),
        ),
        (
            "opening tag in a code span",
            quoting(
                "Emit `<mainframe-task-result task=\"t\" chat=\"c\" status=\"completed\">` first.",
            ),
            pairs(&[("task_c", "completed")]),
        ),
        (
            "single-line results",
            format!("{SINGLE}\n\n{SINGLE}"),
            pairs(&[("t", "completed"), ("t", "completed")]),
        ),
    ];
    for (name, text, expected) in cases {
        assert_eq!(task_result_statuses(&text), expected, "{name}");
    }
}

#[test]
fn rejects_text_that_is_not_only_results() {
    let cases = [
        ("plain", "plain".to_string()),
        ("leading prose", format!("Why is this raw?\n{A}")),
        ("trailing prose", format!("{A}\nalso this")),
        (
            "prose quoting a closing tag",
            format!("{A}\n\nWhy does this show </mainframe-task-result> raw?"),
        ),
        (
            "unterminated",
            "<mainframe-task-result task=\"t\" chat=\"c\" status=\"completed\">\nbody".to_string(),
        ),
        (
            "prose between results",
            format!("{A}\nWhy are these different?\n{B}"),
        ),
        ("prose between results on one line", format!("{A} Why? {B}")),
        (
            "prose between single-line results",
            format!("{SINGLE_A} Why? {SINGLE_B}"),
        ),
        (
            "prose after a single-line result",
            format!("{SINGLE_A} Why? {}", B.replace("failed", "completed")),
        ),
        (
            "question after a closing tag that ends its line",
            format!("{TRAILING_CLOSE}\nWhy?\n{B}"),
        ),
        (
            "inline question after a closing tag that ends its line",
            format!("{TRAILING_CLOSE}\nWhy? {B}"),
        ),
        (
            "question between a mid-line closing tag and a single-line result",
            format!("{TRAILING_CLOSE} Why? {SINGLE_B}"),
        ),
        (
            "prose among several results",
            format!("{A}\n\n{B}\nAnd this one?\n\n{A}"),
        ),
        (
            "prose before a stray closing tag",
            format!("{A}\nWhy?\n</mainframe-task-result>"),
        ),
        (
            "a closing line followed by a malformed opening",
            quoting("</mainframe-task-result>\n<mainframe-task-result task=\"bad id\">"),
        ),
        ("malformed first opening", A.replace("task_a", "bad id")),
        ("uppercase effort", B.replace("high", "High")),
        ("missing chat", A.replace(" chat=\"child_a\"", "")),
    ];
    for (name, text) in cases {
        assert!(task_result_statuses(&text).is_empty(), "{name}");
    }
}

#[test]
fn joins_split_text_blocks() {
    let (head, tail) = B.split_at(30);
    assert!(is_task_result([
        Some(A),
        None,
        Some("\n\n"),
        Some(head),
        Some(tail)
    ]));
    assert!(!is_task_result([Some(A), Some("\nmore")]));
    assert!(!is_task_result([None]));
}

#[test]
fn a_result_behind_the_turns_private_text_is_still_one() {
    let folders = crate::session_folders::render("/w/site", &["/w/briefs".into()]).unwrap();
    let sent = |text: &str| crate::project_bots::prepend_instructions(&folders, text);
    assert!(is_task_result([Some(sent(A).as_str())]));
    assert!(!is_task_result([Some(sent("all good").as_str())]));
}
