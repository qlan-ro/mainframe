use reqwest::StatusCode;

use super::*;
use crate::routes::route_test_support::{RouteClient, create_chat, create_project, new_chat};

const ROUTE: &str = "GET /api/filesystem/recent-folders";

fn used(path: &Path, day: u8) -> RecentFolder {
    RecentFolder {
        path: path.to_str().unwrap().to_owned(),
        last_used_at: format!("2026-01-{day:02}T00:00:00.000Z"),
    }
}

#[tokio::test]
async fn only_the_same_computer_sees_the_folders_its_chats_ran_in() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let project = create_project(&client.ctx, "recent").await;
    let chat = create_chat(&client.ctx, new_chat(&project.id)).await;
    let gone = create_project(&client.ctx, "gone").await;
    create_chat(&client.ctx, new_chat(&gone.id)).await;
    std::fs::remove_dir_all(&gone.path).unwrap();

    let answer = client.data(ROUTE, "").await;
    let expected = json!([{ "path": project.path, "lastUsedAt": chat.updated_at }]);
    assert_eq!(answer["folders"], expected);

    let remote = client
        .request(ROUTE)
        .header("x-forwarded-for", "203.0.113.7");
    let status = remote.send().await.unwrap().status();
    assert!(
        matches!(status, StatusCode::FORBIDDEN | StatusCode::UNAUTHORIZED),
        "{status}"
    );
}

#[test]
fn folders_come_newest_first_once_each_and_a_worktree_as_its_repository() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let folder = |name: &str| {
        let path = root.join(name);
        std::fs::create_dir_all(&path).unwrap();
        path
    };
    let [shop, tree, own, docs] = ["shop", "trees/fix", "app-data/scratch", "docs"].map(folder);
    let [cart, near] = ["cart", "cart-trees/tax"].map(folder);
    folder("cart/.git/worktrees/tax");
    let link = "gitdir: ../../cart/.git/worktrees/tax\n";
    std::fs::write(near.join(".git"), link).unwrap();
    let link = format!("gitdir: {}/.git/worktrees/fix\n", shop.display());
    std::fs::write(tree.join(".git"), link).unwrap();
    std::fs::write(root.join("file"), "").unwrap();
    let found = vec![
        used(&docs, 2),
        used(&shop, 1),
        used(&tree, 4),
        used(&own, 5),
        used(&root.join("file"), 6),
        used(&root.join("gone"), 7),
        used(Path::new("."), 8),
        used(&docs, 3),
        used(&near, 9),
    ];

    let offered = existing(found, &root.join("app-data"));

    assert_eq!(offered, [used(&cart, 9), used(&shop, 4), used(&docs, 3)]);
}
