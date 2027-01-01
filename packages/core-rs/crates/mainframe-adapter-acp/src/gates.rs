//! The requests an agent waits on, from the card they raise to the reply they get.

use crate::{
    AdapterError, Result,
    connection::Wire,
    forms::Form,
    grok::{answers, events, plan, question, question::Questions},
    permission::{self, Approves},
};
use mainframe_types::{
    acp::permission::PermissionOption,
    adapter::{ControlBehavior, ControlRequest, ControlResponse},
    sync::LockExt,
};
use serde_json::{Value, json};
use std::{collections::HashMap, sync::Mutex};

enum Choice {
    Permission(Vec<PermissionOption>),
    Form(Form),
    Questions(Questions),
    Plan,
}
struct Pending {
    id: Value,
    tool: String,
    choice: Choice,
    /// Asked by work that runs apart from the turn, whose end does not settle it.
    apart: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Permission,
    Form,
    Questions,
    Plan,
}

impl Kind {
    fn of(method: &str) -> Option<Self> {
        Some(match method {
            "session/request_permission" => Self::Permission,
            "elicitation/create" => Self::Form,
            _ => match events::method(method)? {
                question::METHOD => Self::Questions,
                plan::METHOD => Self::Plan,
                _ => return None,
            },
        })
    }
    fn cancelled(self) -> Value {
        match self {
            Self::Permission => json!({"outcome":{"outcome":"cancelled"}}),
            Self::Form => json!({"action":"cancel"}),
            Self::Questions => json!({"outcome":"cancelled"}),
            Self::Plan => plan::cancelled(),
        }
    }
}

#[derive(Default)]
pub struct Gates {
    pending: Mutex<HashMap<String, Pending>>,
    approves: Mutex<Approves>,
    parked: Mutex<Option<Parked>>,
}

struct Parked {
    method: String,
    id: Value,
    params: Value,
}

impl Gates {
    pub fn set_approves(&self, approves: Approves) {
        *self.approves.lock_recover() = approves;
    }

