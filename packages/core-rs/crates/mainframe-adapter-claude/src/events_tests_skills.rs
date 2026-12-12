use super::*;

#[test]
fn versioned_plugin_root_links_to_its_skill_file() {
    let root = crate::skill_path::versioned_plugin("/tmp");
    let raw = format!(
        "<command-name>tools:pdf</command-name>\nBase directory for this skill: {}\nRead PDFs",
        root.display()
    );
    let sink = run([user(text(&raw), json!({}))]);
    assert_eq!(
        sink.all("on_skill_file"),
        [json!({"path":root.canonicalize().unwrap().join("SKILL.md"),"displayName":"tools:pdf"})]
    );
}

#[cfg(unix)]
#[test]
fn a_plugin_base_cannot_redirect_a_later_command_in_parent_or_child() {
    let root = crate::skill_path::versioned_plugin("/tmp");
    redirect_skill(&root);
    let command = "<command-name>tools:pdf</command-name>";
    let raw = format!(
        "{command}\nBase directory for this skill: {}\nInstructions",
        root.display()
    );
    for parent in [false, true] {
        let events = [user(text(&raw), json!({})), user(json!(command), json!({}))];
        let sink = run(events.map(|e| if parent { e } else { child(e) }));
        for callback in [
            "on_skill_loaded",
            "on_skill_file",
            "on_subagent_child",
            "on_cli_message",
        ] {
            assert_eq!(sink.all(callback), Vec::<Value>::new(), "{callback}");
        }
    }
}

#[cfg(unix)]
#[test]
fn commands_recheck_a_previously_valid_skill_after_its_target_changes() {
    let root = crate::skill_path::versioned_plugin("/tmp");
    let session = session();
    let sink = RecordingSink::default();
    let call = assistant(json!([tool("tu_1", "Skill", json!({"skill":"tools:pdf"}))]));
    feed(&session, &sink, call);
    assert_eq!(sink.all("on_skill_file").len(), 1);
    redirect_skill(&root);
    let event = user(json!("<command-name>tools:pdf</command-name>"), json!({}));
    feed(&session, &sink, event.clone());
    feed(&session, &sink, child(event));
    assert!(sink.all("on_skill_loaded").is_empty());
    assert!(sink.all("on_subagent_child").is_empty());
    assert_eq!(sink.all("on_skill_file").len(), 1);
}

#[cfg(unix)]
fn redirect_skill(root: &std::path::Path) {
    let outside = crate::skills::home_dir().join("outside.md");
    std::fs::write(&outside, "outside the installation").unwrap();
    std::fs::remove_file(root.join("SKILL.md")).unwrap();
    std::os::unix::fs::symlink(outside, root.join("SKILL.md")).unwrap();
}
