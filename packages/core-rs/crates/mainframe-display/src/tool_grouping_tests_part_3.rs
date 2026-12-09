#[test]
fn groups_children_that_arrive_after_an_untagged_main_tool_in_the_same_turn() {
    let parts = vec![
        tc("Task", Some("t1")),
        tc("Bash", Some("m1")),
        tc_tagged("Bash", "c1", "t1"),
        tc_tagged("Read", "c2", "t1"),
    ];
    let result = group_task_children(&parts, &claude_cats());
    assert_eq!(result.len(), 2);
    match &result[0] {
        PartEntry::TaskGroup(e) => {
            assert_eq!(e.tool_call_id, "t1");
            assert_eq!(child_ids(&result[0]), vec!["c1", "c2"]);
        }
        other => panic!("expected _task_group, got {other:?}"),
    }
    assert_eq!(tool_call_id_of(&result[1]), "m1");
}

#[test]
fn drops_parts_tagged_with_an_unknown_parent_id() {
    let parts = vec![
        tc("Task", Some("t1")),
        tc_tagged("Bash", "c1", "t1"),
        tc_tagged("Bash", "x1", "toolu_unknown"),
    ];
    let result = group_task_children(&parts, &claude_cats());
    assert_eq!(result.len(), 1);
    assert_eq!(child_ids(&result[0]), vec!["c1"]);
}

/* ── with empty categories (no grouping) ─────────────────────────── */

#[test]
fn passes_all_tool_calls_through_ungrouped_with_empty_categories() {
    let parts = vec![
        tc("Read", Some("r1")),
        tc("Grep", Some("g1")),
        tc("TodoWrite", Some("h1")),
    ];
    let result = group_tool_call_parts(&parts, &empty_cats());
    assert_eq!(result.len(), 3);
}

/* ── groupTaskChildren ───────────────────────────────────────────── */

/* ── AskUserQuestion ───────────────────────────────────────────────── */

fn auq_cats() -> ToolCategories {
    ToolCategories {
        explore: HashSet::new(),
        hidden: HashSet::from(["AskUserQuestion".to_string()]),
        progress: HashSet::new(),
        subagent: HashSet::new(),
    }
}

fn tool_call_cat(id: &str, name: &str, category: Option<ToolCategory>) -> PartEntry {
    PartEntry::ToolCall {
        tool_call_id: id.to_string(),
        tool_name: name.to_string(),
        args: HashMap::new(),
        category,
        parent_tool_use_id: None,
    }
}

#[test]
fn a_task_id_repeated_in_one_turn_renders_once_at_its_first_position() {
    let parts = vec![
        tc("Task", Some("t1")),
        tc_tagged("Bash", "b1", "t1"),
        tc("Task", Some("t1")),
    ];
    let result = group_task_children(&parts, &claude_cats());
    assert_eq!(result.len(), 1);
    match &result[0] {
        PartEntry::TaskGroup(e) => assert_eq!(e.children, vec![tc_tagged("Bash", "b1", "t1")]),
        other => panic!("expected _task_group, got {other:?}"),
    }
}
