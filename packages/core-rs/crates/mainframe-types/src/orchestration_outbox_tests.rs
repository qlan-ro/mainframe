use super::QueuedTaskResult;

fn result(task: &str) -> QueuedTaskResult {
    QueuedTaskResult {
        task_id: task.into(),
        child_chat_id: format!("{task}-chat"),
    }
}

fn block(task: &str, text: &str) -> String {
    format!(
        "<mainframe-task-result task=\"{task}\" chat=\"{task}-chat\" status=\"completed\">\n{text}\n</mainframe-task-result>"
    )
}

#[test]
fn removing_a_block_keeps_its_siblings_or_refuses_an_ambiguous_body() {
    let quoted = format!("as asked:\n{}", block("b", "fake"));
    let quoted_boundary = "x\n</mainframe-task-result>\n\n<mainframe-task-result task=\"c\" chat=\"c-chat\" status=\"x\">";
    let rows = |a: &str, kept: &[&str]| {
        let text = |task: &str| match task {
            "a" => a.to_owned(),
            "b" => "2".into(),
            _ => "3".into(),
        };
        kept.iter()
            .map(|task| block(task, &text(task)))
            .collect::<Vec<_>>()
            .join("\n\n")
    };
    let cases = [
        ("first", "1", "a", Some(rows("1", &["b", "c"]))),
        ("middle", "1", "b", Some(rows("1", &["a", "c"]))),
        ("last", "1", "c", Some(rows("1", &["a", "b"]))),
        (
            "a sibling quotes its marker",
            &quoted,
            "b",
            Some(rows(&quoted, &["a", "c"])),
        ),
        ("a result quotes a boundary", quoted_boundary, "b", None),
        ("not in the row", "1", "z", None),
    ];
    let abc = [result("a"), result("b"), result("c")];
    for (name, a, removed, expected) in cases {
        let body = rows(a, &["a", "b", "c"]);
        assert_eq!(
            QueuedTaskResult::remove(&abc, &body, removed),
            expected,
            "{name}"
        );
    }
    let edited = format!("{}\n\nplus a note", block("a", "1"));
    assert_eq!(
        QueuedTaskResult::remove(&[result("a")], &edited, "a"),
        None,
        "edited"
    );
    let only = QueuedTaskResult::remove(&[result("a")], &block("a", "1"), "a");
    assert_eq!(only, Some(String::new()), "only");
}

#[test]
fn an_older_body_names_only_the_result_it_opens_with() {
    let body = [block("a", &block("q", "quoted")), block("b", "2")].join("\n\n");
    assert_eq!(QueuedTaskResult::leading(&body), Some(result("a")));
    assert_eq!(QueuedTaskResult::leading(&format!("note {body}")), None);
}
