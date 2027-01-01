use super::*;

fn lets(approves: Approves, request: &Value, kinds: &[&str], project: &Path) -> Option<String> {
    let option = |kind: &&str| json!({"optionId":kind,"name":kind,"kind":kind});
    let options = kinds.iter().map(option).collect::<Vec<_>>();
    let options: Vec<PermissionOption> = serde_json::from_value(json!(options)).unwrap();
    let chosen = approves.option(request, &options, project)?;
    Some(chosen.option_id.clone())
}

fn edits(tool: Value, project: &Path) -> bool {
    lets(
        Approves::Edits,
        &json!({"toolCall":tool}),
        &["allow_always", "allow_once"],
        project,
    )
    .inspect(|id| assert_eq!(id, "allow_once"))
    .is_some()
}

#[test]
fn auto_edits_covers_only_files_that_really_are_in_the_project() {
    let root = tempfile::tempdir().unwrap();
    let project = root.path().join("project");
    let outside = root.path().join("outside");
    std::fs::create_dir_all(project.join("src")).unwrap();
    std::fs::create_dir(&outside).unwrap();
    std::os::unix::fs::symlink(&outside, project.join("link")).unwrap();
    std::os::unix::fs::symlink(outside.join("new.txt"), project.join("dangling")).unwrap();
    let at = |path: &str| project.join(path).display().to_string();
    for (path, covered) in [
        (at("src/main.rs"), true),
        (at("new/folder/file.txt"), true),
        ("src/main.rs".into(), true),
        (at("link/file.txt"), false),
        (at("dangling"), false),
        (at("new/../../outside/file.txt"), false),
        (outside.join("file.txt").display().to_string(), false),
        ("~/.zshrc".into(), false),
        ("~someone/file.txt".into(), false),
        ("'/etc/hosts'".into(), false),
        ("\"/etc/hosts\"".into(), false),
        ("`/etc/hosts`".into(), false),
        (" /etc/hosts".into(), false),
        ("src/main.rs ".into(), false),
    ] {
        let tool = json!({"kind":"edit","rawInput":{"file_path":path}});
        assert_eq!(edits(tool, &project), covered, "{path}");
    }
    let both = json!({"kind":"edit","locations":[{"path":at("a")},{"path":outside.join("b")}]});
    assert!(!edits(both, &project));
    assert!(!edits(json!({"kind":"edit"}), &project));
    let command = json!({"kind":"execute","rawInput":{"file_path":at("a")}});
    assert!(!edits(command, &project));
}

#[test]
fn only_unattended_gives_lasting_permission_or_opens_a_guarded_file() {
    let root = tempfile::tempdir().unwrap();
    let tool = json!({"kind":"edit","rawInput":{"file_path":"a"}});
    let plain = json!({"toolCall":tool});
    let hook = json!({"toolCall":tool,"_meta":{"hookAsk":{"name":"check"}}});
    let file = json!({"toolCall":tool,"_meta":{"kind":"git_hooks","description":"Runs later"}});
    let once: &[_] = &["allow_always", "allow_once"];
    let always: &[_] = &["allow_always"];
    for (request, kinds, by_edits, by_everything) in [
        (&plain, once, Some("allow_once"), Some("allow_once")),
        (&plain, always, None, Some("allow_always")),
        (&hook, once, None, Some("allow_once")),
        (&file, once, None, Some("allow_once")),
        (&plain, &["reject_once"], None, None),
    ] {
        for (approves, chosen) in [
            (Approves::Nothing, None),
            (Approves::Edits, by_edits),
            (Approves::Everything, by_everything),
        ] {
            let got = lets(approves, request, kinds, root.path());
            assert_eq!(got.as_deref(), chosen, "{approves:?} {request} {kinds:?}");
        }
    }
}
