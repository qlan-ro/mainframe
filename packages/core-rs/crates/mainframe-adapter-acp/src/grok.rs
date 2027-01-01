//! xAI's Grok Build, as the unified 2.x CLI serves it over ACP.

pub(crate) mod answers;
pub(crate) mod background;
pub(crate) mod events;
pub(crate) mod plan;
pub(crate) mod question;

use super::*;
use mainframe_types::{
    adapter::{ControlBehavior, EffortLevel},
    model_choice,
};
use serde_json::json;

const LOGIN: &str =
    "Grok is not signed in. Run grok login in a terminal, then send your message again.";

pub fn grok(path: ResolvedPath) -> AcpAdapter {
    AcpAdapter::new(
        Provider {
            id: "grok",
            name: "Grok",
            // Named outright: Grok's own saved default may approve everything.
            args: &[
                "--no-auto-update",
                "--permission-mode",
                "default",
                "agent",
                "--no-leader",
                "stdio",
            ],
            // `defaultMode: auto` in the person's Claude settings outranks the argument above.
            env: &[("GROK_AUTO_PERMISSION_MODE", "0")],
            catalog: Some(Catalog::Handshake(models)),
            quota: None,
            mode: Some(mode),
            capabilities: AdapterCapabilities {
                plan_mode: true,
                ..Default::default()
            },
            dialect: Dialect {
                login_hint: LOGIN,
                refuse,
                error,
                withheld: &["always-approve", "yolo", "auto", "auto-review"],
            },
            supported,
            rules: true,
            plan_handler: Some(Arc::new(plan::Handler)),
        },
        path,
    )
}

/// Grok switches only between working and planning in a session, so Mainframe keeps the
/// other modes itself by answering Grok's permission requests.
fn mode(mode: ExecutionMode, plan: bool) -> Result<(&'static str, Approves)> {
    if plan {
        return Ok(("plan", Approves::Nothing));
    }
    let approves = match mode {
        ExecutionMode::Default | ExecutionMode::Auto => Approves::Nothing,
        ExecutionMode::AcceptEdits => Approves::Edits,
        ExecutionMode::Yolo => Approves::Everything,
    };
    Ok(("default", approves))
}

/// Grok goes on after a refusal that says why, and ends its turn after one that doesn't.
fn refuse(reply: &mut Value, r: &ControlResponse) {
    if r.behavior == ControlBehavior::Deny
        && let Some(reason) = r.message.as_deref().filter(|m| !m.trim().is_empty())
    {
        reply["_meta"] = json!({"followup_message":reason});
    }
}

fn error(error: &Value) -> Option<&'static str> {
    let data = &error["data"];
    if data["http_status"] == 401 {
        Some(LOGIN)
    } else if data["code"] == "FS_NOT_FOUND" {
        Some("This session is unavailable in the ACP agent.")
    } else if error["code"] == -32003 {
        Some(
            "The agent reached a usage limit. Try again later, or check the plan of the signed-in account.",
        )
    } else {
        None
    }
}

/// An edit Grok asks about whatever was allowed before: of a file that can run code
/// later, or held back by one of the person's hooks.
pub(crate) fn guarded(request: &Value) -> bool {
    ["kind", "hookAsk"]
        .iter()
        .any(|key| !request["_meta"][key].is_null())
}

fn supported(init: &Value) -> Result<()> {
    let version = init["_meta"]["agentVersion"].as_str().unwrap_or_default();
    let major = version
        .split('.')
        .next()
        .and_then(|n| n.parse::<u32>().ok());
    if major.is_some_and(|n| n >= 2) {
        return Ok(());
    }
    Err(AdapterError::Unavailable(
        "Mainframe needs Grok Build 2 or newer. Run grok update --channel unified in a terminal, then send your message again.",
    ))
}

fn models(init: &Value) -> Vec<AdapterModel> {
    let methods = init["authMethods"].as_array();
    // Signed out, Grok offers only its own sign-in and lists a placeholder model.
    if !methods.is_some_and(|all| all.iter().any(|m| m["id"] != "grok.com")) {
        return vec![];
    }
    let state = &init["_meta"]["modelState"];
    let listed = state["availableModels"].as_array().into_iter().flatten();
    let mut models: Vec<_> = listed
        .filter_map(|entry| model(entry, &state["currentModelId"]))
        .collect();
    // An account may list dozens of other companies' models between Grok's own.
    models.sort_by_key(|m| !m.id.starts_with("grok-"));
    models
}

fn model(entry: &Value, current: &Value) -> Option<AdapterModel> {
    let id = entry["modelId"].as_str()?;
    if model_choice::inherits_model(Some(id)) {
        return None;
    }
    let meta = &entry["_meta"];
    let mut model = model_choice::unlisted_model(id);
    if let Some(name) = entry["name"].as_str() {
        model.label = name.into();
    }
    model.description = entry["description"].as_str().map(String::from);
    model.context_window = meta["totalContextTokens"].as_i64();
    model.is_default = Some(current == id);
    let offered = meta["reasoningEfforts"].as_array().into_iter().flatten();
    let mut levels: Vec<EffortLevel> = vec![];
    for effort in offered {
        let Some(level) = level(effort) else {
            continue;
        };
        levels.push(level);
        if effort["default"] == true {
            model.default_effort = Some(level);
        }
    }
    levels.sort_unstable();
    model.supported_efforts = Some(levels).filter(|l| !l.is_empty());
    Some(model)
}

/// A level alone, or an entry that carries it in `value`.
fn level(effort: &Value) -> Option<EffortLevel> {
    let value = effort.get("value").unwrap_or(effort);
    serde_json::from_value(value.clone()).ok()
}
