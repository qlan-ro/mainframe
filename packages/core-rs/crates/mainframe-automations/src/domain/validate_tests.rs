//! The plain-language issues a save reports, and the valid shapes it must not block. Each case is
//! `name: [steps, ...every expected issue as "stepId: message"]`, with warnings marked.

use serde_json::{Value, json};

use super::{ValidationLevel, validate};

fn issues(steps: &Value) -> Vec<String> {
    let definition = serde_json::from_value(json!({"triggers": [], "steps": steps})).unwrap();
    validate(&definition)
        .into_iter()
        .map(|issue| {
            let level = match issue.level {
                ValidationLevel::Error => "",
                ValidationLevel::Warning => "warning ",
            };
            let step = issue.step_id.as_deref().unwrap_or("automation");
            format!("{level}{step}: {}", issue.message)
        })
        .collect()
}

fn check(cases: Value) {
    for (name, case) in cases.as_object().unwrap() {
        let case = case.as_array().unwrap();
        assert_eq!(issues(&case[0]), case[1..], "{name}");
    }
}

fn notify(id: &str, message: Value) -> Value {
    json!({"id": id, "kind": "notify", "message": [message]})
}

fn ping(id: &str) -> Value {
    notify(id, json!("ping"))
}

fn token(step_id: &str, output: &str) -> Value {
    json!({"token": {"stepId": step_id, "output": output}})
}

fn set_variable(id: &str, name: &str) -> Value {
    json!({"id": id, "kind": "set_variable", "name": name, "value": ["text"]})
}

fn stop() -> Value {
    json!({"id": "stop", "kind": "break"})
}

fn when(step_id: &str, output: &str, comparator: &str) -> Value {
    json!({"token": {"stepId": step_id, "output": output}, "comparator": comparator, "value": "x"})
}

fn if_step(condition: Value, then: Value, otherwise: Value) -> Value {
    json!({
        "id": "gate", "kind": "if", "match": "all", "conditions": [condition],
        "then": then, "otherwise": otherwise
    })
}

fn a_loop(passes: u32, steps: Value) -> Value {
    json!({
        "id": "poll", "kind": "loop", "mode": "until", "match": "all",
        "conditions": [when("builtin", "today", "is")], "maxIterations": passes, "steps": steps
    })
}

fn retry(attempts: u32, steps: Value) -> Value {
    json!({"id": "guard", "kind": "retry", "maxAttempts": attempts, "steps": steps})
}

fn list_prs() -> Value {
    json!({"id": "prs", "kind": "run_action", "actionId": "github.list_prs", "params": {}})
}

/// Iterates the list that `list_prs()` produces.
fn repeat(id: &str, steps: Value) -> Value {
    json!({"id": id, "kind": "repeat", "items": {"stepId": "prs", "output": "prs"}, "steps": steps})
}

fn repeat_over(step: &str, output: &str) -> Value {
    json!({"id": "rep", "kind": "repeat", "items": {"stepId": step, "output": output}, "steps": []})
}

fn concurrent(id: &str, workers: u32, steps: Value) -> Value {
    let mut block = repeat(id, steps);
    block["concurrency"] = json!(workers);
    block
}

/// `count` branches, the first holding `first`.
fn parallel(count: u32, first: Value) -> Value {
    let mut branches: Vec<Value> = (0..count)
        .map(|i| json!([ping(&format!("b{i}"))]))
        .collect();
    branches[0] = json!([first]);
    json!({"id": "split", "kind": "parallel", "branches": branches})
}

