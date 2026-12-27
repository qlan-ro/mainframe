use mainframe_runtime::auth::generate_token;

use super::*;
use crate::routes::route_test_support::{
    RouteClient, answer as answer_of, create_chat, create_project, new_chat,
};

const ROUTE: &str = "GET /api/filesystem/recent-folders";
const AUTH: &str = "recent-folders-secret-at-least-32-chars";

fn used(path: &Path, day: u8) -> RecentFolder {
    RecentFolder {
        path: path.to_str().unwrap().to_owned(),
        last_used_at: format!("2026-01-{day:02}T00:00:00.000Z"),
    }
}

#[tokio::test]
async fn this_computer_and_its_paired_devices_see_the_folders_its_chats_ran_in() {
    let mut ctx = AppCtx::test_ctx();
    Arc::get_mut(&mut ctx).unwrap().core.auth_secret = Some(AUTH.into());
    let paired = ctx.core.db.call(|db| db.devices.add("laptop", "Laptop"));
    paired.await.unwrap();
    let client = RouteClient::start(ctx).await;
    let project = create_project(&client.ctx, "recent").await;
    let chat = create_chat(&client.ctx, new_chat(&project.id)).await;
    let gone = create_project(&client.ctx, "gone").await;
    create_chat(&client.ctx, new_chat(&gone.id)).await;
    std::fs::remove_dir_all(&gone.path).unwrap();

    let answer = client.data(ROUTE, "").await;
    let expected = json!([{ "path": project.path, "lastUsedAt": chat.updated_at }]);
    assert_eq!(answer["folders"], expected);

    let remote = || {
        client
            .request(ROUTE)
            .header("x-forwarded-for", "203.0.113.7")
    };
    let token = generate_token(AUTH, "laptop", Some(0));
    let (status, body) = answer_of(remote().bearer_auth(token)).await;
    assert_eq!(
        (status.as_u16(), &body["data"]["folders"]),
        (200, &expected)
    );
    let stranger = generate_token(AUTH, "stranger", Some(0));
    for request in [remote(), remote().bearer_auth(stranger)] {
        assert_eq!(answer_of(request).await.0.as_u16(), 401);
    }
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
