//! Who may register a signing key, approve, and send a value.

use std::sync::Arc;

use mainframe_automations::credentials::KeychainState;
use mainframe_runtime::auth::generate_token;
use mainframe_runtime::auth::local_credentials::local_credential_token;
use mainframe_runtime::auth::local_voice::local_voice_token;
use reqwest::RequestBuilder;
use serde_json::{Value, json};

use crate::credentials::test_support::{HOST, SECRET, Signer, World};
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, answer};

const AUTH: &str = "credentials-test-secret-at-least-32-chars";
const KEY: &str = "POST /api/credentials/key";
const ASK: &str = "POST /api/credentials/requests";
const PHONE: (&str, &str) = ("x-forwarded-for", "203.0.113.7");
const HTTPS: (&str, &str) = ("x-forwarded-proto", "https");

struct Daemon {
    client: RouteClient,
    /// The token of a paired device named "Phone".
    phone: String,
    app: String,
}

impl Daemon {
    async fn over(world: &World) -> Self {
        Self::with(world, false).await
    }

    async fn with(world: &World, strict: bool) -> Self {
        let mut ctx = AppCtx::test_ctx();
        let ctx_mut = Arc::get_mut(&mut ctx).unwrap();
        ctx_mut.services.credentials = Some(world.service.clone());
        ctx_mut.core.auth_secret = Some(AUTH.into());
        ctx_mut.core.strict_auth = strict;
        ctx_mut.core.db = world.db.clone();
        let paired = world.db.call(|db| db.devices.add("phone", "Phone"));
        paired.await.unwrap();
        Self {
            client: RouteClient::start(ctx).await,
            phone: generate_token(AUTH, "phone", Some(0)),
            app: local_credential_token(AUTH).unwrap(),
        }
    }

    fn request(
        &self,
        route: &str,
        token: Option<&str>,
        headers: &[(&str, &str)],
        body: &Value,
    ) -> RequestBuilder {
        let mut request = self.client.request(route).json(body);
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        match token {
            Some(token) => request.bearer_auth(token),
            None => request,
        }
    }

    /// The code of the refusal, or "ok".
    async fn code(
        &self,
        route: &str,
        token: Option<&str>,
        headers: &[(&str, &str)],
        body: &Value,
    ) -> String {
        let (_, reply) = answer(self.request(route, token, headers, body)).await;
        assert!(!reply.to_string().contains(SECRET), "{reply}");
        match reply["success"].as_bool() {
            Some(true) => "ok".into(),
            _ => reply["code"].as_str().unwrap_or("no code").into(),
        }
    }
}

fn public_key(signer: &Signer) -> Value {
    json!({ "publicKey": signer.public_key() })
}

fn new_key() -> Value {
    json!({ "action": "create", "name": "Example", "purpose": "agent", "hosts": [HOST],
            "access": "read" })
}

#[tokio::test]
async fn only_the_app_registers_the_first_key_from_this_computer() {
    let world = World::unregistered(KeychainState::Available).await;
    let daemon = Daemon::over(&world).await;
    let key = public_key(&world.app);
    let voice = local_voice_token(AUTH).unwrap();
    for token in [None, Some("made-up"), Some(&*voice), Some(&*daemon.phone)] {
        let refused = daemon.code(KEY, token, &[], &key).await;
        assert_eq!(refused, "app_token_required", "{token:?}");
    }
    assert_eq!(world.service.status().await.unwrap().signing_key, None);
    assert_eq!(daemon.code(KEY, Some(&daemon.app), &[], &key).await, "ok");
}

#[tokio::test]
async fn another_process_racing_the_app_never_registers_its_key() {
    for _ in 0..10 {
        let world = World::unregistered(KeychainState::Available).await;
        let daemon = Daemon::over(&world).await;
        let (other, app) = (public_key(&Signer::new([9; 32])), public_key(&world.app));
        let (first, second, own) = tokio::join!(
            daemon.code(KEY, None, &[], &other),
            daemon.code(KEY, None, &[], &other),
            daemon.code(KEY, Some(&daemon.app), &[], &app),
        );
        assert_eq!([&*first, &*second], ["app_token_required"; 2]);
        assert_eq!(own, "ok");
    }
}

#[tokio::test]
async fn two_racing_registrations_by_the_app_leave_one_key() {
    let world = World::unregistered(KeychainState::Available).await;
    let daemon = Daemon::over(&world).await;
    let (one, two) = (Signer::new([1; 32]), Signer::new([2; 32]));
    let (key_one, key_two) = (public_key(&one), public_key(&two));
    let token = Some(&*daemon.app);
    let (first, second) = tokio::join!(
        daemon.code(KEY, token, &[], &key_one),
        daemon.code(KEY, token, &[], &key_two),
    );
    let mut both = [&*first, &*second];
    both.sort_unstable();
    assert_eq!(both, ["ok", "signing_key_registered"]);
    let winner = if first == "ok" { key_one } else { key_two };
    assert_eq!(daemon.code(KEY, token, &[], &winner).await, "ok");
}