#[test]
fn each_step_is_held_to_its_own_limits() {
    check(json!({
        "no steps": [[], "automation: Add at least one step."],
        "a duplicate id": [
            [ping("dup"), ping("dup")], "dup: Two steps share the id \"dup\" — step ids must be unique."
        ],
        "an empty id": [[ping("")], ": Every step needs an id."],
        "every allowed id character": [[ping("Step_1-ok")]],
        "no action": [
            [{"id": "act", "kind": "run_action", "actionId": "", "params": {}}],
            "act: Choose an action for this step."
        ],
        "an unlabelled field and a choice with no options": [
            [{"id": "form", "kind": "ask_me", "title": "Bad form", "fields": [
                {"key": "", "type": "text"}, {"key": "pick", "type": "choice", "label": "Pick"}
            ]}],
            "form: A form field needs a label.", "form: \"Pick\" is a choice with no options."
        ],
        "a loop with no condition": [
            [{"id": "poll", "kind": "loop", "mode": "until", "match": "all", "conditions": [],
                "maxIterations": 5, "steps": []}],
            "poll: Add a condition — a loop with none would never stop."
        ]
    }));
    // `@` and `#` belong to the engine's own checkpoint refs.
    for id in ["fanout@c", "a#b", "a b", "a🙂"] {
        let message = "Step ids can only use letters, numbers, underscores, and hyphens.";
        assert_eq!(
            issues(&json!([ping(id)])),
            [format!("{id}: {message}")],
            "{id}"
        );
    }
    let wait = |seconds: u32| json!({"id": "pause", "kind": "wait", "seconds": seconds});
    let passes = |passes: u32| a_loop(passes, json!([]));
    let attempts = |attempts: u32| retry(attempts, json!([]));
    check(json!({
        "no wait": [[wait(0)], "pause: Set how long this step should wait."],
        "a 7-day wait": [[wait(604_800)]],
        "over 7 days": [[wait(604_801)], "pause: A wait can be at most 7 days — check the unit."],
        "no passes": [[passes(0)], "poll: Set how many passes this loop may run."],
        "500 passes": [[passes(500)]],
        "501 passes": [[passes(501)], "poll: A loop can run at most 500 passes."],
        "no attempts": [[attempts(0)], "guard: Set how many times this should be tried."],
        "500 attempts": [[attempts(500)]],
        "501 attempts": [[attempts(501)], "guard: A retry can run at most 500 attempts."]
    }));
    let workers = |n: u32| json!([list_prs(), concurrent("rep", n, json!([]))]);
    let branches = |n: u32| json!([parallel(n, ping("first"))]);
    check(json!({
        "no workers": [workers(0), "rep: Concurrency must be between 1 and 32."],
        "1 worker": [workers(1)],
        "32 workers": [workers(32)],
        "33 workers": [workers(33), "rep: Concurrency must be between 1 and 32."],
        "1 branch": [branches(1), "split: A parallel block needs at least 2 branches."],
        "2 branches": [branches(2)],
        "32 branches": [branches(32)],
        "33 branches": [branches(33), "split: A parallel block can have at most 32 branches."]
    }));
}

#[test]
fn blocks_limit_where_a_break_sits_and_how_far_they_fan_out() {
    let gated = if_step(when("builtin", "today", "is"), json!([stop()]), json!([]));
    let stray = "stop: Put this inside a loop or repeat — there's nothing here for it to stop.";
    let shared = "stop: A break can't leave a concurrent repeat — its siblings are still running.";
    check(json!({
        "a break outside any loop": [[stop()], stray],
        "a retry is not a loop": [[retry(2, json!([stop()]))], stray],
        "a break in an if inside a loop": [[a_loop(5, json!([gated]))]],
        "a break in a repeat": [[list_prs(), repeat("rep", json!([stop()]))]],
        "a break in a repeat of 1": [[list_prs(), concurrent("rep", 1, json!([stop()]))]],
        "a break in a concurrent repeat": [[list_prs(), concurrent("rep", 2, json!([stop()]))], shared],
        "a break in a parallel branch": [[parallel(2, stop())], shared]
    }));
    let fan_out = |outer: u32, branches: u32, inner: u32| {
        let inner = concurrent("inner", inner, json!([]));
        json!([
            list_prs(),
            concurrent("rep", outer, json!([parallel(branches, inner)]))
        ])
    };
    let over = |step: &str, noun: &str, chats: u32| {
        format!(
            "{step}: This {noun} is nested inside another concurrent repeat or parallel block — together \
             they could open {chats} sessions at once. Keep the product at or under 32."
        )
    };
    check(json!({
        "2 x 4 x 4 chats": [fan_out(2, 4, 4)],
        "2 x 4 x 5 chats": [fan_out(2, 4, 5), over("inner", "repeat", 40)],
        "11 x 3 chats": [fan_out(11, 3, 1), over("split", "parallel block", 33)]
    }));
}

