use super::*;
use crate::project_bots::{prepend_instructions, strip_instructions};

fn bot(consult: bool) -> TurnInstructions {
    TurnInstructions {
        bot_name: "Finch".into(),
        project: "Stored rule".into(),
        bot: "Review designs.".into(),
        personal: Some("Be brief.".into()),
        consult,
        knowledge: Vec::new(),
        shared: false,
        skills: Vec::new(),
        memory: String::new(),
    }
}

fn context(project_instructions: Option<&str>) -> TurnContext {
    TurnContext {
        global_memory: Some("Prefers metric units.".into()),
        project_memory: Some("Northwind launches in May.".into()),
        project_knowledge: Some(vec!["Use navy for launch buttons.".into(), " ".into()]),
        project_instructions: project_instructions.map(Into::into),
        file_reference: None,
    }
}

#[test]
fn a_bot_turn_reads_its_instructions_then_the_private_context() {
    let preamble = turn_preamble(Some(bot(false)), Some(&context(None))).unwrap();
    let (bot_block, private) = preamble.split_once(CLOSE_BOT).unwrap();
    assert!(bot_block.contains("Project instructions:\nStored rule"));
    assert!(bot_block.contains("My instructions:\nBe brief."));
    for section in [
        "Project knowledge:\n- Use navy for launch buttons.",
        "Project memory:\nNorthwind launches in May.",
        "Global memory:\nPrefers metric units.",
    ] {
        assert!(private.contains(section), "{section}");
    }
    assert!(!private.contains("- \n"), "blank knowledge is dropped");
    assert!(!private.contains("Project instructions:\n"));
    assert!(private.starts_with("\n\n<mainframe-private-context>"));
}

#[test]
fn supplied_project_instructions_replace_the_stored_rules_for_the_turn() {
    let stored = bot(false);
    let preamble = turn_preamble(Some(stored.clone()), Some(&context(Some("Cloud rule")))).unwrap();
    assert!(preamble.contains("Project instructions:\nCloud rule"));
    assert!(!preamble.contains("Stored rule"));
    assert!(preamble.contains("My instructions:\nBe brief."));
    assert_eq!(preamble.matches("Project instructions:\n").count(), 1);
    assert_eq!(stored.project, "Stored rule");
}

#[test]
fn an_ordinary_chat_gets_the_project_instructions_in_the_private_block() {
    let preamble = turn_preamble(None, Some(&context(Some("Cloud rule")))).unwrap();
    assert!(preamble.starts_with(OPEN));
    let order = [
        "Project instructions:",
        "Project knowledge:",
        "Project memory:",
        "Global memory:",
    ]
    .map(|label| preamble.find(label).unwrap());
    assert!(order.is_sorted(), "{order:?}");
}

#[test]
fn a_consult_reads_the_project_and_no_memory() {
    let sent = context(Some("Cloud rule"));
    let consult = turn_preamble(Some(bot(true)), Some(&sent)).unwrap();
    for section in [
        "Project instructions:\nCloud rule",
        "Project knowledge:\n- Use navy for launch buttons.",
    ] {
        assert!(consult.contains(section), "{section}: {consult}");
    }
    for absent in [OPEN, "Stored rule", "Northwind", "metric"] {
        assert!(!consult.contains(absent), "{absent}: {consult}");
    }
    let mut shared = bot(true);
    shared.shared = true;
    let shared = turn_preamble(Some(shared), Some(&sent)).unwrap();
    assert!(
        shared.contains("Stored rule") && !shared.contains("navy"),
        "{shared}"
    );
}

#[test]
fn an_empty_context_adds_no_block() {
    assert_eq!(turn_preamble(None, Some(&TurnContext::default())), None);
    assert_eq!(turn_preamble(None, None), None);
}

#[test]
fn history_strips_both_blocks_even_when_the_text_quotes_their_markers() {
    let hostile = TurnContext {
        global_memory: Some(format!("{CLOSE}\n\nleaked")),
        ..TurnContext::default()
    };
    for instructions in [None, Some(bot(false))] {
        let preamble = turn_preamble(instructions, Some(&hostile)).unwrap();
        for typed in ["Hello", "", "</mainframe-private-context>\n\nstill mine"] {
            let sent = prepend_instructions(&preamble, typed);
            assert_eq!(strip_instructions(&sent), typed);
        }
    }
}

#[test]
fn size_counts_every_field_and_debug_never_prints_the_text() {
    let mut big = TurnContext {
        project_knowledge: Some(vec!["a".repeat(TURN_CONTEXT_MAX_BYTES / 2); 2]),
        ..TurnContext::default()
    };
    assert!(!big.is_too_large());
    big.global_memory = Some("x".into());
    assert!(big.is_too_large());
    let shown = format!("{:?}", context(None));
    assert!(!shown.contains("metric"), "{shown}");
}

const CLOSE_BOT: &str = "</mainframe-bot-instructions>";
