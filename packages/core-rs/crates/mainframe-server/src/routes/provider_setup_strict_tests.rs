//! A strict worker takes a paired device's token on its own computer, where
//! more than one paired client can run.

use super::*;

async fn as_client(app: &App, device: &str, route: &str) -> (u16, Value) {
    let token = generate_token(AUTH, device, Some(0));
    let (status, body) = answer(app.client.request(route).bearer_auth(token)).await;
    (status.as_u16(), body)
}

#[tokio::test]
async fn a_sign_in_on_a_strict_worker_belongs_to_the_client_that_started_it() {
    let waits = Computer {
        sign_in: None,
        ..Computer::with_cli()
    };
    let mut app = App::with(waits, true).await;
    let devices = app.client.ctx.core.db.call(|db| {
        db.devices.add("desk", "Desk")?;
        db.devices.add("laptop", "Laptop")
    });
    devices.await.unwrap();
    let page = async |device| {
        let (_, mut body) = as_client(&app, device, LIST).await;
        body["data"][0]["run"]["signInUrl"].take()
    };

    for (starter, other) in [("desk", "laptop"), ("laptop", "desk")] {
        assert_eq!(as_client(&app, starter, SIGN_IN).await.0, 200);
        let shown = async || page(starter).await == PAGE;
        let (limit, pause) = (Duration::from_secs(10), Duration::from_millis(5));
        poll_until(limit, pause, shown).await.unwrap();

        assert_eq!(page(other).await, Value::Null, "{other} reads the page");
        let (status, refused) = as_client(&app, other, CANCEL).await;
        assert_eq!(status, 403, "{refused}");
        assert_eq!(page(starter).await, PAGE, "{other} ended the sign-in");

        assert_eq!(as_client(&app, starter, CANCEL).await.0, 200);
        let ended = async || {
            let (_, body) = as_client(&app, starter, LIST).await;
            body["data"][0]["run"]["state"] == "cancelled"
        };
        poll_until(limit, pause, ended).await.unwrap();
    }
    for run in app.until_ended().await {
        assert!(!run.to_string().contains("https://"), "{run}");
    }
}

/// Pairs the client that calls itself `client`, as the person with the owner's key does. Its device id and token.
async fn pair(app: &App, client: &str) -> (String, String) {
    use mainframe_runtime::auth::local_pairing::{LOCAL_PAIRING_HEADER, local_pairing_key};
    let code = app.client.request("POST /api/auth/pair");
    let code = answer(code.header(LOCAL_PAIRING_HEADER, local_pairing_key(AUTH).unwrap()));
    let confirm =
        json!({ "pairingCode": code.await.1["data"]["pairingCode"], "clientDeviceId": client });
    let paired = app.client.data("POST /api/auth/confirm", confirm).await;
    let text = |key: &str| paired[key].as_str().unwrap().to_owned();
    (text("deviceId"), text("token"))
}

async fn with_token(app: &App, token: &str, route: &str) -> (u16, Value) {
    let (status, body) = answer(app.client.request(route).bearer_auth(token)).await;
    (status.as_u16(), body)
}

#[tokio::test]
async fn a_sign_in_belongs_to_the_pairing_that_started_it_not_to_its_device_id() {
    let waits = Computer {
        sign_in: None,
        ..Computer::with_cli()
    };
    let app = App::with(waits, true).await;
    let client = "3f0c1f5e-6a51-4c39-9f0e-0d6f2a1b7c11";
    let (device, token) = pair(&app, client).await;
    assert_eq!(with_token(&app, &token, SIGN_IN).await.0, 200);
    let page = async |token: &str| {
        let mut list = with_token(&app, token, LIST).await.1;
        list["data"][0]["run"]["signInUrl"].take()
    };
    let shown = async || page(&token).await == PAGE;
    let (limit, pause) = (Duration::from_secs(10), Duration::from_millis(5));
    poll_until(limit, pause, shown).await.unwrap();

    let id = device.clone();
    let db = &app.client.ctx.core.db;
    let stored = db.call(move |db| db.devices.find_by_device_id(&id));
    let epoch = stored.await.unwrap().unwrap().auth_epoch;
    let renewed = generate_token(AUTH, &device, Some(epoch));
    assert_ne!(renewed, token);
    assert_eq!(page(&renewed).await, PAGE, "a new token, the same pairing");

    let (again, replacement) = pair(&app, client).await;
    assert_eq!(again, device, "the same client id is the same device");
    assert_eq!(page(&replacement).await, Value::Null);
    let (status, refused) = with_token(&app, &replacement, CANCEL).await;
    assert_eq!(status, 403, "{refused}");
    let list = with_token(&app, &replacement, LIST).await.1;
    assert_eq!(list["data"][0]["run"]["state"], "running");
}
