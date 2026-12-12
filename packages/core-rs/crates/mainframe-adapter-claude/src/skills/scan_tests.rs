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
    for folder in ["linked", ".claude/plugins/cache/market/tools/1.0.0"] {
        check_project_installation(folder).await;
    }
}

async fn check_project_installation(folder: &str) {
    let home = tempdir().unwrap();
    let plugin = home.path().join(folder);
    let project = home.path().join("project");
    let registry = home.path().join(".claude/plugins");
    let file = plugin.join("skills/local/SKILL.md");
    fs::create_dir_all(&registry).await.unwrap();
    fs::create_dir_all(file.parent().unwrap()).await.unwrap();
    fs::write(&file, "---\nname: tools:convert\n---\nConvert")
        .await
        .unwrap();
    let installs = serde_json::json!({"version":2, "plugins":{"tools@market":[{
        "scope":"project","installPath":plugin,"projectPath":project
    }]}});
    fs::write(
        registry.join("installed_plugins.json"),
        installs.to_string(),
    )
    .await
    .unwrap();
    let other = home.path().join("other");
    for name in ["tools:local", "tools:convert", "local"] {
        assert_eq!(
            crate::skill_path::resolve_in(home.path(), Some(&project), name).as_ref(),
            Some(&file)
        );
        for outside in [None, Some(other.as_path())] {
            assert_eq!(
                crate::skill_path::resolve_in(home.path(), outside, name),
                None,
                "{name}"
            );
        }
    }
}

#[tokio::test]
async fn project_installation_wins_in_both_registry_orders() {
    let home = tempdir().unwrap();
    let registry = home.path().join(".claude/plugins");
    let project = home.path().join("project");
    let global = registry.join("cache/market/tools/1.0.0");
    let local = registry.join("cache/market/tools/2.0.0");
    for dir in [&local, &global] {
        let path = dir.join("skills/pdf");
        fs::create_dir_all(&path).await.unwrap();
        fs::write(path.join("SKILL.md"), "Read PDFs").await.unwrap();
    }
    let mut installs = [
        serde_json::json!({"scope":"user","installPath":global}),
        serde_json::json!({"scope":"project","installPath":local,"projectPath":project}),
    ];
    for _ in 0..2 {
        let data = serde_json::json!({"version":2, "plugins":{"tools@market":installs}});
        fs::write(registry.join("installed_plugins.json"), data.to_string())
            .await
            .unwrap();
        for (cwd, root) in [(Some(project.as_path()), &local), (None, &global)] {
            let mut skills = SkillMap::new();
            scan_installed_plugins(home.path(), cwd, &mut skills).await;
            let found = skills.into_values();
            let expected = root.join("skills/pdf/SKILL.md");
            assert_eq!(found.len(), 1);
            assert_eq!(
                Path::new(&found[0].file_path),
                expected.canonicalize().unwrap()
            );
            assert_eq!(
                crate::skill_path::resolve_in(home.path(), cwd, "tools:pdf"),
                Some(expected)
            );
        }
        installs.reverse();
    }
}

#[test]
fn legacy_cache_remains_available_for_unregistered_plugins() {
    let home = tempdir().unwrap();
    let registry = home.path().join(".claude/plugins");
    let file = registry.join("cache/market/legacy/1.0.0/skills/pdf/SKILL.md");
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(&file, "Read PDFs").unwrap();
    std::fs::write(
        registry.join("installed_plugins.json"),
        r#"{"version":2,"plugins":{"tools@market":[]}}"#,
    )
    .unwrap();
    assert_eq!(
        crate::skill_path::resolve_in(home.path(), None, "legacy:pdf"),
        Some(file)
    );
}

#[cfg(unix)]
#[test]
fn scoped_skill_skips_outside_links_before_matching_aliases() {
    let home = tempdir().unwrap();
    let project = home.path().join("project");
    let dir = project.join("apps/web/.claude/skills");
    std::fs::create_dir_all(dir.join("deploy")).unwrap();
    let outside = home.path().join("external.md");
    std::fs::write(&outside, "---\nname: external\n---\n").unwrap();
    std::os::unix::fs::symlink(outside, dir.join("deploy/SKILL.md")).unwrap();
    let lookup = |name| crate::skill_path::resolve_in(home.path(), Some(&project), name);
    assert_eq!(lookup("apps/web:external"), None);
    assert_eq!(lookup("apps/web:deploy"), None);
    let inside = dir.join("publish/SKILL.md");
    std::fs::create_dir_all(inside.parent().unwrap()).unwrap();
    std::fs::write(&inside, "---\nname: deploy\n---\n").unwrap();
    assert_eq!(lookup("apps/web:deploy"), Some(inside));
}
