use super::*;
use serde_json::json;

fn starts(old: &str, new: &str) -> Vec<(i64, i64, i64, i64)> {
    diff::hunks(old, new)
        .iter()
        .map(|h| (h.old_start, h.old_lines, h.new_start, h.new_lines))
        .collect()
}

#[test]
fn hunks_number_lines_and_share_context_that_meets() {
    let lines = |edit: &dyn Fn(usize) -> Option<String>| -> String {
        (1..=20)
            .filter_map(|n| Some(format!("{}\n", edit(n)?)))
            .collect()
    };
    let file = lines(&|n| Some(n.to_string()));
    let near = lines(&|n| {
        Some(if n == 5 || n == 11 {
            format!("changed {n}")
        } else {
            n.to_string()
        })
    });
    assert_eq!(starts(&file, &near), [(2, 13, 2, 13)]);
    let far = lines(&|n| (n != 19).then(|| if n == 2 { "two".into() } else { n.to_string() }));
    assert_eq!(starts(&file, &far), [(1, 5, 1, 5), (16, 5, 16, 4)]);
    assert_eq!(starts("", "a\nb\n"), [(0, 0, 1, 2)]);
    assert_eq!(starts("a\n", "a\nb\n"), [(1, 1, 1, 2)]);
    assert!(diff::hunks(&file, &file).is_empty());
}

#[test]
fn a_read_numbers_its_lines_and_keeps_what_follows() {
    let whole = "Showing lines 1-2 of 2\n1: fn main() {\n2: }\n(no newline at end of file)";
    assert_eq!(
        output::read(whole),
        "1\tfn main() {\n2\t}\n(no newline at end of file)"
    );
    let part = "Showing lines 3-4 of 9\n3: a\n4:";
    assert_eq!(output::read(part), "3\ta\n4\t\nShowing lines 3-4 of 9");
    for text in ["Showing lines 1-2 of 2\n1: a\n3: c", "1: a\n2: b", "plain"] {
        assert_eq!(output::read(text), text);
    }
}

#[test]
fn a_command_keeps_output_the_agent_did_not_head_with_its_exit_code() {
    let fields = |output: &str, code| {
        let raw = json!({"rawOutput":{"output":output,"exit_code":code}});
        raw.as_object().unwrap().clone()
    };
    let headed = "Command exited with code 0.\n\nCommand output:\na\r\nb\r\n";
    assert_eq!(
        output::shell(&fields(headed, 0)),
        ("a\nb\n".into(), Some(0))
    );
    let other = "Command exited with code 2.\n\nCommand output:\nx\n";
    assert_eq!(
        output::shell(&fields(other, 1)),
        (format!("Exit code 1\n{other}"), Some(1))
    );
}

#[test]
fn an_unknown_call_keeps_its_title_arguments_and_output() {
    let mut call = Call::default();
    call.merge(
        &json!({"toolCallId":"t","title":"Open browser","kind":"other",
        "rawInput":{"url":"https://example.test"},"status":"in_progress"}),
    );
    call.merge(&json!({"toolCallId":"t","status":"completed","rawOutput":{"tabs":1}}));
    let shape = call.shape();
    assert!(shape.generic);
    assert_eq!(
        (shape.name.as_str(), &shape.input["url"]),
        ("Open browser", &json!("https://example.test"))
    );
    call.tool_use("t");
    assert_eq!(json!(call.result("t", false))["content"], "{\"tabs\":1}");
}
