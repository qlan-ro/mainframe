//! A checked choice applied through the paths the REST routes use: model,
//! mode and plan through `update_chat_config`, whose guards keep a busy turn,
//! queued messages and a temporary chat's context intact; effort and
//! features through the tuning write, awaited here so the reply reports what
//! the live session now holds.

use mainframe_acp::rpc;
use mainframe_acp::session_config::{ConfigChoice, ConfigFeature};
use mainframe_adapter_api::AdapterError;
use mainframe_chat::config_manager::ConfigError;
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, error_codes};
use mainframe_types::chat::SessionTuning;
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::http_status::{HttpStatus as _, StatusKind};

use crate::ctx::AppCtx;

pub(super) async fn apply_choice(
    ctx: &AppCtx,
    chat_id: &str,
    choice: ConfigChoice,
) -> Result<(), JsonRpcErrorObject> {
    let manager = &ctx.chat.chat_manager;
    let result = match choice {
        ConfigChoice::Model(model) => {
            manager
                .update_chat_config(chat_id, None, Some(model), None, None)
                .await
        }
        ConfigChoice::Mode(mode) => {
            manager
                .update_chat_config(chat_id, None, None, Some(mode), None)
                .await
        }
        ConfigChoice::Plan(on) => {
            manager
                .update_chat_config(chat_id, None, None, None, Some(on))
                .await
        }
        ConfigChoice::Effort(effort) => {
            let tuning = SessionTuning {
                effort: Some(effort),
                ..SessionTuning::default()
            };
            return tune(ctx, chat_id, tuning).await;
        }
        ConfigChoice::Feature(feature, on) => {
            return tune(ctx, chat_id, feature_tuning(feature, on)).await;
        }
    };
    result.map_err(|error| refusal(chat_id, &error))
}

fn feature_tuning(feature: ConfigFeature, on: bool) -> SessionTuning {
    let mut tuning = SessionTuning::default();
    let slot = match feature {
        ConfigFeature::Fast => &mut tuning.fast,
        ConfigFeature::Ultracode => &mut tuning.ultracode,
        ConfigFeature::AdaptiveThinking => &mut tuning.adaptive_thinking,
    };
    *slot = Some(Some(on));
    tuning
}

async fn tune(
    ctx: &AppCtx,
    chat_id: &str,
    tuning: SessionTuning,
) -> Result<(), JsonRpcErrorObject> {
    let patch = ChatPatch {
        tuning,
        ..ChatPatch::default()
    };
    if let Err(error) = crate::chat_tuning::persist(ctx, chat_id, patch).await {
        tracing::warn!(%error, chat_id, "set_config_option could not save the tuning");
        return Err(rpc::internal_error("the setting could not be saved"));
    }
    ctx.chat.chat_manager.apply_tuning(chat_id).await;
    Ok(())
}

/// A refusal keeps its reason, so a client can show why nothing changed.
fn refusal(chat_id: &str, error: &ConfigError) -> JsonRpcErrorObject {
    // The CLI's own refusal, such as a model it cannot run.
    let cli_reason = match error {
        ConfigError::Adapter(AdapterError::ControlFailed { reason, .. }) => Some(reason.clone()),
        ConfigError::Adapter(
            error @ (AdapterError::Message(_)
            | AdapterError::Unavailable(_)
            | AdapterError::Unsupported(_)),
        ) => Some(error.to_string()),
        _ => None,
    };
    if let Some(reason) = cli_reason {
        return refused(&reason);
    }
    match error.status_kind() {
        StatusKind::BadRequest | StatusKind::Conflict => refused(&error.to_string()),
        StatusKind::NotFound => rpc::session_not_found(chat_id),
        _ => {
            tracing::warn!(%error, chat_id, "set_config_option failed");
            rpc::internal_error("the change could not be applied")
        }
    }
}

/// A valid request the chat refused: `-32602` with the bare reason as the message a client shows.
fn refused(reason: &str) -> JsonRpcErrorObject {
    rpc::error(error_codes::INVALID_PARAMS, reason)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_refusal_names_its_reason_and_a_fault_keeps_its_details_back() {
        let refused = error_codes::INVALID_PARAMS;
        let io = std::io::Error::other("/Users/ada/.claude/secret");
        for (error, code, shown) in [
            (
                AdapterError::ControlFailed {
                    subtype: "set_model".into(),
                    reason: "Model unavailable".into(),
                },
                refused,
                "Model unavailable",
            ),
            (
                AdapterError::Message("Thread is busy".into()),
                refused,
                "Thread is busy",
            ),
            (
                AdapterError::Unsupported("change its mode"),
                refused,
                "this adapter cannot change its mode",
            ),
            (
                AdapterError::Io(io),
                error_codes::INTERNAL_ERROR,
                "the change could not be applied",
            ),
        ] {
            let reply = refusal("chat", &ConfigError::Adapter(error));
            assert_eq!(
                (reply.code, reply.message.contains(shown)),
                (code, true),
                "{reply:?}"
            );
            assert!(!reply.message.contains("secret"), "{reply:?}");
        }
    }
}
