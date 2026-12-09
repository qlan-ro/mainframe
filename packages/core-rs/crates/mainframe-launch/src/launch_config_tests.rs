use super::*;
use serde_json::{Value, json};

fn single(config: Value) -> Value {
    json!({ "version": "1", "configurations": [config] })
}

fn invalid_configs() -> Vec<(String, Value, &'static str)> {
    let preview = json!({ "name": "a", "runtimeExecutable": "node", "preview": true });
    let mut cases = vec![
        (
            "every field invalid".to_string(),
            json!({ "configurations": [{
                "name": "",
                "runtimeExecutable": "npm; rm",
                "runtimeArgs": [],
                "port": "abc",
                "url": "nope",
                "env": { "1BAD": "x" }
            }] }),
            "version must be a string, name must be a non-empty string, \
             runtimeExecutable must be a safe executable name (no shell operators), \
             port must be a positive integer or null, url must be a valid URL, \
             env key must be letters, digits, or underscores",
        ),
        (
            "two previews".to_string(),
            json!({ "version": "1", "configurations": [preview.clone(), preview] }),
            "At most one configuration may have preview: true",
        ),
        (
            "no configurations".to_string(),
            json!({ "version": "1", "configurations": [] }),
            "At least one configuration is required",
        ),
        (
            "url without a scheme".to_string(),
            single(json!({ "name": "web", "runtimeExecutable": "node", "url": "localhost:3000" })),
            "url must be a valid URL",
        ),
    ];
    // A port that does not fit a u16 used to be truncated at spawn (70000 waited on 4464).
    for port in [
        json!(0),
        json!(-1),
        json!(70000),
        json!(3000.5),
        json!("0"),
        json!("70000"),
        json!("3000abc"),
    ] {
        cases.push((
            format!("port {port}"),
            single(json!({ "name": "test", "runtimeExecutable": "node", "port": port })),
            "port must be a positive integer or null",
        ));
    }
    cases
}

#[test]
fn rejects_invalid_configs_with_every_issue_in_check_order() {
    for (name, raw, expected) in invalid_configs() {
        let err = parse_launch_config(&raw, &HashMap::new()).unwrap_err();
        assert_eq!(err.to_string(), expected, "{name}");
    }
    assert_eq!(
        parse_launch_config(&json!([]), &HashMap::new()).unwrap_err(),
        LaunchConfigError::NotAnObject
    );
    assert_eq!(
        LaunchConfigError::NotAnObject.to_string(),
        "Expected object"
    );
}

#[test]
fn expands_variables_into_env_values_and_a_numeric_port() {
    let result = parse_launch_config(
        &single(json!({
            "name": "test",
            "runtimeExecutable": "node",
            "runtimeArgs": ["index.js"],
            "port": "${PORT:-3000}",
            "env": { "PORT": "${TEST_PORT:-9999}" },
        })),
        &HashMap::new(),
    )
    .unwrap();
    let config = &result.configurations[0];
    assert_eq!(config.port, Some(3000));
    let env = config.env.as_ref().unwrap();
    assert_eq!(env.get("PORT").map(String::as_str), Some("9999"));

    for (port, expected) in [(json!(" 5173 "), 5173), (json!(65535), 65535)] {
        let raw = single(json!({ "name": "test", "runtimeExecutable": "node", "port": port }));
        let parsed = parse_launch_config(&raw, &HashMap::new()).unwrap();
        assert_eq!(parsed.configurations[0].port, Some(expected), "port {port}");
    }
}
