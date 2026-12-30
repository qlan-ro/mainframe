use super::*;
use mainframe_types::launch::LaunchSource;

#[tokio::test]
async fn a_detected_script_runs_in_its_package_and_reports_the_page_until_it_stops() {
    let project = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(project.path().join("apps/web")).unwrap();
    let (on_event, events) = recorder();
    let root = project.path().to_str().unwrap();
    let manager = LaunchManager::new("proj-1", root, on_event, None, None, None);
    let mut config = cfg(
        "dev apps/web",
        "pwd; echo 'Local: http://localhost:5173/'; exec sleep 30",
        None,
    );
    config.source = Some(LaunchSource {
        file: "package.json".to_owned(),
        title: "dev".to_owned(),
        folder: Some("apps/web".to_owned()),
        start: true,
    });
    manager.start(&config).await.unwrap();
    wait_until(|| !manager.pages().is_empty()).await;
    assert_eq!(
        manager.pages(),
        HashMap::from([(config.name.clone(), 5173)])
    );
    let output: String = output_events(&events)
        .into_iter()
        .map(|(_, data)| data)
        .collect();
    assert!(output.contains("/apps/web"), "{output}");

    manager.stop(&config.name).await;
    assert_eq!(manager.pages(), HashMap::new());
    let pages = events.lock().unwrap();
    let pages = pages
        .iter()
        .filter(|e| matches!(e, DaemonEvent::LaunchPage(page) if page.port == 5173));
    assert_eq!(pages.count(), 1);
}
