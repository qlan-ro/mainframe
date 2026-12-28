use super::*;

#[tokio::test]
async fn a_launch_of_an_unsent_session_runs_in_the_picked_folder_only() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_launch_of_an_unsent_session_runs_in_the_picked_folder_only",
    ) {
        return;
    }
    let shop = Shop::open().await;
    for (folder, name) in [(&shop.print, "print"), (&shop.worktree, "tree")] {
        let picked = [("folder", folder.as_str())];
        let (_, configs) = shop.get("launch/configs", &picked).await;
        assert_eq!(configs["data"][0]["name"], name);

        let start = format!("launch/{name}/start");
        let unsent = [picked[0], ("unsentSession", "true")];
        let (status, body) = shop.call(Method::POST, &start, &unsent).await;
        assert_eq!(status, 200, "{body}");
        assert_eq!(shop.left("started").await, [folder]);
        std::fs::remove_file(Path::new(folder).join("started")).unwrap();

        let route = format!("launch/{name}/terminal");
        assert_eq!(shop.get(&route, &[("folder", &shop.site)]).await.0, 409);
        let (attached, terminal) = shop.get(&route, &picked).await;
        assert_eq!(attached, 200);
        let url = format!("/api/projects/{}/{route}", shop.id);
        let input = json!({ "run": terminal["data"], "data": "hello", "size": [80, 24] });
        assert_eq!(
            shop.send(Method::POST, &url, &picked, input.clone())
                .await
                .0,
            200
        );

        // A server outlives its worktree, and can still be seen and stopped.
        if folder == &shop.worktree {
            let remove = ["worktree", "remove", "--force", folder];
            run_git(Path::new(&shop.print), &remove);
            assert_eq!(shop.get("launch/configs", &picked).await.0, 400);
            assert_eq!(shop.call(Method::POST, &start, &unsent).await.0, 400);
        }
        let (_, status) = shop.get("launch/status", &picked).await;
        assert_eq!(status["data"]["statuses"][name], "running");
        // The client compares this path with its own as text.
        assert_eq!(status["data"]["effectivePath"], json!(folder));

        let stop = format!("launch/{name}/stop");
        assert_eq!(shop.call(Method::POST, &stop, &picked).await.0, 200);
        assert_eq!(shop.send(Method::POST, &url, &picked, input).await.0, 409);
        let stopped = Some(LaunchProcessStatus::Stopped);
        assert_eq!(shop.launch_status(folder, name), stopped);
    }
}
