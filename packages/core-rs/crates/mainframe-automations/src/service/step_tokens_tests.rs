//! Saving or deleting an automation deletes the step tokens nothing names any more.

use serde_json::{Value, json};

use crate::domain::AutomationCreateInput;

use super::AutomationsEngine;
use super::service_tests::{ask_me_input, engine};

fn request(id: &str, credential: &str) -> Value {
    json!({"id": id, "kind": "run_action", "actionId": "http.request", "credential": credential,
        "params": {"method": ["GET"], "url": ["https://example.com"]}})
}

fn automation(steps: Vec<Value>) -> AutomationCreateInput {
    let steps = steps.into_iter().map(serde_json::from_value);
    let mut input = ask_me_input("Report");
    input.definition.steps = steps.collect::<Result<_, _>>().unwrap();
    input
}

async fn stored(engine: &AutomationsEngine) -> Vec<String> {
    let mut labels = engine.credential_labels().await;
    labels.sort();
    labels
}

#[tokio::test]
async fn a_step_token_goes_with_the_last_step_that_names_it() {
    let (engine, _sink, _dir) = engine().await;
    for label in ["step-a", "step-b", "step-shared", "notion"] {
        engine.set_credential(label, "secret".into()).await.unwrap();
    }
    let nested =
        json!({"id": "r", "kind": "retry", "maxAttempts": 2, "steps": [request("b", "step-b")]});
    let steps = vec![
        request("a", "step-a"),
        nested.clone(),
        request("s", "step-shared"),
        request("n", "notion"),
    ];
    let first = engine.create(automation(steps)).await.unwrap();
    let other = automation(vec![request("s", "step-shared")]);
    engine.create(other).await.unwrap();

    engine
        .update(&first.id, first.updated_at, automation(vec![nested]))
        .await
        .unwrap();
    assert_eq!(stored(&engine).await, ["notion", "step-b", "step-shared"]);

    engine.delete(&first.id, async |_| Ok(())).await.unwrap();
    assert_eq!(stored(&engine).await, ["notion", "step-shared"]);
}
