use super::*;
use serde_json::json;

#[test]
fn expands_variables_defaults_and_tilde() {
    let set: HashMap<String, String> = [("PORT".to_string(), "3000".to_string())].into();
    let unset = HashMap::new();
    let cases = [
        (
            "set variable",
            json!({ "port": "${PORT}" }),
            &set,
            json!({ "port": "3000" }),
        ),
        (
            "set variable wins over default",
            json!({ "port": "${PORT:-8080}" }),
            &set,
            json!({ "port": "3000" }),
        ),
        (
            "default when unset",
            json!({ "port": "${PORT:-8080}" }),
            &unset,
            json!({ "port": "8080" }),
        ),
        (
            "several in one string",
            json!({ "url": "http://${HOST:-localhost}:${PORT:-3000}/api" }),
            &unset,
            json!({ "url": "http://localhost:3000/api" }),
        ),
        (
            "inside arrays",
            json!({ "args": ["--port", "${PORT:-3000}"] }),
            &unset,
            json!({ "args": ["--port", "3000"] }),
        ),
        (
            "empty default",
            json!({ "val": "${EMPTY:-}" }),
            &unset,
            json!({ "val": "" }),
        ),
        (
            "non-strings pass through",
            json!({ "port": 3000, "preview": true, "url": null }),
            &unset,
            json!({ "port": 3000, "preview": true, "url": null }),
        ),
    ];
    for (name, raw, env, expected) in cases {
        assert_eq!(expand_variables(&raw, env).unwrap(), expected, "{name}");
    }

    let result = expand_variables(&json!({ "dir": "~/data" }), &unset).unwrap();
    let dir = result["dir"].as_str().unwrap();
    assert!(
        dir.starts_with('/') && dir.ends_with("/data"),
        "tilde: {dir}"
    );

    let err = expand_variables(&json!({ "port": "${PORT}" }), &unset).unwrap_err();
    assert_eq!(
        err.to_string(),
        "Unresolved variable 'PORT' in launch.json. Set it in your environment or provide a default: ${PORT:-<value>}"
    );
}