    pub fn request(&self, wire: &Wire, method: &str, id: Value, p: &Value) {
        let Some(kind) = Kind::of(method) else {
            self.send(wire,json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Unsupported ACP method"}}));
            return;
        };
        if kind == Kind::Form && p["mode"] != "form" {
            self.send(wire,json!({"jsonrpc":"2.0","id":id,"error":{"code":-32602,"message":"Unsupported elicitation mode"}}));
            return;
        }
        let between_turns = kind == Kind::Plan && !wire.busy();
        if between_turns && !wire.stream.lock_recover().live {
            *self.parked.lock_recover() = Some(Parked {
                method: method.into(),
                id,
                params: p.clone(),
            });
            return;
        }
        let agent = (kind == Kind::Permission)
            .then(|| crate::tool::asking_agent(p))
            .flatten();
        let apart = between_turns || (agent.is_some() && !wire.busy());
        let valid = wire.sink.is_some() && wire.stream.lock_recover().accepts(p);
        if valid
            && (apart || wire.accepts_gate())
            && let Some((request, choice)) = build(wire, kind, p)
        {
            if let Some(result) = self.unasked(wire, p, &choice) {
                self.send(wire, reply(id, result));
            } else {
                self.raise(wire, id, request, choice, agent);
            }
        } else {
            self.send(wire, reply(id, kind.cancelled()));
        }
    }

    /// The reply to a request the chat's mode lets through.
    fn unasked(&self, wire: &Wire, p: &Value, choice: &Choice) -> Option<Value> {
        let Choice::Permission(options) = choice else {
            return None;
        };
        if wire.stream.lock_recover().plans() {
            return None;
        }
        let approves = *self.approves.lock_recover();
        let option = approves.option(p, options, &wire.project)?;
        Some(permission::selected(option))
    }

    fn raise(
        &self,
        wire: &Wire,
        id: Value,
        mut request: ControlRequest,
        choice: Choice,
        agent: Option<&str>,
    ) {
        let Some(sink) = &wire.sink else {
            return;
        };
        let request_id = nanoid::nanoid!();
        request.request_id = request_id.clone();
        if request.tool_use_id.is_empty() {
            request.tool_use_id = request_id.clone();
        }
        let pending = Pending {
            id,
            tool: request.tool_use_id.clone(),
            choice,
            apart: agent.is_some(),
        };
        self.pending.lock_recover().insert(request_id, pending);
        match agent {
            Some(agent) => sink.on_background_permission(request, agent),
            None => sink.on_permission(request),
        }
    }

    /// A plan Grok asks about again when its session reopens, before the chat can show it.
    /// A session opened only for its history leaves the question waiting.
    pub fn release_parked(&self, wire: &Wire) {
        let parked = self.parked.lock_recover().take();
        if let Some(Parked { method, id, params }) = parked {
            self.request(wire, &method, id, &params);
        }
    }

    pub fn asks_plan(&self) -> bool {
        let pending = self.pending.lock_recover();
        pending.values().any(|g| matches!(g.choice, Choice::Plan))
    }

    pub fn approves_plan(&self, r: &ControlResponse) -> bool {
        let pending = self.pending.lock_recover();
        let gate = pending.get(&r.request_id);
        r.behavior == ControlBehavior::Allow
            && gate.is_some_and(|g| g.tool == r.tool_use_id && matches!(g.choice, Choice::Plan))
    }

    pub fn answer(&self, wire: &Wire, r: ControlResponse) -> Result<()> {
        let mut pending = self.pending.lock_recover();
        let Some(gate) = pending
            .get(&r.request_id)
            .filter(|g| g.tool == r.tool_use_id)
        else {
            return Err(AdapterError::Unavailable(
                "This ACP request is no longer pending.",
            ));
        };
        let refused = r.behavior != ControlBehavior::Allow;
        let (result, refused) = match &gate.choice {
            Choice::Permission(options) => {
                let mut reply = permission::answer(options, &r);
                (wire.dialect.refuse)(&mut reply, &r);
                (reply, refused)
            }
            Choice::Form(form) => (form.answer(&r), false),
            Choice::Questions(questions) => (questions.answer(&r), false),
            Choice::Plan => (plan::answer(&r), false),
        };
        let (id, tool) = (gate.id.clone(), gate.tool.clone());
        let told = matches!(gate.choice, Choice::Questions(_)).then(|| answers::given(&r));
        let answered = pending.remove(&r.request_id);
        drop(pending);
        // Marked first: the agent may report the call's end before the write returns.
        {
            let mut stream = wire.stream.lock_recover();
            if refused {
                stream.deny(&tool);
            }
            if let Some(told) = told {
                stream.answer(&tool, told);
            }
        }
        wire.write(reply(id, result)).inspect_err(|_| {
            let unsent = answered.map(|gate| (r.request_id, gate));
            self.pending.lock_recover().extend(unsent);
        })
    }

    /// The agent takes back its request `id`.
    pub fn withdraw(&self, wire: &Wire, id: &Value) {
        let parked = self.parked.lock_recover().take_if(|p| &p.id == id);
        if let Some(parked) = parked {
            self.send(wire, reply(parked.id, Kind::Plan.cancelled()));
        }
        self.cancel(wire, |g| &g.id == id);
    }
    pub fn end_turn(&self, wire: &Wire) {
        self.cancel(wire, |g| !g.apart);
    }
    pub fn cancel_all(&self, wire: &Wire) {
        self.parked.lock_recover().take();
        self.cancel(wire, |_| true);
    }
    fn cancel(&self, wire: &Wire, taken: impl Fn(&Pending) -> bool) {
        let removed: Vec<_> = self
            .pending
            .lock_recover()
            .extract_if(|_, g| taken(g))
            .collect();
        for (request, g) in removed {
            let kind = match g.choice {
                Choice::Permission(_) => Kind::Permission,
                Choice::Form(_) => Kind::Form,
                Choice::Questions(_) => Kind::Questions,
                Choice::Plan => Kind::Plan,
            };
            self.send(wire, reply(g.id, kind.cancelled()));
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

fn build(wire: &Wire, kind: Kind, p: &Value) -> Option<(ControlRequest, Choice)> {
    match kind {
        Kind::Permission => {
            let (request, options) = permission::build(wire, p)?;
            Some((request, Choice::Permission(options)))
        }
        Kind::Form => {
            let form = Form::parse(p)?;
            Some((form.request(), Choice::Form(form)))
        }
        Kind::Questions => {
            let questions = Questions::parse(p)?;
            let request = questions.request(p);
            show(wire, question::METHOD, &request);
            Some((request, Choice::Questions(questions)))
        }
        Kind::Plan => {
            let request = plan::request(p);
            show(wire, plan::METHOD, &request);
            Some((request, Choice::Plan))
        }
    }
}

/// The call behind the request, which the chat keeps once it is answered.
fn show(wire: &Wire, tool: &str, request: &ControlRequest) {
    if !request.tool_use_id.is_empty() {
        let call = json!({"toolCallId":request.tool_use_id,"rawInput":request.input,
            "_meta":{"x.ai/tool":{"name":tool}}});
        let mut stream = wire.stream.lock_recover();
        stream.gate(&call, wire.sink.as_deref());
    }
}
