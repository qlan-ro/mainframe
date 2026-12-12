use super::*;
use tempfile::tempdir;

#[tokio::test]
async fn lists_project_skills_with_frontmatter() {
    let tmp = tempdir().unwrap();
    let skill_dir = tmp.path().join(".claude").join("skills").join("pdf");
    fs::create_dir_all(&skill_dir).await.unwrap();
    fs::write(
        skill_dir.join("SKILL.md"),
        "\u{feff}---\nname: PDF Tools\ndescription: Work with PDFs\n---\n\n# Body",
    )
    .await
    .unwrap();

    let skills = list_skills(tmp.path().to_str().unwrap()).await;
    let pdf = skills.iter().find(|s| s.name == "pdf").expect("pdf skill");
    assert_eq!(pdf.display_name, "PDF Tools");
    assert_eq!(pdf.description, "Work with PDFs");
    assert_eq!(pdf.scope, SkillScope::Project);
    assert_eq!(pdf.invocation_name.as_deref(), Some("pdf"));
    assert_eq!(pdf.id, "claude:project:pdf");
}

#[tokio::test]
async fn lists_root_skill_of_a_linked_plugin_by_its_qualified_name() {
    let home = tempdir().unwrap();
    let plugin = home.path().join("checkout");
    let registry = home.path().join(".claude/plugins");
    fs::create_dir_all(&registry).await.unwrap();
    fs::create_dir_all(plugin.join(".claude-plugin"))
        .await
        .unwrap();
    fs::write(
        plugin.join(".claude-plugin/plugin.json"),
        r#"{"name":"tools","skills":"."}"#,
    )
    .await
    .unwrap();
    fs::write(
        plugin.join("SKILL.md"),
        "---\nname: tools:pdf\n---\nRead PDFs",
    )
    .await
    .unwrap();
    let installs = serde_json::json!({"version":2, "plugins":{"tools@test":[{"scope":"user","installPath":plugin}]}});
    fs::write(
        registry.join("installed_plugins.json"),
        installs.to_string(),
    )
    .await
    .unwrap();

    let mut skills = SkillMap::new();
    scan_installed_plugins(home.path(), None, &mut skills).await;
    let found = skills.into_values();
    assert_eq!(found.len(), 1);
    assert_eq!(
        crate::skill_path::resolve_in(home.path(), None, "tools:pdf"),
        Some(plugin.join("SKILL.md"))
    );
    assert_eq!(found[0].invocation_name.as_deref(), Some("tools:pdf"));
    assert_eq!(
        Path::new(&found[0].file_path),
        plugin.canonicalize().unwrap().join("SKILL.md")
    );
}

#[tokio::test]
async fn registered_skill_resolves_by_folder_and_plugin_alias_only_in_its_project() {
    let home = tempdir().unwrap();
    let plugin = home.path().join("linked");
    let project = home.path().join("project");
    let registry = home.path().join(".claude/plugins");
    let file = plugin.join("skills/local/SKILL.md");
    fs::create_dir_all(&registry).await.unwrap();
    fs::create_dir_all(file.parent().unwrap()).await.unwrap();
    fs::write(&file, "---\nname: tools:convert\n---\nConvert")
        .await
        .unwrap();
    let installs = serde_json::json!({"version":2, "plugins":{"tools@test":[{
        "scope":"project","installPath":plugin,"projectPath":project
    }]}});
    fs::write(
        registry.join("installed_plugins.json"),
        installs.to_string(),
    )
    .await
    .unwrap();
    for name in ["tools:local", "tools:convert"] {
        assert_eq!(
            crate::skill_path::resolve_in(home.path(), Some(&project), name).as_ref(),
            Some(&file)
        );
        assert_eq!(crate::skill_path::resolve_in(home.path(), None, name), None);
    }
}