#[test]
fn a_token_resolves_only_where_its_step_is_in_scope() {
    let form = json!({"id": "form", "kind": "ask_me", "title": "Check-in", "fields": [
        {"key": "mood", "type": "choice", "label": "Mood", "options": ["up", "down"]}
    ]});
    let agent = |id: &str| json!({"id": id, "kind": "ask_agent", "prompt": ["go"]});
    let reader = |step: &str, output: &str| notify("n", token(step, output));
    let gate = |comparator: &str| if_step(when("prs", "prs", comparator), json!([]), json!([]));
    let mut nested = if_step(when("form", "mood", "is"), json!([]), json!([]));
    nested["id"] = json!("gate-2");
    let otherwise = json!([nested, agent("a2")]);
    let branched = if_step(when("form", "mood", "is"), json!([agent("a1")]), otherwise);
    let lines = json!({"id": "cmd", "kind": "run_action", "actionId": "run_command", "params": {},
        "outputAs": "lines"});
    check(json!({
        "a later step": [
            [reader("form", "mood"), form],
            "n: This step uses \"Mood\" from \"Check-in\", which comes later — move that step above this one."
        ],
        "a missing step": [
            [reader("ghost", "result")],
            "n: This step uses a value that no longer exists — pick a new one."
        ],
        "the current item outside a repeat": [
            [reader("current", "item")],
            "n: The \"Current item\" value only exists inside a Repeat block."
        ],
        "the outer item in a nested repeat":
            [[list_prs(), repeat("out", json!([repeat("in", json!([reader("current", "outer_item")]))]))]],
        "a repeat body's output after the block": [
            [
                list_prs(),
                repeat("rep", json!([notify("in", token("current", "item")), agent("agent")])),
                reader("agent", "result")
            ],
            "n: This step uses \"Result\" from \"Ask agent\", which isn't available here."
        ],
        "an if branch's output after the block, and a second if in otherwise": [
            [form, branched, reader("a1", "result")]
        ],
        "a repeat over text": [
            [agent("agent"), repeat_over("agent", "result")],
            "rep: \"Result\" isn't a list — pick a value that produces a list to repeat over."
        ],
        "a repeat over a command's lines": [[lines, repeat_over("cmd", "output")]],
        "a text comparator on a list": [
            [list_prs(), gate("starts_with")],
            "gate: \"starts_with\" doesn't work on a list value — pick a different comparator."
        ],
        "a list comparator on a list": [[list_prs(), gate("not_empty")]]
    }));
}

/// Message for message the same as packages/types/src/automation-domain/validate.ts.
#[test]
fn a_named_value_needs_a_free_name_and_resolves_in_its_region() {
    for name in ["release notes", "2nd", "notes-2", "Notes"] {
        let message = "v: Use lowercase letters, numbers and underscores for a value name, \
                       starting with a letter.";
        assert_eq!(
            issues(&json!([set_variable("v", name)])),
            [message],
            "{name}"
        );
    }
    let taken = |id: &str, name: &str| {
        format!(
            "{id}: Another value in this automation is already called ${name} — rename one of them."
        )
    };
    let undefined =
        |name: &str| format!("warning n: This step uses ${name}, but no earlier step defines it.");
    let body = |id: &str, name: &str| repeat(id, json!([set_variable(&format!("{id}-v"), name)]));
    let arm = |id: &str| json!([set_variable(id, "summary")]);
    check(json!({
        "a blank name": [[set_variable("v", "  ")], "v: Give this value a name."],
        "a name and a builtin used later, by name and by token": [[
            set_variable("v", "release_notes"),
            notify("n", json!("Ship $release_notes on $today")),
            notify("t", token("v", "value"))
        ]],
        // `cd $HOME && pnpm build` runs as written, so an undefined name must not block the save.
        "undefined names, each reported once": [
            [notify("n", json!("cd $HOME then $HOME and $other"))], undefined("HOME"), undefined("other")
        ],
        "$item outside the repeat that binds it": [
            [list_prs(), repeat("r", json!([notify("in", json!("Hi $item"))])), notify("n", json!("$item"))],
            undefined("item")
        ],
        "two steps claiming one name": [
            [set_variable("v1", "headline"), set_variable("v2", "headline")],
            taken("v1", "headline"), taken("v2", "headline")
        ],
        "both arms of an if, which leak into one region": [
            [if_step(when("builtin", "today", "is"), arm("v1"), arm("v2"))],
            taken("v1", "summary"), taken("v2", "summary")
        ],
        "two repeat bodies, each its own region": [
            [list_prs(), body("r1", "greeting"), body("r2", "greeting")]
        ],
        "a name the enclosing region claims": [
            [set_variable("v", "people"), list_prs(), body("r1", "people")], taken("r1-v", "people")
        ]
    }));
}
