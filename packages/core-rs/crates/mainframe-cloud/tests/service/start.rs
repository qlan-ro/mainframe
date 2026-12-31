use super::Service;
use serde_json::json;

#[test]
fn a_bad_configuration_stops_the_start_and_names_the_variable() {
    let service = Service::new();
    for (variable, value) in [
        ("MAINFRAME_CLOUD_PUBLIC_URL", "http://cloud.example.com"),
        ("MAINFRAME_CLOUD_BIND", "0.0.0.0"),
        ("MAINFRAME_CLOUD_LOG_LEVEL", "debug"),
    ] {
        let output = service.command(&[]).env(variable, value).output().unwrap();
        let (success, log) = super::read(output);
        assert!(!success);
        assert!(log.contains(variable), "{log}");
        assert!(!log.contains("cloud.example.com"), "{log}");
        assert!(!service.database().exists());
    }
    let missing = service.command(&[]).env_clear().output().unwrap();
    let (success, log) = super::read(missing);
    assert!(!success);
    assert!(log.contains("MAINFRAME_CLOUD_DATABASE is not set"), "{log}");
}

#[tokio::test]
async fn one_instance_owns_the_database_and_health_follows_it() {
    let mut service = Service::new();
    assert!(!service.output(&["health"]).0);
    let running = service.start().await;
    assert!(service.output(&["health"]).0);
    let mut second = service.command(&[]);
    second.env("MAINFRAME_CLOUD_PORT", "1");
    let (success, log) = super::read(second.output().unwrap());
    assert!(!success && log.contains("another mainframe-cloud"), "{log}");

    let (success, log) = service.output(&["backup", "--keep", "1"]);
    assert!(success, "{log}");
    let backups = service.dir.path().join("backups");
    let copy = std::fs::read_dir(&backups)
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let copy = copy.to_str().unwrap();
    assert!(service.output(&["check", copy]).0);
    assert!(
        !service.output(&["restore", copy]).0,
        "restored under a running service"
    );
    running.terminate();
    assert!(running.finish().await.0);
    let (success, log) = service.output(&["restore", copy]);
    assert!(success, "{log}");
}

#[tokio::test]
async fn request_logs_hold_only_the_route() {
    let mut service = Service::new();
    let token = service.session("James").await;
    let running = service.start().await;
    let project = json!({"id":"secret-id","name":"secret-name"});
    running.post(Some(&token), "/v1/projects", project).await;
    running
        .get("/v1/projects/secret-id?ticket=secret-query")
        .bearer_auth(&token)
        .send()
        .await
        .unwrap();
    let link = json!({"link":"secret-link"});
    for path in [
        "/v1/invitations/preview",
        "/secret-path/mainframe:secret-link",
    ] {
        let request = running.http.post(format!("{}{path}", running.base));
        request
            .bearer_auth(&token)
            .json(&link)
            .send()
            .await
            .unwrap();
    }
    running.terminate();
    let (success, log) = running.finish().await;
    assert!(success);
    assert!(
        log.contains(r#"route="/v1/projects/{id}" status=200"#),
        "{log}"
    );
    assert!(log.contains(r#"route="unmatched" status=404"#), "{log}");
    assert!(!log.contains("secret") && !log.contains(&token), "{log}");
}
