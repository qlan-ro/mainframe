use super::*;

#[test]
fn an_agent_is_captioned_by_its_description_else_its_heading() {
    let declared = "Use this agent to write a spec from an approved brainstorm/design. Examples:\n\n<example>\nuser: \"hi\"\n</example>";
    let indented = declared.replace('\n', "\n  ");
    let long = "a".repeat(400);
    let inline = |text: &str| format!("---\nname: x\ndescription: {text}\n---\n\n# heading");
    let cut = format!("{}…", "a".repeat(200));
    for (case, raw, summary, full) in [
        (
            "block scalar",
            inline(&format!("|\n  {indented}")),
            "Use this agent to write a spec from an approved brainstorm/design.",
            Some(declared),
        ),
        (
            "markup first",
            inline("|\n  <example>\n  Actual description sentence here.\n  </example>"),
            "Actual description sentence here.",
            Some("<example>\nActual description sentence here.\n</example>"),
        ),
        (
            "abbreviation",
            inline("Runs e.g. codex or claude. Second sentence."),
            "Runs e.g. codex or claude.",
            Some("Runs e.g. codex or claude. Second sentence."),
        ),
        (
            "no terminator",
            inline("No terminator here just words"),
            "No terminator here just words",
            Some("No terminator here just words"),
        ),
        ("too long", inline(&long), &cut, Some(&long)),
        ("empty description", inline(""), "heading", None),
        (
            "no frontmatter",
            "# legacy\n\nBody text.".into(),
            "legacy",
            None,
        ),
    ] {
        let derived = derive_agent_description(&raw);
        assert_eq!(derived.summary, summary, "{case}");
        let derived = derived.full.as_deref().map(str::trim_end);
        assert_eq!(derived, full, "{case}");
    }
}
