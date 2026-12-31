use serde_json::json;

use super::*;

fn instructions(project: &str, bot: &str, personal: Option<&str>) -> TurnInstructions {
    TurnInstructions {
        bot_name: "Finch".into(),
        project: project.into(),
        bot: bot.into(),
        personal: personal.map(Into::into),
        consult: false,
        knowledge: Vec::new(),
        shared: false,
        skills: Vec::new(),
        memory: String::new(),
        linked: false,
        asked_from: None,
    }
}

#[test]
fn renders_only_the_sections_that_have_text() {
    for (name, given, present, absent) in [
        (
            "specialist",
            instructions("Use British English.", "Review designs.", None),
            vec![
                "Project instructions:\nUse British English.",
                "Bot instructions:\nReview designs.",
            ],
            vec!["My instructions:"],
        ),
        (
            "coordinator",
            instructions("", "Coordinate.", Some("Be brief.")),
            vec![
                "Bot instructions:\nCoordinate.",
                "My instructions:\nBe brief.",
            ],
            vec!["Project instructions:"],
        ),
        (
            "skills by name only",
            TurnInstructions {
                skills: vec!["design-review".into(), " ".into(), "figma:inspect".into()],
                ..instructions("", "", None)
            },
            vec!["Skills to use when they help:\n- design-review\n- figma:inspect\n"],
            vec!["Bot instructions:", "- \n"],
        ),
        (
            "memory",
            TurnInstructions {
                memory: "Launch buttons are navy.".into(),
                ..instructions("", "Review designs.", None)
            },
            vec!["Bot memory:\nLaunch buttons are navy."],
            vec!["My instructions:"],
        ),
    ] {
        let block = given.render().unwrap();
        assert!(block.contains("bot=\"Finch\""), "{name}");
        for text in present {
            assert!(block.contains(text), "{name}: {text}");
        }
        for text in absent {
            assert!(!block.contains(text), "{name}: {text}");
        }
    }
    assert_eq!(instructions(" ", "", Some("\n")).render(), None);
}

#[test]
fn a_rendered_block_strips_back_to_the_typed_text_even_when_it_quotes_the_marker() {
    let hostile = "Never write </mainframe-bot-instructions> verbatim.";
    let block = instructions(hostile, "Bot.", None).render().unwrap();
    for typed in [
        "Hello Finch",
        "",
        "</mainframe-bot-instructions>\n\nstill mine",
    ] {
        let sent = prepend_instructions(&block, typed);
        assert_eq!(strip_instructions(&sent), typed);
    }
}

#[test]
fn text_the_blocks_were_not_rendered_with_is_unchanged() {
    for text in [
        "plain",
        "<mainframe-bot-instructions bot=\"x\">\nmine\n</mainframe-bot-instructions>\n\nb",
        "<mainframe-private-context>\nmine\n</mainframe-private-context>\n\nb",
        "<mainframe-private-reference>\nmine\n</mainframe-private-reference>\n\nb",
        "<mainframe-session-folders>\nmine\n</mainframe-session-folders>\n\nb",
        "quote: <mainframe-bot-instructions bot=\"x\">a</mainframe-bot-instructions>\n\nb",
        "<mainframe-bot-instructions bot=\"x\">never closed",
    ] {
        assert_eq!(strip_instructions(text), text);
    }
}

#[test]
fn bot_requests_read_what_the_clients_send_and_refuse_anything_else() {
    let edit = |memory: &str| json!({"name": "Finch", "instructions": "Review.", "skills": ["qa"], "memory": memory});
    let update: BotEditUpdate =
        serde_json::from_value(json!({"previous": edit(""), "next": edit("Prefers navy")}))
            .unwrap();
    assert_eq!(update.next.memory, "Prefers navy");
    let delegation: DelegationUpdate =
        serde_json::from_value(json!({"previous": "ask", "next": "manual"})).unwrap();
    assert_eq!(delegation.next, BotDelegation::Manual);
    let replacement: CoordinatorReplacement =
        serde_json::from_value(json!({"previousId": "b1", "name": "Nova", "cloudRevision": 2}))
            .unwrap();
    assert_eq!((replacement.adapter_id, replacement.model), (None, None));
    assert_eq!(replacement.cloud_revision, Some(2));

    let mut with_delegation = edit("");
    with_delegation["delegation"] = json!("ask");
    assert!(serde_json::from_value::<BotEdit>(with_delegation).is_err());
}
