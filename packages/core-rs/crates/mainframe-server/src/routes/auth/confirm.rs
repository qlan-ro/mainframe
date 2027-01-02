use super::*;

fn consume_pairing(auth: &Pairings, parsed: &ConfirmBody, ip: &str) -> ConfirmOutcome {
    let mut state = auth.lock_recover();
    if is_rate_limited(&mut state, ip) {
        return ConfirmOutcome::Reject(fail(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many attempts, try again later",
        ));
    }
    clean_expired_pairings(&mut state);

    match state.pending.get_mut(&parsed.pairing_code) {
        None => {
            record_failure(&mut state, ip);
            ConfirmOutcome::Reject(fail(
                StatusCode::UNAUTHORIZED,
                "Invalid or expired pairing code",
            ))
        }
        Some(pairing) if now_ms() - pairing.created_at > PAIRING_EXPIRY_MS => {
            state.pending.remove(&parsed.pairing_code);
            record_failure(&mut state, ip);
            ConfirmOutcome::Reject(fail(
                StatusCode::UNAUTHORIZED,
                "Invalid or expired pairing code",
            ))
        }
        Some(pairing) => {
            let original = pairing.clone();
            pairing.failed_attempts += 1;
            if pairing.failed_attempts > MAX_PAIRING_ATTEMPTS {
                state.pending.remove(&parsed.pairing_code);
                record_failure(&mut state, ip);
                ConfirmOutcome::Reject(fail(
                    StatusCode::UNAUTHORIZED,
                    "Too many failed attempts, pairing code invalidated",
                ))
            } else {
                let default_name = pairing.device_name.clone();
                state.pending.remove(&parsed.pairing_code);
                let device_id = format!("mobile-{}", parsed.client_device_id);
                let name = parsed.device_name.clone().unwrap_or(default_name);
                ConfirmOutcome::Proceed {
                    device_id,
                    name,
                    pairing: original,
                }
            }
        }
    }
}

fn validate_confirm_body(
    auth: &Pairings,
    body: &[u8],
    ip: &str,
) -> Result<ConfirmBody, Box<Response>> {
    let Some(parsed): Option<ConfirmBody> = parse_body(body) else {
        let mut state = auth.lock_recover();
        if is_rate_limited(&mut state, ip) {
            return Err(Box::new(fail(
                StatusCode::TOO_MANY_REQUESTS,
                "Too many attempts, try again later",
            )));
        }
        return Err(Box::new(fail(
            StatusCode::BAD_REQUEST,
            "Invalid request body",
        )));
    };
    if parsed.pairing_code.is_empty()
        || parsed.device_name.as_deref() == Some("")
        || !is_valid_uuid(&parsed.client_device_id)
    {
        let mut state = auth.lock_recover();
        if is_rate_limited(&mut state, ip) {
            return Err(Box::new(fail(
                StatusCode::TOO_MANY_REQUESTS,
                "Too many attempts, try again later",
            )));
        }
        return Err(Box::new(fail(
            StatusCode::BAD_REQUEST,
            "Invalid request body",
        )));
    }

    Ok(parsed)
}

/// Outcome of the synchronous (locked) pre-DB confirm validation.
enum ConfirmOutcome {
    Reject(Response),
    Proceed {
        device_id: String,
        name: String,
        pairing: PendingPairing,
    },
}

pub(super) async fn confirm(
    State(ctx): State<Arc<AppCtx>>,
    Extension(auth): Extension<Pairings>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Some(secret) = ctx.core.auth_secret.clone() else {
        return fail(StatusCode::BAD_REQUEST, "Auth not configured");
    };
    let ip = client_ip_from(&peer, &headers);

    let parsed = match validate_confirm_body(&auth, &body, &ip) {
        Ok(parsed) => parsed,
        Err(response) => return *response,
    };

    let outcome = consume_pairing(&auth, &parsed, &ip);

    let (device_id, name, pairing) = match outcome {
        ConfirmOutcome::Reject(resp) => return resp,
        ConfirmOutcome::Proceed {
            device_id,
            name,
            pairing,
        } => (device_id, name, pairing),
    };
    match tokio::spawn(finish(
        ctx,
        auth,
        parsed.pairing_code,
        pairing,
        secret,
        device_id,
        name,
    ))
    .await
    {
        Ok(response) => response,
        Err(err) => crate::async_err::internal_error("Confirm pairing task failed", &err),
    }
}

async fn finish(
    ctx: Arc<AppCtx>,
    auth: Pairings,
    code: String,
    pairing: PendingPairing,
    secret: String,
    device_id: String,
    name: String,
) -> Response {
    let proven = pairing.proven;
    let did = device_id.clone();
    let dname = name.clone();
    let result = ctx
        .core
        .db
        .call(move |db| {
            let tx = db.connection().unchecked_transaction()?;
            db.devices.add(&did, &dname)?;
            let epoch = db.devices.renew_auth_epoch(&did)?;
            tx.commit()?;
            Ok(epoch)
        })
        .await;
    if result.is_ok() {
        crate::routes::tunnel::pairing::keep(&ctx).await;
    }
    let mut state = auth.lock_recover();
    let epoch = match result {
        Ok(epoch) => epoch,
        Err(err) => {
            if pairing.generation == state.generation {
                state.pending.entry(code).or_insert(pairing);
            }
            return crate::async_err::internal_error("Confirm pairing failed", &err);
        }
    };
    state.recent.insert(
        code,
        RecentPairing {
            device_id: device_id.clone(),
            device_name: name,
            consumed_at: now_ms(),
        },
    );
    let payload = TokenPayload {
        unproven: !proven,
        ..TokenPayload::new(&device_id, Some(epoch))
    };
    let token = sign_payload(&secret, &payload);
    ok(json!({ "token": token, "deviceId": device_id }))
}
