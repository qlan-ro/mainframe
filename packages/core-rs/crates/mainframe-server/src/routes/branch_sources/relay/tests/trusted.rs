use super::*;

const PAIRED: Call<'static> = Call {
    from: [192, 0, 2, 7],
    paired: true,
    origin: Some(APP),
    kind: Some("application/json"),
};

#[tokio::test]
async fn a_paired_device_reads_the_list_and_only_this_computer_removes() {
    let daemon = Daemon::new(true).await;
    let viewer = json!(daemon.announce("viewer", "branch_a").await);
    daemon.send(LOCAL, "trust", Some(viewer.clone())).await;
    let stranger = Call {
        paired: false,
        ..PAIRED
    };
    let (status, _) = daemon.send(stranger, "trusted", None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    for call in [LOCAL, PAIRED] {
        let (status, listed) = daemon.send(call, "trusted", None).await;
        assert_eq!(status, StatusCode::OK);
        for field in ["userId", "membershipId", "publicKey"] {
            assert_eq!(listed[0][field], viewer[field]);
        }
        assert!(listed[0]["trustedAt"].is_string());
    }
    let evil = Call {
        origin: Some("https://evil.example"),
        ..LOCAL
    };
    for call in [PAIRED, evil] {
        let (status, _) = daemon.send(call, "distrust", Some(viewer.clone())).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
    }
    for removed in [true, false] {
        let (status, data) = daemon.send(LOCAL, "distrust", Some(viewer.clone())).await;
        assert_eq!((status, data), (StatusCode::OK, json!({"removed":removed})));
    }
    assert_eq!(daemon.send(LOCAL, "trusted", None).await.1, json!([]));
    daemon.announce("viewer", "branch_a").await;
}

#[tokio::test]
async fn a_project_worker_lists_its_devices_only_to_itself() {
    let daemon = Daemon::new(false).await;
    let (status, _) = daemon.send(PAIRED, "trusted", None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, listed) = daemon.send(LOCAL, "trusted", None).await;
    assert_eq!((status, listed), (StatusCode::OK, json!([])));
}
