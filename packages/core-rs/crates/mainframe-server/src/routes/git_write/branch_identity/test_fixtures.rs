use super::AppCtx;

pub(super) fn git(repo: &std::path::Path, args: &[&str]) {
    let result = std::process::Command::new("git")
        .args(args)
        .current_dir(repo)
        .output()
        .unwrap();
    assert!(result.status.success(), "{result:?}");
}

pub(super) async fn register_project(ctx: &AppCtx, path: &std::path::Path) -> String {
    let path = path.to_str().unwrap().to_owned();
    ctx.core
        .db
        .call(move |db| db.projects.create(&path, None))
        .await
        .unwrap()
        .id
}
