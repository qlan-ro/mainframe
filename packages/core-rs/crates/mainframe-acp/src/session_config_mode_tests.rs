use super::*;

#[test]
fn an_unsupported_unattended_default_is_neither_selected_nor_offered() {
    let t = tuning(None, false);
    let mut input = inputs(&[], None, &t);
    input.capabilities.auto_mode = true;
    input.capabilities.no_unattended = true;
    input.requested_mode = ExecutionMode::Yolo;
    let options = build_options(&input);
    let (current, offered) = select_state(&options, ids::MODE).unwrap();
    assert_eq!(current, "default");
    assert_eq!(offered, ["default", "acceptEdits", "auto"]);
    assert!(resolve_choice(&options, ids::MODE, &ConfigValue::Id("yolo".into())).is_err());
}

#[test]
fn the_reported_mode_wins_and_names_the_requested_one() {
    let models = catalog();
    let t = tuning(None, false);
    let rows = [
        ("nothing reported", None, false, "default", false, None),
        (
            "cli reports auto-edits",
            Some(PermissionMode::AcceptEdits),
            false,
            "acceptEdits",
            false,
            Some("default"),
        ),
        (
            "cli reports plan",
            Some(PermissionMode::Plan),
            false,
            "default",
            true,
            None,
        ),
        (
            "plan requested, unreported",
            None,
            true,
            "default",
            true,
            None,
        ),
    ];
    for (name, effective, plan_mode, mode, planning, requested) in rows {
        let mut input = inputs(&models, Some("fixture-swift"), &t);
        input.effective_mode = effective;
        input.plan_mode = plan_mode;
        let options = build_options(&input);
        let (current, values) = select_state(&options, ids::MODE).unwrap();
        assert_eq!(current, mode, "{name}");
        assert_eq!(
            values,
            ["default", "acceptEdits", "yolo"],
            "{name}: auto is unsupported"
        );
        let plan = &option(&options, ids::PLAN).unwrap().kind;
        assert_eq!(
            plan,
            &ConfigKind::Boolean {
                current_value: planning
            },
            "{name}"
        );
        let meta = option(&options, ids::MODE).unwrap().meta.clone();
        assert_eq!(
            meta,
            requested.map(|r| json!({ "_mainframe.dev": { "requested": r } })),
            "{name}"
        );
    }
}
