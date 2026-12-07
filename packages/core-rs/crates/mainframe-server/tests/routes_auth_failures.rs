use super::*;

#[tokio::test]
async fn confirm_can_retry_after_its_device_transaction_fails() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    server
        .ctx
        .core
        .db
        .call(|db| {
            db.connection().execute_batch(
                "CREATE TRIGGER reject_epoch BEFORE UPDATE OF auth_epoch ON devices
             BEGIN SELECT RAISE(ABORT, 'test rejection'); END;",
            )?;
            Ok(())
        })
        .await
        .unwrap();
    let code = pair(&server).await;
    let confirm = || {
        client()
            .post(server.http_url("/api/auth/confirm"))
            .json(&json!({ "pairingCode": code, "clientDeviceId": UUID }))
            .send()
    };
    assert_eq!(
        confirm().await.unwrap().status(),
        StatusCode::INTERNAL_SERVER_ERROR
    );
    server
        .ctx
        .core
        .db
        .call(|db| {
            assert!(db.devices.get_all()?.is_empty());
            db.connection().execute_batch("DROP TRIGGER reject_epoch")?;
            Ok(())
        })
        .await
        .unwrap();
    assert_eq!(confirm().await.unwrap().status(), StatusCode::OK);
}

#[tokio::test]
async fn device_lookup_failure_returns_service_unavailable() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let token = server
        .register_device_token(SECRET, "mobile-unavailable")
        .await;
    server
        .ctx
        .core
        .db
        .call(|db| {
            db.connection().execute_batch("DROP TABLE devices")?;
            Ok(())
        })
        .await
        .unwrap();
    let url = server.http_url("/api/auth/devices");
    let response = client()
        .get(&url)
        .bearer_auth(token)
        .header("X-Forwarded-For", "203.0.113.70")
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    let response = client()
        .get(url)
        .bearer_auth("invalid")
        .header("X-Forwarded-For", "203.0.113.70")
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn valid_device_tokens_update_last_seen_once_per_minute() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let id = "mobile-active";
    let token = server.register_device_token(SECRET, id).await;
    let request = || {
        client()
            .get(server.http_url("/api/auth/devices"))
            .bearer_auth(&token)
            .send()
    };
    assert_eq!(request().await.unwrap().status(), StatusCode::OK);
    let read = || {
        server
            .ctx
            .core
            .db
            .call(move |db| Ok(db.devices.find_by_device_id(id)?.unwrap().device.last_seen))
    };
    assert!(read().await.unwrap().is_some());
    let saved =
        mainframe_types::time::to_iso8601(chrono::Utc::now() - chrono::TimeDelta::seconds(30));
    let timestamp = saved.clone();
    server
        .ctx
        .core
        .db
        .call(move |db| {
            db.connection().execute(
                "UPDATE devices SET last_seen = ? WHERE device_id = ?",
                [&timestamp, id],
            )?;
            Ok(())
        })
        .await
        .unwrap();
    assert_eq!(request().await.unwrap().status(), StatusCode::OK);
    assert_eq!(read().await.unwrap().as_deref(), Some(saved.as_str()));
}
