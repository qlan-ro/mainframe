use super::Approves;
use serde_json::json;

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
    ] {
        let tool = json!({"kind":"edit","rawInput":{"file_path":path}});
        assert_eq!(Approves::Edits.covers(&tool, &project), covered, "{path}");
    }
    let both = json!({"kind":"edit","locations":[{"path":at("a")},{"path":outside.join("b")}]});
    assert!(!Approves::Edits.covers(&both, &project));
    assert!(!Approves::Edits.covers(&json!({"kind":"edit"}), &project));
    let command = json!({"kind":"execute","rawInput":{"file_path":at("a")}});
    assert!(!Approves::Edits.covers(&command, &project));
}
