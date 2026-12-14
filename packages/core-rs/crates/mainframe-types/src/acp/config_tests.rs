use serde_json::json;

use super::*;

#[test]
fn options_serialize_in_the_schema_shape() {
    let options = vec![
        SessionConfigOption {
            config_id: "model".into(),
            name: "Model".into(),
            description: None,
            category: Some("model".into()),
            kind: ConfigKind::Select {
                current_value: "fixture-a".into(),
                options: SelectOptions::Flat(vec![SelectValue {
                    value: "fixture-a".into(),
                    name: "Fixture A".into(),
                    description: None,
                    meta: None,
                }]),
            },
            meta: None,
        },
        SessionConfigOption {
            config_id: "fast".into(),
            name: "Fast".into(),
            description: None,
            category: Some("speed".into()),
            kind: ConfigKind::Boolean {
                current_value: true,
            },
            meta: None,
        },
    ];
    assert_eq!(
        config_options_value(&options),
        json!({ "configOptions": [
            { "configId": "model", "name": "Model", "category": "model", "type": "select",
              "currentValue": "fixture-a", "options": [{ "value": "fixture-a", "name": "Fixture A" }] },
            { "configId": "fast", "name": "Fast", "category": "speed", "type": "boolean", "currentValue": true },
        ] })
    );
    let back: Vec<SessionConfigOption> =
        serde_json::from_value(config_options_value(&options)["configOptions"].clone()).unwrap();
    assert_eq!(back, options);
}

#[test]
fn set_requests_parse_or_name_the_problem() {
    let cases = [
        (
            "an id value",
            json!({ "sessionId": "s", "configId": "model", "type": "id", "value": "a" }),
            Ok(ConfigValue::Id("a".into())),
        ),
        (
            "a boolean value",
            json!({ "sessionId": "s", "configId": "fast", "type": "boolean", "value": false }),
            Ok(ConfigValue::Boolean(false)),
        ),
        (
            "a boolean typed as id",
            json!({ "sessionId": "s", "configId": "fast", "type": "id", "value": true }),
            Err("value does not match type id".to_string()),
        ),
        (
            "a future value type",
            json!({ "sessionId": "s", "configId": "fast", "type": "_x.dev/range", "value": 3 }),
            Err("unsupported value type _x.dev/range".to_string()),
        ),
        (
            "no configId",
            json!({ "sessionId": "s", "type": "id", "value": "a" }),
            Err("configId must be a string".to_string()),
        ),
    ];
    for (name, params, expected) in cases {
        let parsed = SetConfigOptionRequest::parse(Some(&params))
            .map(|request| request.value)
            .map_err(|error| error.to_string());
        assert_eq!(parsed, expected, "{name}");
    }
}
