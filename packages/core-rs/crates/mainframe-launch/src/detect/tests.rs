use super::*;

fn write(root: &Path, file: &str, text: &str) {
    let path = root.join(file);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

/// Name, whether it is a start script, the command and the folder it runs in.
async fn detected(root: &Path) -> Vec<(String, bool, String, Option<String>)> {
    let launches = detect_launches(root).await.into_iter();
    let row = |launch: LaunchConfiguration| {
        let source = launch.source.unwrap();
        let command = format!(
            "{} {}",
            launch.runtime_executable,
            launch.runtime_args.join(" ")
        );
        (launch.name, source.start, command, source.folder)
    };
    launches.map(row).collect()
}

#[tokio::test]
async fn lists_the_start_scripts_of_every_package_first_then_the_rest_and_the_services() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let scripts = |scripts: &str| format!("{{\"scripts\":{{{scripts}}}}}");
    write(root, "pnpm-lock.yaml", "");
    write(root, "package.json", &scripts(r#""build":"x""#));
    write(
        root,
        "apps/web/package.json",
        &scripts(r#""start":"x","dev":"x""#),
    );
    write(
        root,
        "packages/ui/package.json",
        &scripts(r#""storybook":"x""#),
    );
    write(
        root,
        "apps/web/node_modules/a/package.json",
        &scripts(r#""dev":"x""#),
    );
    write(root, ".worktrees/b/package.json", &scripts(r#""dev":"x""#));
    write(root, "docs/package.json", "not json");
    let compose = "# data\nname: shop\nservices:\n  postgres:\n    image: postgres:17\n    ports:\n      - 5432:5432\n\n  \"mail\": # local\n    image: mail\nvolumes:\n  data:\n";
    write(root, "compose.yaml", compose);

    let row = |name: &str, start, command: &str, folder: Option<&str>| {
        (
            name.to_owned(),
            start,
            command.to_owned(),
            folder.map(str::to_owned),
        )
    };
    let expected = vec![
        row("dev apps/web", true, "pnpm run dev", Some("apps/web")),
        row(
            "storybook packages/ui",
            true,
            "pnpm run storybook",
            Some("packages/ui"),
        ),
        row("build", false, "pnpm run build", None),
        row("start apps/web", false, "pnpm run start", Some("apps/web")),
        row(
            "postgres compose.yaml",
            true,
            "docker compose -f compose.yaml up postgres",
            None,
        ),
        row(
            "mail compose.yaml",
            true,
            "docker compose -f compose.yaml up mail",
            None,
        ),
    ];
    assert_eq!(detected(root).await, expected);
}

#[tokio::test]
async fn the_command_uses_the_package_manager_of_the_project() {
    for (lock, manifest, manager) in [
        ("yarn.lock", "", "yarn"),
        ("bun.lock", "", "bun"),
        ("package-lock.json", "", "npm"),
        ("yarn.lock", r#""packageManager":"pnpm@11.1.0","#, "pnpm"),
    ] {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), lock, "");
        let manifest = format!("{{{manifest}\"scripts\":{{\"dev\":\"x\"}}}}");
        write(dir.path(), "package.json", &manifest);
        let command = detected(dir.path()).await.remove(0).2;
        assert_eq!(command, format!("{manager} run dev"), "{lock} {manifest}");
    }
}
