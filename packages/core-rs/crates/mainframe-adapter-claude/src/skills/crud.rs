//! Skill CRUD: create/update/delete `.claude/skills/*/SKILL.md`.

use std::path::{Path, PathBuf};

use mainframe_types::skill::{AgentScope, CreateSkillInput, Skill, SkillScope};
use tokio::fs;

use crate::frontmatter::{build_frontmatter, parse_frontmatter};

use super::{
    ADAPTER_ID, SkillsError, agent_scope_str, agent_to_skill_scope, home_dir, list_skills,
    nonempty_attr,
};

pub async fn create_skill(
    project_path: &str,
    input: &CreateSkillInput,
) -> Result<Skill, SkillsError> {
    let base = match input.scope {
        AgentScope::Project => Path::new(project_path).join(".claude").join("skills"),
        AgentScope::Global => home_dir().join(".claude").join("skills"),
    };

    let skill_dir = base.join(&input.name);
    fs::create_dir_all(&skill_dir).await?;

    let content = build_frontmatter(
        &[
            ("name", &input.display_name),
            ("description", &input.description),
        ],
        &input.content,
    );
    let file_path = skill_dir.join("SKILL.md");
    super::write_definition(&file_path, content.as_bytes()).await?;

    let id = format!(
        "{ADAPTER_ID}:{}:{}",
        agent_scope_str(input.scope),
        input.name
    );
    Ok(Skill {
        id,
        adapter_id: ADAPTER_ID.to_string(),
        name: input.name.clone(),
        display_name: input.display_name.clone(),
        description: input.description.clone(),
        scope: agent_to_skill_scope(input.scope),
        plugin_name: None,
        file_path: file_path.to_string_lossy().into_owned(),
        content,
        invocation_name: Some(input.name.clone()),
        argument_hint: None,
    })
}

pub async fn update_skill(
    skill_id: &str,
    project_path: &str,
    content: &str,
) -> Result<Skill, SkillsError> {
    let skills = list_skills(project_path).await;
    let skill = skills
        .into_iter()
        .find(|s| s.id == skill_id)
        .ok_or_else(|| SkillsError::SkillNotFound(skill_id.to_string()))?;

    super::write_definition(Path::new(&skill.file_path), content.as_bytes()).await?;

    let attributes = parse_frontmatter(content).attributes;
    Ok(Skill {
        content: content.to_string(),
        display_name: nonempty_attr(&attributes, "name").unwrap_or_else(|| skill.name.clone()),
        description: attributes.get("description").cloned().unwrap_or_default(),
        argument_hint: super::argument_hint(&attributes),
        ..skill
    })
}

pub async fn delete_skill(skill_id: &str, project_path: &str) -> Result<(), SkillsError> {
    let skills = list_skills(project_path).await;
    let skill = skills
        .into_iter()
        .find(|s| s.id == skill_id)
        .ok_or_else(|| SkillsError::SkillNotFound(skill_id.to_string()))?;
    if skill.scope == SkillScope::Plugin {
        return Err(SkillsError::CannotDeletePluginSkills);
    }

    let path = owned_path(&skill, project_path).await?;
    let linked_or_file = match fs::symlink_metadata(&path).await {
        Ok(metadata) => !metadata.is_dir(),
        Err(error) => return ignore_missing(Err(error)),
    };
    ignore_missing(if linked_or_file {
        fs::remove_file(&path).await
    } else {
        fs::remove_dir_all(&path).await
    })
}

/// What deleting `skill` may remove: a command's own file, or the skill's entry under `skills`.
/// A skill's `file_path` has its links resolved, so it can point at a folder the skill only borrows.
async fn owned_path(skill: &Skill, project_path: &str) -> Result<PathBuf, SkillsError> {
    let root = match skill.scope {
        SkillScope::Project => fs::canonicalize(project_path).await?,
        _ => home_dir(),
    };
    let claude = root.join(".claude");
    let file = Path::new(&skill.file_path);
    let is_command = file
        .strip_prefix(claude.join("commands"))
        .is_ok_and(|command| command_name(command).is_some_and(|name| name == skill.name));
    Ok(if is_command {
        file.to_path_buf()
    } else {
        claude.join("skills").join(&skill.name)
    })
}

/// `team/review.md` as the scan names it: `team:review`.
fn command_name(command: &Path) -> Option<String> {
    let group = command.parent()?.to_str()?;
    Some(format!("{group}:{}", command.file_stem()?.to_str()?))
}

pub(super) fn ignore_missing(result: std::io::Result<()>) -> Result<(), SkillsError> {
    match result {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[tokio::test]
    async fn create_then_delete_skill_round_trips() {
        let tmp = tempdir().unwrap();
        let input = CreateSkillInput {
            name: "review".to_string(),
            display_name: "Review".to_string(),
            description: "Reviews code".to_string(),
            content: "# How to review".to_string(),
            scope: AgentScope::Project,
        };
        let skill = create_skill(tmp.path().to_str().unwrap(), &input)
            .await
            .unwrap();
        assert_eq!(skill.id, "claude:project:review");
        assert!(
            skill
                .content
                .starts_with("---\nname: Review\ndescription: Reviews code\n---")
        );

        delete_skill(&skill.id, tmp.path().to_str().unwrap())
            .await
            .unwrap();
        let skills = list_skills(tmp.path().to_str().unwrap()).await;
        assert!(!skills.iter().any(|s| s.id == "claude:project:review"));
    }

    #[tokio::test]
    async fn update_skill_not_found_errors() {
        let tmp = tempdir().unwrap();
        let err = update_skill("claude:project:ghost", tmp.path().to_str().unwrap(), "x")
            .await
            .unwrap_err();
        assert_eq!(err.to_string(), "Skill not found: claude:project:ghost");
    }
}

#[cfg(test)]
#[path = "crud_tests_delete.rs"]
mod delete_tests;
