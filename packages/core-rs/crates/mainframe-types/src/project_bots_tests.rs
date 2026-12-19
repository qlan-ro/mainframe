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
fn text_without_a_leading_complete_block_is_unchanged() {
    for text in [
        "plain",
        "quote: <mainframe-bot-instructions bot=\"x\">a</mainframe-bot-instructions>\n\nb",
        "<mainframe-bot-instructions bot=\"x\">never closed",
    ] {
        assert_eq!(strip_instructions(text), text);
    }
}
