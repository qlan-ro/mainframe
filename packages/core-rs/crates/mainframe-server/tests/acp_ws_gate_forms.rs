//! A question the agent asks reaches each client in the form it renders: a
//! form where the client advertised form elicitation, the question's choices
//! elsewhere. Whichever answers first settles it for both.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_types::adapter::ControlBehavior;
use serde_json::json;

use crate::gate_support::{
    Turn, answer, answers_for, choose, is_form, is_permission, is_withdrawal, question, quiet,
    running,
};
use crate::support::facade::read_until;

fn forms() -> serde_json::Value {
    json!({ "elicitation": { "form": {} } })
}

#[tokio::test]
async fn a_question_is_a_form_where_forms_render_and_its_choices_elsewhere() {
    let Turn {
        adapter,
        mut owner,
        mut peer,
        ..
    } = running(forms()).await;
    adapter.sink().on_permission(question("q-1"));
    let choices = read_until(&mut owner, is_permission).await;
    let form = read_until(&mut peer, is_form).await;

    assert_eq!(choices["id"], form["id"]);
    let offered: Vec<_> = choices["params"]["options"]
        .as_array()
        .unwrap()
        .iter()
        .map(|option| (option["name"].clone(), option["kind"].clone()))
        .collect();
    assert_eq!(
        offered,
        [
            (json!("A"), json!("allow_once")),
            (json!("B"), json!("allow_once")),
            (json!("Skip"), json!("reject_once")),
        ]
    );
    let params = &form["params"];
    assert_eq!(params["mode"], "form");
    assert_eq!(params["toolCallId"], "tool:toolu_q");
    assert_eq!(
        params["requestedSchema"]["properties"]["pick"]["oneOf"],
        json!([{ "const": "A", "title": "A" }, { "const": "B", "title": "B" }])
    );
}

#[tokio::test]
async fn each_answer_to_a_question_reaches_the_agent_once() {
    let Turn {
        adapter,
        mut owner,
        mut peer,
        ..
    } = running(forms()).await;
    let picked = Some(json!({ "pick": "B" }));
    let accepted = json!({ "action": "accept", "content": { "pick": "B" } });
    let rows = [
        ("a choice on the plain client", None, picked.clone()),
        ("the form accepted", Some(accepted), picked),
        (
            "the form declined",
            Some(json!({ "action": "decline" })),
            None,
        ),
        (
            "the form dismissed",
            Some(json!({ "action": "cancel" })),
            None,
        ),
    ];
    for (index, (case, form_result, answered)) in rows.into_iter().enumerate() {
        let id = format!("q-{index}");
        adapter.sink().on_permission(question(&id));
        let choices = read_until(&mut owner, is_permission).await;
        let form = read_until(&mut peer, is_form).await;
        let (answering, other, reply) = match form_result {
            Some(result) => (&mut peer, &mut owner, answer(&form, result)),
            None => (
                &mut owner,
                &mut peer,
                choose(&choices, |option| option["name"] == "B"),
            ),
        };
        answering.send_json(&reply).await;
        let withdrawn = read_until(other, is_withdrawal).await;
        assert_eq!(withdrawn["params"]["requestId"], form["id"], "{case}");
        quiet(answering).await;

        let got = answers_for(&adapter, &id);
        assert_eq!(got.len(), 1, "{case}: {got:?}");
        match answered {
            Some(answers) => {
                assert_eq!(got[0].behavior, ControlBehavior::Allow, "{case}");
                assert_eq!(got[0].updated_input.as_ref().unwrap()["answers"], answers);
            }
            None => assert_eq!(got[0].behavior, ControlBehavior::Deny, "{case}"),
        }
    }
}
