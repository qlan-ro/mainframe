//! Webhook ingest pipeline: sequences the webhook.rs primitives into one HTTP-agnostic decision —
//! signature → JSON → preset predicate → staleness → delivery-id replay dedup → run. The route maps
//! decisions onto statuses: UnknownHook 404, InvalidSignature 401, InvalidJson/MissingDeliveryId
//! 400, PresetMismatch/StaleDelivery 204, Duplicate/Accepted 200, StartFailed 500 (the sender
//! retries).

use std::sync::Arc;

use serde_json::Value;

use crate::credentials::{CredentialStore, Credentials};
use crate::domain::{Trigger, WebhookTrigger};
use crate::engine::Interpreter;
use crate::error::StoreError;
use crate::store::{
    AutomationRecord, AutomationStore, RunTriggerContext, RunTriggerKind, WebhookStateStore,
};

use super::webhook::{
    delivery_id, delivery_timestamp_ms, is_stale_delivery, match_preset, parse_payload,
    preset_predicate, verify_signature,
};

/// The header values the route extracts — this module never sees an HTTP
/// framework type. `signature` is whichever of `X-Signature` /
/// `X-Hub-Signature-256` was present.
#[derive(Debug, Default)]
pub struct WebhookHeaders {
    pub signature: Option<String>,
    pub github_event: Option<String>,
    pub github_delivery: Option<String>,
    pub timestamp: Option<String>,
}

#[derive(Debug, PartialEq)]
pub enum WebhookDecision {
    /// No automation carries this hookId → 404.
    UnknownHook,
    /// Missing/garbled signature, or no secret provisioned → 401.
    InvalidSignature,
    /// Body is not a JSON object → 400.
    InvalidJson,
    /// Signature valid but the preset's predicate says no → 204, no run.
    PresetMismatch,
    /// Derivable timestamp beyond the 10-minute window → 204, dropped.
    StaleDelivery,
    /// No `X-GitHub-Delivery` and no payload `id` → 400 (malformed, never
    /// a silent no-dedup pass).
    MissingDeliveryId,
    /// Replayed delivery id lost the dedup-index race → 200 no-op.
    Duplicate,
    /// Delivery accepted → 200. `run_id` is None for a disabled automation
    /// (deliberately indistinguishable on the wire, so a disabled
    /// automation's hook does not leak its existence).
    Accepted { run_id: Option<String> },
    /// The run could not be started → 500, the sender retries.
    StartFailed { error: String },
}

impl WebhookDecision {
    /// The one log site for a refused delivery. Without it the panel's "no
    /// deliveries yet" reads the same whether the sender never called or every
    /// call was refused. `reason` is a static string — the secret, the
    /// signature and the body never appear in it.
    fn rejected(self, hook_id: &str, reason: &'static str) -> Self {
        tracing::warn!(hook_id, reason, "webhook delivery rejected");
        self
    }
}

/// The `Err` reason is for the server log only: a hook nobody armed, an
/// unsigned delivery and a wrong secret are one 401 on the wire but three
/// different fixes for whoever is wiring the sender up.
fn verify(
    secret: Option<Credentials>,
    headers: &WebhookHeaders,
    raw_body: &[u8],
) -> Result<(), &'static str> {
    let Some(secret) = secret else {
        return Err("hook is not armed — no signing secret is provisioned");
    };
    if headers.signature.is_none() {
        return Err("delivery carried no signature header");
    }
    if !verify_signature(&secret.token, raw_body, headers.signature.as_deref()) {
        return Err("signature does not match the hook's secret");
    }
    Ok(())
}

pub struct WebhookProcessor {
    automations: AutomationStore,
    credentials: Arc<dyn CredentialStore>,
    interpreter: Arc<Interpreter>,
    state: WebhookStateStore,
}

impl WebhookProcessor {
    pub fn new(
        automations: AutomationStore,
        credentials: Arc<dyn CredentialStore>,
        interpreter: Arc<Interpreter>,
        state: WebhookStateStore,
    ) -> Self {
        Self {
            automations,
            credentials,
            interpreter,
            state,
        }
    }

    pub async fn process(
        &self,
        hook_id: &str,
        headers: &WebhookHeaders,
        raw_body: &[u8],
        now_ms: i64,
    ) -> WebhookDecision {
        let (automation, trigger) = match self.find_webhook_trigger(hook_id).await {
            Ok(Some(found)) => found,
            Ok(None) => {
                return WebhookDecision::UnknownHook
                    .rejected(hook_id, "no automation carries this hook id");
            }
            Err(err) => {
                return WebhookDecision::StartFailed {
                    error: err.to_string(),
                };
            }
        };

        let secret = match self.credentials.get(&format!("webhook:{hook_id}")).await {
            Ok(secret) => secret,
            // The sender retries a 500; a 401 would tell it the secret is wrong.
            Err(err) => {
                tracing::error!(hook_id, error = %err, "webhook secret unreadable");
                return WebhookDecision::StartFailed {
                    error: err.to_string(),
                };
            }
        };
        if let Err(reason) = verify(secret, headers, raw_body) {
            return WebhookDecision::InvalidSignature.rejected(hook_id, reason);
        }
        let Some(payload) = parse_payload(raw_body, headers.github_event.as_deref()) else {
            return WebhookDecision::InvalidJson.rejected(hook_id, "body is not a JSON object");
        };

        self.stamp_delivery(hook_id, now_ms).await;

        let delivery = match screen(hook_id, &trigger, &payload, headers, now_ms) {
            Ok(delivery) => delivery,
            Err(decision) => return decision,
        };

        self.start_if_armed(&automation.id, &trigger.id, payload, &delivery)
            .await
    }

