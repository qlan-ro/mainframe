use super::*;

/// Global files keep absolute paths, so the daemon's file route can tell them
/// from the project's own, which are project-relative.
#[test]
fn context_files_are_reported_where_they_exist() {
    let (home, project) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let write = |dir: &Path, name: &str, content: &str| {
        let file = dir.join(name);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, content).unwrap();
    };
    let root = project.path().to_str().unwrap();
    let files = collect_claude_context_files(root, Some(home.path()));
    assert_eq!((files.global, files.project), (vec![], vec![]));

    write(home.path(), ".claude/CLAUDE.md", "global rules");
    write(project.path(), "CLAUDE.md", "root");
    write(project.path(), ".claude/AGENTS.md", "nested");
    let files = collect_claude_context_files(root, Some(home.path()));
    let entry = |path: PathBuf, content: &str, source| ContextFile {
        path: path.to_string_lossy().to_string(),
        content: content.to_string(),
        source,
    };
    let global = home.path().join(".claude").join("CLAUDE.md");
    let nested = Path::new(".claude").join("AGENTS.md");
    use ContextFileSource::{Global, Project};
    assert_eq!(files.global, [entry(global, "global rules", Global)]);
    assert_eq!(
        files.project,
        [
            entry("CLAUDE.md".into(), "root", Project),
            entry(nested, "nested", Project)
        ]
    );
}