#[tokio::test]
async fn no_page_registers_a_key_or_approves_not_even_the_apps_own() {
    let world = World::unregistered(KeychainState::Available).await;
    let daemon = Daemon::over(&world).await;
    let (key, app) = (public_key(&world.app), Some(&*daemon.app));
    // `middleware/source.rs` turns the other pages away before the route can name a code.
    let pages = [
        ("http://localhost:5173", "no code"),
        ("http://127.0.0.1", "no code"),
        ("tauri://localhost", "origin_not_allowed"),
    ];
    for (page, code) in pages {
        let refused = daemon.code(KEY, app, &[("origin", page)], &key).await;
        assert_eq!(refused, code, "{page}");
    }
    assert_eq!(world.service.status().await.unwrap().signing_key, None);
    assert_eq!(daemon.code(KEY, app, &[], &key).await, "ok");

    let asked = daemon.client.data(ASK, json!({ "change": new_key() }));
    let id = asked.await["id"].as_str().unwrap().to_string();
    let request = world.service.request(&id).unwrap();
    let signed = world.app.sign(&request, Some(SECRET));
    let body = json!({ "keyId": signed.key_id, "signature": signed.signature, "value": SECRET });
    let approve = format!("POST /api/credentials/requests/{id}/approve");
    for (page, code) in pages {
        let refused = daemon.code(&approve, app, &[("origin", page)], &body).await;
        assert_eq!(refused, code, "{page}");
    }
    assert_eq!(daemon.code(&approve, None, &[], &body).await, "ok");
}

#[tokio::test]
async fn a_device_registers_no_key_however_remote_it_claims_to_be() {
    let world = World::unregistered(KeychainState::Available).await;
    let daemon = Daemon::over(&world).await;
    let (key, phone) = (public_key(&world.app), Some(&*daemon.phone));
    for headers in [&[][..], &[HTTPS], &[PHONE, HTTPS]] {
        let refused = daemon.code(KEY, phone, headers, &key).await;
        assert_eq!(refused, "app_token_required", "{headers:?}");
    }
    assert_eq!(world.service.status().await.unwrap().signing_key, None);
}

#[tokio::test]
async fn a_strict_daemon_takes_a_paired_devices_key_over_https() {
    let world = World::unregistered(KeychainState::Available).await;
    let daemon = Daemon::with(&world, true).await;
    let (key, phone) = (public_key(&world.app), Some(&*daemon.phone));
    let http = [PHONE, ("x-forwarded-proto", "http")];
    for (token, headers, expected) in [
        (None, &[PHONE, HTTPS][..], "no code"),
        (Some(&*daemon.app), &[PHONE, HTTPS], "no code"),
        (Some(&*daemon.app), &[], "no code"),
        (phone, &[PHONE], "insecure_transport"),
        (phone, &http, "insecure_transport"),
        (phone, &[PHONE, HTTPS], "ok"),
    ] {
        let got = daemon.code(KEY, token, headers, &key).await;
        assert_eq!(got, expected, "{headers:?}");
    }
}

#[tokio::test]
async fn a_daemon_without_a_secret_registers_no_key() {
    let world = World::unregistered(KeychainState::Available).await;
    let mut ctx = AppCtx::test_ctx();
    Arc::get_mut(&mut ctx).unwrap().services.credentials = Some(world.service.clone());
    let client = RouteClient::start(ctx).await;
    for (headers, status) in [(&[][..], 403), (&[PHONE, HTTPS], 401)] {
        let mut request = client.request(KEY).json(&public_key(&world.app));
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        assert_eq!(answer(request).await.0, status, "{headers:?}");
    }
}

#[tokio::test]
async fn a_value_comes_from_a_paired_device_whose_name_is_signed() {
    let world = World::new().await;
    let daemon = Daemon::over(&world).await;
    let body = json!({ "change": new_key(), "value": SECRET });
    for token in [None, Some(&*daemon.app)] {
        let refused = daemon.code(ASK, token, &[], &body).await;
        assert_eq!(refused, "device_token_required");
    }
    assert!(world.service.requests().is_empty());

    let sent = daemon.request(ASK, Some(&daemon.phone), &[PHONE, HTTPS], &body);
    let (_, reply) = answer(sent).await;
    let device = json!({ "deviceId": "phone", "deviceName": "Phone" });
    assert_eq!(reply["data"]["value"], "held", "{reply}");
    assert_eq!(reply["data"]["valueFrom"], device);
}
