use mainframe_adapter_api::idle_compaction::CacheClassification;
use serde_json::Value;

#[derive(Default)]
pub(crate) struct CacheEvidence {
    pub classification: CacheClassification,
    decisive: bool,
    identity: CacheIdentity,
}
#[derive(Default, PartialEq, Clone)]
struct CacheIdentity {
    source: Option<String>,
    account: Option<Value>,
    routed: bool,
}
impl CacheEvidence {
    pub fn observe(&mut self, event: &Value, routed: bool) {
        let account = event
            .get("account")
            .or_else(|| event.pointer("/response/response/account"));
        let source = event.get("apiKeySource").and_then(Value::as_str);
        let mut identity = self.identity.clone();
        identity.routed = routed;
        if let Some(source) = source {
            identity.source = Some(source.to_owned());
        }
        if let Some(account) = account.filter(|a| a.is_object()) {
            identity.account = Some(account.clone());
        }
        if identity != self.identity {
            self.decisive = false;
            self.classification = CacheClassification::Unknown;
            self.identity = identity;
        }
        if !self.decisive {
            self.classification = init_classification(&self.identity);
        }
        let (hour, short) = usage_evidence(event);
        if hour || short {
            self.decisive = true;
            self.classification = if short {
                CacheClassification::Claude5m
            } else {
                CacheClassification::Claude1h
            };
        }
    }
}
fn init_classification(identity: &CacheIdentity) -> CacheClassification {
    use CacheClassification::*;
    if identity.routed {
        return Unknown;
    }
    let account_source = identity
        .account
        .as_ref()
        .and_then(|a| a.get("apiKeySource"))
        .and_then(Value::as_str);
    let sources = [identity.source.as_deref(), account_source];
    if sources.iter().any(|source| {
        matches!(
            source,
            Some("user" | "project" | "org" | "environment" | "api_key" | "ANTHROPIC_API_KEY")
        )
    }) {
        return Claude5m;
    }
    let subscription = identity
        .account
        .as_ref()
        .and_then(|a| a.get("subscriptionType"))
        .and_then(Value::as_str);
    if sources
        .iter()
        .all(|source| source.is_none_or(|s| matches!(s, "none" | "oauth" | "claude.ai")))
        && matches!(subscription, Some("pro" | "max" | "team" | "enterprise"))
    {
        return Claude1h;
    }
    Unknown
}
fn usage_evidence(event: &Value) -> (bool, bool) {
    let usage = match event.get("type").and_then(Value::as_str) {
        Some("assistant") => event.pointer("/message/usage"),
        Some("result") => event.get("usage"),
        Some("stream_event") => match event.pointer("/event/type").and_then(Value::as_str) {
            Some("message_start") => event.pointer("/event/message/usage"),
            Some("message_delta") => event.pointer("/event/usage"),
            _ => None,
        },
        _ => None,
    };
    let mut evidence = counters(usage);
    if event.get("type").and_then(Value::as_str) == Some("result")
        && let Some(models) = event.get("modelUsage").and_then(Value::as_object)
    {
        for usage in models.values() {
            let next = counters(Some(usage));
            evidence.0 |= next.0;
            evidence.1 |= next.1;
        }
    }
    evidence
}
fn counters(usage: Option<&Value>) -> (bool, bool) {
    let cache = usage.and_then(|u| u.get("cache_creation"));
    let positive = |key| {
        cache
            .and_then(|c| c.get(key))
            .and_then(Value::as_u64)
            .is_some_and(|n| n > 0)
    };
    (
        positive("ephemeral_1h_input_tokens"),
        positive("ephemeral_5m_input_tokens"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use CacheClassification::{Claude1h, Claude5m, Unknown};
    use serde_json::json;

    fn wrote(hour: u64, short: u64) -> Value {
        json!({"cache_creation": {"ephemeral_1h_input_tokens": hour, "ephemeral_5m_input_tokens": short}})
    }

    #[test]
    fn usage_decides_until_the_account_changes() {
        let account = |plan| json!({"subtype": "init", "account": {"subscriptionType": plan}});
        let init = |source| json!({"subtype": "init", "apiKeySource": source});
        let keyed = |source| json!({"subtype": "init", "apiKeySource": source, "account": {"subscriptionType": "max"}});
        let reply = json!({"type": "control_response", "response": {"response":
            {"account": {"subscriptionType": "max", "apiKeySource": "none"}}}});
        let used = |usage| json!({"type": "result", "usage": usage});
        let no_writes = used(json!({"input_tokens": 0, "cache_read_input_tokens": 100}));
        for (case, steps) in [
            (
                "a subscription, then usage, then another account",
                vec![
                    (account("max"), false, Claude1h),
                    (used(wrote(0, 1)), false, Claude5m),
                    (used(wrote(0, 0)), false, Claude5m),
                    (account("pro"), true, Unknown),
                    (used(wrote(2, 0)), true, Claude1h),
                ],
            ),
            (
                "an API key beside a subscription, then mixed usage",
                vec![
                    (keyed("user"), false, Claude5m),
                    (used(wrote(2, 1)), false, Claude5m),
                ],
            ),
            (
                "an unknown key source",
                vec![
                    (keyed("unrecognized"), false, Unknown),
                    (used(wrote(1, 0)), false, Claude1h),
                    (used(wrote(0, 0)), false, Claude1h),
                    (no_writes, false, Claude1h),
                    (keyed("unrecognized"), false, Claude1h),
                    (keyed("unrecognized"), true, Unknown),
                ],
            ),
            (
                "an account reply after a key",
                vec![
                    (init("user"), false, Claude5m),
                    (reply.clone(), false, Claude5m),
                ],
            ),
            (
                "an account reply, then no key",
                vec![(reply, false, Claude1h), (init("none"), false, Claude1h)],
            ),
        ] {
            let mut evidence = CacheEvidence::default();
            for (index, (event, routed, expected)) in steps.into_iter().enumerate() {
                evidence.observe(&event, routed);
                assert_eq!(evidence.classification, expected, "{case}, step {index}");
            }
        }
    }

    #[test]
    fn only_recognized_usage_envelopes_classify_cache() {
        let usage = wrote(1, 0);
        #[rustfmt::skip]
        let envelopes = [
            (json!({"type": "assistant", "message": {"content": [{"type": "tool_use", "input": usage}]}}), false),
            (json!({"type": "user", "message": {"content": [{"type": "tool_result", "content": usage}]}}), false),
            (json!({"type": "control_response", "response": {"usage": usage}}), false),
            (json!({"type": "system", "usage": usage}), false),
            (json!({"type": "result", "content": usage}), false),
            (json!({"type": "assistant", "message": {"usage": usage}}), true),
            (json!({"type": "result", "usage": usage}), true),
            (json!({"type": "result", "modelUsage": {"model": usage}}), true),
            (json!({"type": "stream_event", "event": {"type": "message_start", "message": {"usage": usage}}}), true),
            (json!({"type": "stream_event", "event": {"type": "message_delta", "usage": usage}}), true),
        ];
        for (event, decides) in envelopes {
            for (routed, known) in [(false, Claude5m), (true, Unknown)] {
                let mut evidence = CacheEvidence::default();
                evidence.observe(&json!({"type": "system", "apiKeySource": "user"}), routed);
                evidence.observe(&event, routed);
                let expected = if decides { Claude1h } else { known };
                assert_eq!(evidence.classification, expected, "{event}");
            }
        }
    }
}
