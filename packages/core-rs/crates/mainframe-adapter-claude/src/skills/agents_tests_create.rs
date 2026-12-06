use super::*;

#[tokio::test]
async fn create_agent_leaves_only_the_definition() {
    let root = tempfile::tempdir().unwrap();
    let created = create_agent(
        root.path().to_str().unwrap(),
        &CreateAgentInput {
            name: "review".into(),
            description: String::new(),
            content: "Reviews code".into(),
            scope: AgentScope::Project,
        },
    )
    .await
    .unwrap();
    let path = Path::new(&created.file_path);
    let names: Vec<_> = std::fs::read_dir(path.parent().unwrap())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(names, ["review.md"]);
}
