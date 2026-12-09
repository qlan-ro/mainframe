use super::*;

/// The prompt states the rules the launcher enforces (`mainframe-launch`) and no
/// longer forbids string ports, which `parse_launch_config` accepts.
#[test]
fn launch_config_command_states_the_launcher_rules() {
    assert_eq!(get_mainframe_commands().len(), 1);
    assert!(find_mainframe_command("nope").is_none());
    let command = find_mainframe_command("launch-config").unwrap();
    assert_eq!(command.source, "mainframe");
    let prompt = command.prompt_template.unwrap();
    for rule in [
        "There is no `cwd` field",
        "${VAR:-default}",
        "the STRING \"1\"",
        "gates readiness",
        "\"${PORT:-3000}\"",
    ] {
        assert!(prompt.contains(rule), "prompt no longer states: {rule}");
    }
    assert!(!prompt.contains("NOT a string"));
}
