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

#[test]
fn string_commands_without_a_base_read_the_local_skill_in_parent_and_child() {
    let dir = crate::skills::home_dir().join(".claude/skills/query");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("SKILL.md"), "---\nname: query\n---\nLocal marker").unwrap();
    let raw = "<command-name>query</command-name>\n<skill-format>true</skill-format>\nMarker text";
    let event = user(json!(raw), json!({}));
    let sink = run([event.clone(), child(event)]);
    assert_eq!(sink.all("on_skill_loaded")[0]["content"], "Local marker");
    assert_eq!(
        sink.all("on_subagent_child")[0]["blocks"][0]["content"],
        "Local marker"
    );
}

#[cfg(unix)]
#[tokio::test]
async fn project_skill_links_stay_inside_the_project_in_commands_and_the_panel() {
    let tmp = tempfile::tempdir().unwrap();
    let project = tmp.path().join("project");
    let cwd = project.to_str().unwrap();
    let session = session_at(cwd, Arc::default());
    for (name, alias, target) in [
        ("review", "audit", tmp.path().join("outside.md")),
        ("query", "search", project.join("inside.md")),
    ] {
        let dir = project.join(".claude/skills").join(name);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&target, format!("---\nname: {alias}\n---\n{name}")).unwrap();
        std::os::unix::fs::symlink(&target, dir.join("SKILL.md")).unwrap();
        for invocation in [name, alias] {
            let command = format!("<command-name>{invocation}</command-name>");
            let sink = RecordingSink::default();
            feed(&session, &sink, child(user(json!(command), json!({}))));
            let calls = sink.all("on_subagent_child");
            if name == "review" {
                assert!(calls.is_empty(), "{invocation}: {calls:?}");
            } else {
                assert_eq!(calls[0]["blocks"][0]["content"], "query");
            }
        }
    }
    let commands = project.join(".claude/commands/team");
    std::fs::create_dir_all(&commands).unwrap();
    std::os::unix::fs::symlink(tmp.path().join("outside.md"), commands.join("review.md")).unwrap();
    let skills = crate::skills::list_skills(cwd).await;
    assert_eq!(skills.len(), 1);
    assert_eq!(skills[0].name, "query");
}

fn untagged_load(project: &str, dir: &std::path::Path) -> Vec<Value> {
    let raw = format!("Base directory for this skill: {}\nLoaded", dir.display());
    let sink = RecordingSink::default();
    feed(
        &session_at(project, Arc::default()),
        &sink,
        user(text(&raw), json!({})),
    );
    sink.all("on_skill_file")
}

#[test]
fn untagged_scoped_skills_keep_their_project_relative_name() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("apps/web/.claude/skills/deploy");
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("SKILL.md");
    std::fs::write(&file, "Deploy").unwrap();
    for base in [&dir, &file] {
        assert_eq!(
            untagged_load(tmp.path().to_str().unwrap(), base),
            [json!({"path":file.canonicalize().unwrap(),"displayName":"apps/web:deploy"})]
        );
    }
}

#[test]
fn untagged_plugin_skills_use_the_selected_install_even_with_a_personal_namesake() {
    let home = crate::skills::home_dir();
    let root = crate::skill_path::versioned_plugin("/project");
    let dir = root.join("skills/query");
    for folder in [&dir, &home.join(".claude/skills/query")] {
        std::fs::create_dir_all(folder).unwrap();
        std::fs::write(folder.join("SKILL.md"), "Query").unwrap();
    }
    let file = dir.canonicalize().unwrap().join("SKILL.md");
    assert_eq!(
        untagged_load("/project", &dir),
        [json!({"path":file,"displayName":"tools:query"})]
    );
    assert!(untagged_load("/elsewhere", &dir).is_empty());
}

#[cfg(unix)]
#[tokio::test]
async fn trusted_personal_links_remain_available_outside_the_project() {
    let project = tempfile::tempdir().unwrap();
    let cwd = project.path().to_str().unwrap();
    let home = crate::skills::home_dir();
    let dir = home.join(".claude/skills/query");
    let target = home.join("shared.md");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(&target, "---\nname: search\n---\nPersonal").unwrap();
    std::os::unix::fs::symlink(&target, dir.join("SKILL.md")).unwrap();
    let event = user(json!("<command-name>search</command-name>"), json!({}));
    let sink = RecordingSink::default();
    feed(&session_at(cwd, Arc::default()), &sink, event);
    assert_eq!(sink.all("on_skill_loaded")[0]["content"], "Personal");
    let skills = crate::skills::list_skills(cwd).await;
    assert_eq!(skills.len(), 1);
    assert_eq!(skills[0].name, "query");
}
