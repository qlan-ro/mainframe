use crate::{AdapterError, Result, connection::Wire, forms::Form, tool::Shape};
use mainframe_types::{
    acp::permission::{PermissionOption, PermissionOptionKind as Kind},
    adapter::{ControlBehavior, ControlRequest, ControlResponse, PermissionScope},
    sync::LockExt,
};
use serde_json::{Value, json};
use std::{collections::HashMap, sync::Mutex};

enum Choice {
    Permission(Vec<PermissionOption>),
    Form(Form),
}
struct Pending {
    id: Value,
    tool: String,
    choice: Choice,
}

#[derive(Default)]
pub struct Gates(Mutex<HashMap<String, Pending>>);

impl Gates {
    pub fn request(&self, wire: &Wire, method: &str, id: Value, p: &Value) {
        if method == "elicitation/create" && p["mode"] != "form" {
            self.send(wire,json!({"jsonrpc":"2.0","id":id,"error":{"code":-32602,"message":"Unsupported elicitation mode"}}));
            return;
        }
        let Some(cancelled) = cancel_result(method) else {
            self.send(wire,json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Unsupported ACP method"}}));
            return;
        };
        let request_id = nanoid::nanoid!();
        let valid = wire.stream.lock_recover().accepts(p);
        if valid
            && wire.accepts_gate()
            && let Some(sink) = &wire.sink
            && let Some((mut request, choice)) = build(wire, method, p)
        {
            request.request_id = request_id.clone();
            if request.tool_use_id.is_empty() {
                request.tool_use_id = request_id.clone();
            }
            let pending = Pending {
                id,
                tool: request.tool_use_id.clone(),
                choice,
            };
            self.0.lock_recover().insert(request_id, pending);
            sink.on_permission(request);
        } else {
            self.send(wire, reply(id, cancelled));
        }
    }

    pub fn answer(&self, wire: &Wire, r: ControlResponse) -> Result<()> {
        let mut pending = self.0.lock_recover();
        let Some(gate) = pending
            .get(&r.request_id)
            .filter(|g| g.tool == r.tool_use_id)
        else {
            return Err(AdapterError::Unavailable(
                "This ACP request is no longer pending.",
            ));
        };
        let (result, refused) = match &gate.choice {
            Choice::Permission(options) => (
                permission_result(options, &r),
                r.behavior != ControlBehavior::Allow,
            ),
            Choice::Form(form) => (form.answer(&r), false),
        };
        wire.write(reply(gate.id.clone(), result))?;
        let tool = gate.tool.clone();
        pending.remove(&r.request_id);
        drop(pending);
        if refused {
            wire.stream.lock_recover().deny(&tool);
        }
        Ok(())
    }

    pub fn cancel(&self, wire: &Wire, id: Option<&Value>) {
        let removed: Vec<_> = self
            .0
            .lock_recover()
            .extract_if(|_, g| id.is_none_or(|i| i == &g.id))
            .collect();
        for (request, g) in removed {
            let result = match g.choice {
                Choice::Permission(_) => json!({"outcome":{"outcome":"cancelled"}}),
                Choice::Form(_) => json!({"action":"cancel"}),
            };
            self.send(wire, reply(g.id, result));
            if let Some(sink) = &wire.sink {
                sink.on_permission_cancelled(&request)
            }
        }
    }
    fn send(&self, wire: &Wire, frame: Value) {
        if let Err(e) = wire.write(frame)
            && let Some(sink) = &wire.sink
        {
            sink.on_error(e)
        }
    }
}

fn reply(id: Value, result: Value) -> Value {
    json!({"jsonrpc":"2.0","id":id,"result":result})
}
fn cancel_result(method: &str) -> Option<Value> {
    match method {
        "session/request_permission" => Some(json!({"outcome":{"outcome":"cancelled"}})),
        "elicitation/create" => Some(json!({"action":"cancel"})),
        _ => None,
    }
}

fn build(wire: &Wire, method: &str, p: &Value) -> Option<(ControlRequest, Choice)> {
    if method == "elicitation/create" {
        let form = Form::parse(p)?;
        return Some((form.request(), Choice::Form(form)));
    }
    let tool = &p["toolCall"];
    let mut options: Vec<PermissionOption> = serde_json::from_value(p["options"].clone()).ok()?;
    let mut ids = std::collections::HashSet::new();
    if options.is_empty()
        || options
            .iter()
            .any(|o| o.option_id.is_empty() || !ids.insert(o.option_id.clone()))
    {
        return None;
    }
    for o in &mut options {
        o.meta = Some(json!({"_mainframe.dev":{"updatedInput":{"acpOptionId":o.option_id}}}));
    }
    let tool_use_id = tool["toolCallId"].as_str()?.to_owned();
    let title = tool["title"].as_str().unwrap_or("Tool request");
    let shape = wire.stream.lock_recover().gate(tool, wire.sink.as_deref());
    let (tool_name, mut input) = match shape {
        Some(Shape {
            name,
            input,
            generic: false,
            ..
        }) => (name, input),
        _ => {
            let mut input: HashMap<String, Value> =
                serde_json::from_value(tool["rawInput"].clone()).unwrap_or_default();
            input.insert("title".into(), json!(title));
            ("ACP tool".into(), input)
        }
    };
    input.remove("acpOptionId");
    let request = ControlRequest {
        request_id: String::new(),
        tool_name,
        tool_use_id,
        input,
        suggestions: vec![],
        decision_reason: Some(title.into()),
        options: Some(options.clone()),
    };
    Some((request, Choice::Permission(options)))
}

fn permission_result(options: &[PermissionOption], r: &ControlResponse) -> Value {
    let id = r
        .updated_input
        .as_ref()
        .and_then(|i| i.get("acpOptionId"))
        .and_then(Value::as_str);
    let allowed = r.behavior == ControlBehavior::Allow;
    let matches =
        |o: &&PermissionOption| matches!(o.kind, Kind::AllowOnce | Kind::AllowAlways) == allowed;
    let choice = if let Some(id) = id {
        options.iter().filter(matches).find(|o| o.option_id == id)
    } else {
        let kind = match (allowed, r.scope) {
            (true, Some(PermissionScope::Session)) => Kind::AllowAlways,
            (true, _) => Kind::AllowOnce,
            (false, _) => Kind::RejectOnce,
        };
        let mut candidates = options.iter().filter(|o| o.kind == kind);
        candidates.next().filter(|_| candidates.next().is_none())
    };
    match choice {
        Some(o) => json!({"outcome":{"outcome":"selected","optionId":o.option_id}}),
        None => json!({"outcome":{"outcome":"cancelled"}}),
    }
}
