use super::{failure_reason, pause_reason};
use mainframe_types::adapter::SessionResult;

fn reads(rows: &[(&str, &str)]) {
    for (error, reason) in rows {
        assert_eq!(failure_reason(error), *reason, "{error}");
    }
}

#[test]
fn a_reason_keeps_the_plain_words_and_nothing_raw() {
    reads(&[
        ("Usage limit reached", "Usage limit reached"),
        (
            "Can't reach OpenAI.\n\nOpenAI: raw text",
            "Can't reach OpenAI.",
        ),
        (
            "TypeError: x is undefined\n    at run (a.js:1:2)",
            "TypeError: x is undefined",
        ),
        (
            r#"API Error: 529 {"type":"error","error":{}}"#,
            "API Error: 529",
        ),
        (
            r#"{"type":"error","error":{}}"#,
            "Session ended unexpectedly",
        ),
        (
            "Traceback (most recent call last):\n  File",
            "Session ended unexpectedly",
        ),
        ("", "Session ended unexpectedly"),
    ]);
    let long = failure_reason(&"word ".repeat(60));
    assert_eq!(long.chars().count(), 200);
}

#[test]
fn a_sentence_about_a_credential_stays_readable() {
    for sentence in [
        "ACME_API_KEY is not set",
        "Invalid API key",
        "Invalid API key \u{b7} Please run /login",
        "Your token has expired",
        "Your token has expired, please log in again.",
        "Wrong password, try again",
        "Invalid x-api-key",
        "AWS_ACCESS_KEY_ID isn\u{2019}t set",
        "API Error: 401 Invalid authentication credentials",
        "The API key/token was rejected!",
        "max_tokens: 4096 is too many",
        "prompt is too long: 213462 tokens > 200000 maximum",
        "Claude's response exceeded the 32000 output token maximum",
        "claude-opus-4-5-20251101 is not available",
        "connect ECONNREFUSED 127.0.0.1:8080",
        "exit_code=1 after 3 tries",
    ] {
        assert_eq!(failure_reason(sentence), sentence);
    }
}

#[test]
fn whatever_follows_the_name_of_a_credential_ends_the_line() {
    for value in [
        "!!!",
        "basic",
        "example-key",
        "mypassword",
        "'first second' third",
        "\"first second\" third",
        "is",
        "Bearer example",
        "\u{e9}\u{e9}",
    ] {
        for (before, shown) in [
            ("password=", "password=\u{2026}"),
            ("password = ", "password = \u{2026}"),
            ("Bad x-api-key: ", "Bad x-api-key: \u{2026}"),
            ("Bad x-api-key : ", "Bad x-api-key : \u{2026}"),
            ("Bad x-api-key :", "Bad x-api-key :\u{2026}"),
            ("Authorization: ", "Authorization: \u{2026}"),
            ("authorization:Basic ", "authorization:\u{2026}"),
            ("Cookie: ", "Cookie: \u{2026}"),
            ("privateKeyPem: ", "privateKeyPem: \u{2026}"),
            ("authHeader: ", "authHeader: \u{2026}"),
            ("tokenId: ", "tokenId: \u{2026}"),
            ("The token is: ", "The token is: \u{2026}"),
            (r#"Sent \"x-api-key\" : "#, r#"Sent \"x-api-key\" : …"#),
        ] {
            let error = format!("{before}{value} given");
            assert_eq!(failure_reason(&error), shown, "{error}");
        }
    }
}

#[test]
fn a_value_without_a_separator_ends_the_line_too() {
    reads(&[
        ("password !!! given", "password \u{2026}"),
        ("password!!! given", "password\u{2026}"),
        ("password(example) given", "password\u{2026}"),
        ("password mypassword given", "password \u{2026}"),
        ("password try-example given", "password \u{2026}"),
        ("password is example", "password is \u{2026}"),
        ("Bearer example given", "Bearer \u{2026}"),
        ("error 401 token example", "error 401 token \u{2026}"),
        ("max_tokens: example given", "max_tokens: \u{2026}"),
        ("max_tokens:example given", "max_tokens:\u{2026}"),
        ("pass\u{200b}word: example", "pass\u{2026}"),
        ("password1: example", "\u{2026}"),
        ("LOGIN=example given", "LOGIN=\u{2026}"),
    ]);
}

#[test]
fn a_secret_before_the_name_or_without_one_goes_by_its_shape() {
    reads(&[
        (
            "'first second' is a wrong password",
            "\u{2026} is a wrong password",
        ),
        (
            "hunter2 is not a valid password",
            "\u{2026} is not a valid password",
        ),
        (
            "me:example is not a valid token",
            "\u{2026} is not a valid token",
        ),
        (
            "Incorrect API key provided: sk-example.",
            "Incorrect API key provided: \u{2026}",
        ),
        ("Rejected sk-example", "Rejected \u{2026}"),
        ("Rejected dXNlcjpwdw== twice", "Rejected \u{2026}"),
        (
            "Failed: 9f86d081884c7d659a2feaa0c55ad015",
            "Failed: \u{2026}",
        ),
    ]);
    let unread = format!("Sent 'example' {}password", "word ".repeat(60));
    assert!(failure_reason(&unread).starts_with("Sent \u{2026} word"));
}

#[test]
fn an_address_loses_its_login_and_its_query() {
    reads(&[
        (
            "GET https://me:pw@api.example.com/v1?key=abc failed",
            "GET https://api.example.com/v1 failed",
        ),
        (
            "GET https://me:p/w?x@y@api.example.com/v1 failed",
            "GET https://\u{2026} failed",
        ),
        (
            "GET https://api.example.com/login?user=dev@example.com&password=example-key failed",
            "GET https://\u{2026} failed",
        ),
        (
            "GET https://api.example.com/login?user=dev@example-key failed",
            "GET https://\u{2026} failed",
        ),
        (
            "GET https://api.example.com/users/dev@example-key failed",
            "GET https://\u{2026} failed",
        ),
        (
            "GET https://api.example.com/v1?password=first second",
            "GET https://api.example.com/v1 \u{2026}",
        ),
        (
            "GET https://api.example.com/token/example failed",
            "GET https://api.example.com/\u{2026} failed",
        ),
        (
            "GET http://localhost:3000/v1 failed",
            "GET http://localhost:3000/v1 failed",
        ),
        (
            "postgres://me:first second@db",
            "postgres://\u{2026} second@db",
        ),
        ("me:pw@db.example.com refused", "\u{2026} refused"),
    ]);
}

#[test]
fn a_pause_reason_hides_credentials_too() {
    let data: SessionResult = serde_json::from_value(serde_json::json!({
        "result": "Rejected password: example given",
    }))
    .unwrap();
    assert_eq!(pause_reason(&data), "Rejected password: \u{2026}");
}

#[test]
fn a_huge_line_is_read_once() {
    let started = std::time::Instant::now();
    for part in [
        "a:",
        "a=",
        "a@",
        "token",
        "max_tokens",
        "https://",
        "'",
        "a ",
    ] {
        failure_reason(&part.repeat(200_000));
    }
    assert!(started.elapsed() < std::time::Duration::from_secs(10));
}
