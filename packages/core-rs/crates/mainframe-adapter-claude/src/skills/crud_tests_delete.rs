use super::*;

#[tokio::test]
async fn delete_result_ignores_a_vanished_file_and_reports_other_errors() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("vanished.md");
    fs::write(&file, "draft").await.unwrap();
    fs::remove_file(&file).await.unwrap();
    assert!(ignore_missing(fs::remove_file(&file).await).is_ok());
    assert!(matches!(
        ignore_missing(fs::remove_file(dir.path()).await),
        Err(SkillsError::Io(_))
    ));
}

fn write(root: &Path, relative: &str) -> PathBuf {
    let path = root.join(relative);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, "# Body").unwrap();
    path
}

#[tokio::test]
async fn deleting_a_command_keeps_the_others_in_its_folder() {
    let project = tempfile::tempdir().unwrap();
    for (scope, root) in [
        ("project", project.path().to_owned()),
        ("global", home_dir()),
    ] {
        let review = write(&root, ".claude/commands/team/review.md");
        let deploy = write(&root, ".claude/commands/team/deploy.md");
        let id = format!("claude:{scope}:team:review");
        delete_skill(&id, project.path().to_str().unwrap())
            .await
            .unwrap();
        assert!(!review.exists(), "{scope}");
        assert!(deploy.exists(), "{scope}");
    }
}

#[tokio::test]
async fn deleting_a_skill_removes_its_whole_folder_and_no_other() {
    let project = tempfile::tempdir().unwrap();
    let skill = write(project.path(), ".claude/skills/review/SKILL.md");
    write(project.path(), ".claude/skills/review/scripts/run.sh");
    let other = write(project.path(), ".claude/skills/deploy/SKILL.md");
    delete_skill("claude:project:review", project.path().to_str().unwrap())
        .await
        .unwrap();
    assert!(!skill.parent().unwrap().exists());
    assert!(other.exists());
}

#[cfg(unix)]
#[tokio::test]
async fn deleting_a_linked_skill_or_command_removes_the_link_only() {
    use std::os::unix::fs::symlink;
    for (id, link, target) in [
        ("review", ".claude/skills/review", "shared/review"),
        (
            "review",
            ".claude/skills/review/SKILL.md",
            "shared/review/SKILL.md",
        ),
        (
            "review",
            ".claude/skills/review/SKILL.md",
            ".claude/commands/team/review.md",
        ),
        (
            "team:review",
            ".claude/commands/team/review.md",
            "shared/review/SKILL.md",
        ),
    ] {
        let project = tempfile::tempdir().unwrap();
        let root = project.path();
        let kept = [
            write(root, "shared/review/SKILL.md"),
            write(root, "shared/review/notes.md"),
            write(root, ".claude/commands/team/deploy.md"),
        ];
        let (link, target) = (root.join(link), root.join(target));
        if !target.exists() {
            std::fs::write(&target, "# Body").unwrap();
        }
        std::fs::create_dir_all(link.parent().unwrap()).unwrap();
        symlink(&target, &link).unwrap();

        delete_skill(&format!("claude:project:{id}"), root.to_str().unwrap())
            .await
            .unwrap();
        assert!(link.symlink_metadata().is_err(), "{link:?}");
        assert!(target.exists(), "{target:?}");
        assert!(kept.iter().all(|file| file.exists()), "{link:?}");
    }
}

#[cfg(unix)]
#[tokio::test]
async fn deleting_a_command_in_a_linked_folder_keeps_the_link_and_the_others() {
    let project = tempfile::tempdir().unwrap();
    let root = project.path();
    let review = write(root, "shared/team/review.md");
    let deploy = write(root, "shared/team/deploy.md");
    let commands = root.join(".claude/commands");
    std::fs::create_dir_all(&commands).unwrap();
    std::os::unix::fs::symlink(root.join("shared/team"), commands.join("team")).unwrap();

    delete_skill("claude:project:team:review", root.to_str().unwrap())
        .await
        .unwrap();
    assert!(!review.exists());
    assert!(deploy.exists());
    assert!(commands.join("team/deploy.md").exists());
}
