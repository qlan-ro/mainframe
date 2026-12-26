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