    /// Disarmed is a silent accept: any other status would leak that the automation exists.
    async fn start_if_armed(
        &self,
        automation_id: &str,
        trigger_id: &str,
        payload: Value,
        delivery: &str,
    ) -> WebhookDecision {
        match self.automations.armed(automation_id).await {
            Ok(Some(automation)) => {
                self.start_run(automation, trigger_id, payload, delivery)
                    .await
            }
            Ok(None) => WebhookDecision::Accepted { run_id: None },
            Err(err) => WebhookDecision::StartFailed {
                error: err.to_string(),
            },
        }
    }

    /// Bypasses TriggerFirer so a duplicate (200 no-op) and a start failure
    /// (500, sender retries) stay distinguishable.
    async fn start_run(
        &self,
        automation: AutomationRecord,
        trigger_id: &str,
        payload: Value,
        delivery: &str,
    ) -> WebhookDecision {
        let context = RunTriggerContext {
            late: None,
            kind: RunTriggerKind::Webhook,
            trigger_id: Some(trigger_id.to_string()),
            scheduled_for: None,
            payload: Some(payload),
        };
        match self
            .interpreter
            .start_run(
                &automation.id,
                automation.definition,
                context,
                Some(format!("{trigger_id}|{delivery}")),
            )
            .await
        {
            Ok(run) => {
                let interpreter = self.interpreter.clone();
                let run_id = run.id.clone();
                tokio::spawn(async move {
                    if let Err(err) = interpreter.advance(&run_id).await {
                        tracing::error!(run_id, error = %err, "advance failed");
                    }
                });
                WebhookDecision::Accepted {
                    run_id: Some(run.id),
                }
            }
            Err(StoreError::DuplicateFire { .. }) => WebhookDecision::Duplicate,
            Err(err) => WebhookDecision::StartFailed {
                error: err.to_string(),
            },
        }
    }

    /// Records that a signed, well-formed delivery reached this hook. It runs
    /// before the preset predicate on purpose: the registration panel asks
    /// "is the sender reaching me", and a delivery the preset rejects answers
    /// that just as well as one that fires a run. Bookkeeping never fails a
    /// delivery.
    async fn stamp_delivery(&self, hook_id: &str, now_ms: i64) {
        let Some(at) = chrono::DateTime::from_timestamp_millis(now_ms) else {
            tracing::warn!(hook_id, now_ms, "unrepresentable clock");
            return;
        };
        if let Err(err) = self.state.record_delivery(hook_id, &at.to_rfc3339()).await {
            tracing::warn!(hook_id, error = %err, "recording the delivery time failed");
        }
    }

    /// hookId → its automation + trigger, scanning ALL automations —
    /// disabled ones included, deliberately (see `Accepted{run_id: None}`).
    async fn find_webhook_trigger(
        &self,
        hook_id: &str,
    ) -> Result<Option<(AutomationRecord, WebhookTrigger)>, StoreError> {
        let automations = self.automations.list().await?;
        for automation in automations {
            let trigger = automation
                .definition
                .triggers
                .iter()
                .find_map(|trigger| match trigger {
                    Trigger::Webhook(webhook) if webhook.hook_id == hook_id => {
                        Some(webhook.clone())
                    }
                    _ => None,
                });
            if let Some(trigger) = trigger {
                return Ok(Some((automation, trigger)));
            }
        }
        Ok(None)
    }
}

/// The screens a verified delivery still has to clear before it may run: the
/// preset predicate, the 10-minute staleness window, and the replay-dedup key it
/// yields on success.
fn screen(
    hook_id: &str,
    trigger: &WebhookTrigger,
    payload: &Value,
    headers: &WebhookHeaders,
    now_ms: i64,
) -> Result<String, WebhookDecision> {
    if let Some(preset) = trigger.preset
        && !match_preset(&preset_predicate(preset), payload)
    {
        return Err(WebhookDecision::PresetMismatch
            .rejected(hook_id, "payload does not match the trigger's preset"));
    }
    if let Some(timestamp) = delivery_timestamp_ms(payload, headers.timestamp.as_deref())
        && is_stale_delivery(timestamp, now_ms)
    {
        return Err(WebhookDecision::StaleDelivery.rejected(
            hook_id,
            "delivery is older than the 10-minute replay window",
        ));
    }
    delivery_id(payload, headers.github_delivery.as_deref()).ok_or_else(|| {
        WebhookDecision::MissingDeliveryId
            .rejected(hook_id, "no X-GitHub-Delivery header and no payload id")
    })
}
