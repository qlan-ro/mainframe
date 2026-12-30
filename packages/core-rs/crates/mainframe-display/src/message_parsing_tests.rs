use super::*;

#[test]
fn command_wrappers_strip_to_empty_even_mid_stream() {
    let cases = [
        (
            "complete wrapper",
            "<mainframe-command name=\"init\" id=\"cmd_abc\">Do init work</mainframe-command>",
        ),
        (
            "body still streaming",
            "<mainframe-command name=\"review\">do it",
        ),
        ("open tag still streaming", "<mainframe-command na"),
    ];
    for (name, input) in cases {
        assert_eq!(strip_mainframe_command_tags(input), "", "{name}");
    }
}

#[test]
fn only_a_leading_command_tag_is_stripped() {
    let cases = [
        (
            "leading response",
            "\n<mainframe-command-response id=\"cmd_1\">\nanswer\n</mainframe-command-response>",
            "answer",
        ),
        (
            "response still streaming",
            "<mainframe-command-response id=\"cmd_1\">partial",
            "",
        ),
        (
            "prose mentions the open tag",
            "The `<mainframe-command` tag marks internal prompts. More text.",
            "The `<mainframe-command` tag marks internal prompts. More text.",
        ),
        (
            "prose quotes a whole response",
            "Wrap it: <mainframe-command-response>x</mainframe-command-response> done",
            "Wrap it: <mainframe-command-response>x</mainframe-command-response> done",
        ),
    ];
    for (name, input, expected) in cases {
        assert_eq!(strip_mainframe_command_tags(input), expected, "{name}");
    }
}

#[test]
fn a_prompt_that_quotes_command_tags_is_not_a_command() {
    let quoted = "Explain <command-name>/deploy</command-name> in this log";
    assert!(parse_command_message(quoted).is_none());
    let envelope =
        "<command-message>deploy</command-message>\n<command-name>/deploy</command-name>";
    assert_eq!(
        parse_command_message(envelope).unwrap().command_name,
        "deploy"
    );
}

#[test]
fn parse_command_message_uses_args_over_body() {
    let input = "<command-name>/deploy</command-name><command-args>prod</command-args>rest";
    let parsed = parse_command_message(input).unwrap();
    assert_eq!(parsed.command_name, "deploy");
    assert_eq!(parsed.user_text, "prod");
}

#[test]
fn attached_file_path_tags_decode_names_and_strip_tags_and_image_notes() {
    let cases = [
        (
            "entity-encoded name",
            "before <attached_file_path name=\"a &amp; b.txt\" /> after",
            vec!["a & b.txt"],
            "before  after",
        ),
        (
            "image coordinate note",
            "keep [Image: original 100x200, displayed at 50x100. Multiply coordinates by 2.0 to map to original image.] tail",
            vec![],
            "keep  tail",
        ),
    ];
    for (name, text, files, clean) in cases {
        let out = parse_attached_file_path_tags(text);
        let names: Vec<_> = out.files.iter().map(|f| f["name"].clone()).collect();
        assert_eq!(names, files, "{name}");
        assert_eq!(out.clean_text, clean, "{name}");
    }
}

#[test]
fn a_reloaded_prompt_shows_what_was_typed() {
    let command =
        "<mainframe-command name=\"launch-config\" id=\"cmd_1\">\nWrite it\n</mainframe-command>";
    let file = "<attached_file_path name=\"a.md\" path=\"/data/a.md\" />";
    let provider = "<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>the API</command-args>";
    for (sent, shown) in [
        ("Fix it", Some("Fix it".to_owned())),
        (&format!("{file}\n\nFix it"), Some("Fix it".to_owned())),
        (command, Some("/launch-config".to_owned())),
        (
            &format!("{file}\n\n{command}"),
            Some("/launch-config".to_owned()),
        ),
        (provider, Some("/review the API".to_owned())),
        ("<command-name>/clear</command-name>", None),
        (file, None),
        ("", None),
    ] {
        assert_eq!(crate::shown_prompt(sent), shown, "{sent}");
    }
}
