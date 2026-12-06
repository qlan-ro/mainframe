use super::*;
use std::io::Read;

#[tokio::test]
async fn update_agent_atomically_replaces_content_and_removes_temporary_file() {
    let root = tempfile::tempdir().unwrap();
    let project = root.path().to_str().unwrap();
    let created = create_agent(
        project,
        &CreateAgentInput {
            name: "test-agent".into(),
            description: "draft".into(),
            content: "original".into(),
            scope: AgentScope::Project,
        },
    )
    .await
    .unwrap();
    let path = Path::new(&created.file_path);
    let mut previous = std::fs::File::open(path).unwrap();

    update_agent(&created.id, project, "# revised")
        .await
        .unwrap();

    let mut previous_contents = String::new();
    previous.read_to_string(&mut previous_contents).unwrap();
    assert_eq!(previous_contents, "# test-agent\n\noriginal");
    assert_eq!(fs::read_to_string(path).await.unwrap(), "# revised");
    let files = std::fs::read_dir(path.parent().unwrap())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect::<Vec<_>>();
    assert_eq!(files, ["test-agent.md"]);
}
