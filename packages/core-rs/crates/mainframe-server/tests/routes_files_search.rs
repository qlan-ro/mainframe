//! `GET /api/projects/{id}/search/files`.

use super::*;

#[tokio::test]
async fn search_files_returns_empty_array_for_empty_query() {
    let (server, id, _dir) = project_server().await;
    let (status, body) = get(&server, &format!("/api/projects/{id}/search/files?q=")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, json!({ "success": true, "data": [] }));
}

#[tokio::test]
async fn search_files_returns_matching_files_in_envelope() {
    let (server, id, _dir) = project_server().await;
    let (status, body) = get(&server, &format!("/api/projects/{id}/search/files?q=hello")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["success"], true);
    assert!(body["data"].is_array());
    let names: Vec<&str> = body["data"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["name"].as_str().unwrap())
        .collect();
    assert!(names.contains(&"hello.txt"));
}

#[tokio::test]
async fn search_files_keeps_to_a_folder_before_it_counts() {
    let (server, id, dir) = project_server().await;
    for folder in ["lib", "src/sub", "srcs"] {
        std::fs::create_dir_all(dir.path().join(folder)).unwrap();
    }
    let many = (0..210).map(|index| format!("lib/index{index}.ts"));
    for file in many.chain(["src/sub/index.ts", "srcs/index.ts"].map(String::from)) {
        std::fs::write(dir.path().join(file), "").unwrap();
    }

    let path = format!("/api/projects/{id}/search/files?q=index&limit=1&path=src");
    let (_, body) = get(&server, &path).await;
    assert_eq!(body["data"].as_array().unwrap().len(), 1, "{body}");
    assert_eq!(body["data"][0]["path"], "src/sub/index.ts");
}

#[tokio::test]
async fn search_files_prefers_names_before_matching_parent_paths() {
    let (server, id, dir) = project_server().await;
    std::fs::create_dir_all(dir.path().join(".agents/skills/azure-devops-cli")).unwrap();
    std::fs::write(
        dir.path().join(".agents/skills/azure-devops-cli/SKILL.md"),
        "skill",
    )
    .unwrap();
    std::fs::write(dir.path().join("azure-devops.md"), "agent").unwrap();

    let (status, body) = get(
        &server,
        &format!("/api/projects/{id}/search/files?q=azure-devops"),
    )
    .await;

    assert_eq!(status, StatusCode::OK);
    let paths: Vec<&str> = body["data"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| entry["path"].as_str().unwrap())
        .collect();
    assert_eq!(paths[0], "azure-devops.md");
    assert!(paths.contains(&".agents/skills/azure-devops-cli/SKILL.md"));
}

#[tokio::test]
async fn search_files_finds_pictures_and_pdfs_only_when_asked() {
    let (server, id, dir) = project_server().await;
    for name in ["cart-a.png", "cart-b.pdf", "cart-c.zip", "cart-z.ts"] {
        std::fs::write(dir.path().join(name), "").unwrap();
    }
    for (asked, found) in [
        ("", &["cart-z.ts"][..]),
        ("&viewable=true&limit=1", &["cart-z.ts"]),
        ("&viewable=true", &["cart-z.ts", "cart-a.png", "cart-b.pdf"]),
    ] {
        let path = format!("/api/projects/{id}/search/files?q=cart{asked}");
        let (_, body) = get(&server, &path).await;
        let hits = body["data"].as_array().unwrap();
        let mut names: Vec<_> = hits
            .iter()
            .map(|hit| hit["name"].as_str().unwrap())
            .collect();
        names[1..].sort_unstable();
        assert_eq!(names, found, "{asked}");
    }
}
