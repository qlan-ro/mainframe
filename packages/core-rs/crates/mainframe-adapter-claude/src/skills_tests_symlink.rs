use super::*;
use mainframe_types::skill::{CreateAgentInput, CreateSkillInput};
use std::os::unix::fs::symlink;

fn linked_definition(root: &Path, relative_path: &str) -> (PathBuf, PathBuf) {
    let target = root.join("shared.md");
    let alias = root.join(relative_path);
    std::fs::write(&target, "# original").unwrap();
    std::fs::create_dir_all(alias.parent().unwrap()).unwrap();
    symlink(&target, &alias).unwrap();
    (alias, target)
}

fn assert_write_through(alias: &Path, target: &Path, content: &str) {
    assert_eq!(std::fs::read_link(alias).unwrap(), target);
    assert_eq!(std::fs::read_to_string(target).unwrap(), content);
}

#[tokio::test]
async fn update_agent_preserves_symlink() {
    let root = tempfile::tempdir().unwrap();
    let (alias, target) = linked_definition(root.path(), ".claude/agents/review.md");
    update_agent(
        "claude:project:agent:review",
        root.path().to_str().unwrap(),
        "# revised",
    )
    .await
    .unwrap();
    assert_write_through(&alias, &target, "# revised");
}

#[tokio::test]
async fn create_agent_preserves_existing_symlink() {
    let root = tempfile::tempdir().unwrap();
    let (alias, target) = linked_definition(root.path(), ".claude/agents/review.md");
    let agent = create_agent(
        root.path().to_str().unwrap(),
        &CreateAgentInput {
            name: "review".into(),
            description: String::new(),
            content: "revised".into(),
            scope: AgentScope::Project,
        },
    )
    .await
    .unwrap();
    assert_write_through(&alias, &target, &agent.content);
}

#[tokio::test]
async fn update_skill_preserves_symlink() {
    let root = tempfile::tempdir().unwrap();
    let (alias, target) = linked_definition(root.path(), ".claude/skills/review/SKILL.md");
    update_skill(
        "claude:project:review",
        root.path().to_str().unwrap(),
        "# revised",
    )
    .await
    .unwrap();
    assert_write_through(&alias, &target, "# revised");
}

#[tokio::test]
async fn create_skill_preserves_existing_symlink() {
    let root = tempfile::tempdir().unwrap();
    let (alias, target) = linked_definition(root.path(), ".claude/skills/review/SKILL.md");
    let skill = create_skill(
        root.path().to_str().unwrap(),
        &CreateSkillInput {
            name: "review".into(),
            display_name: "Review".into(),
            description: "Reviews code".into(),
            content: "revised".into(),
            scope: AgentScope::Project,
        },
    )
    .await
    .unwrap();
    assert_write_through(&alias, &target, &skill.content);
}

#[tokio::test]
async fn update_legacy_command_preserves_symlink() {
    let root = tempfile::tempdir().unwrap();
    let (alias, target) = linked_definition(root.path(), ".claude/commands/team/review.md");
    update_skill(
        "claude:project:team:review",
        root.path().to_str().unwrap(),
        "# revised",
    )
    .await
    .unwrap();
    assert_write_through(&alias, &target, "# revised");
}
