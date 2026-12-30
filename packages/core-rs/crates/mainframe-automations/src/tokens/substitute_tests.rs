//! Literal substitution: unset → '', numbers without a spurious `.0`, lists
//! newline-joined, records via `field` dot-paths, builtins from the injected
//! Clock.

use std::collections::BTreeMap;
use std::sync::Arc;

use crate::domain::{ChipPart, TokenRef};
use crate::ports::Clock;
use crate::testkit::FakeClock;

use super::scope::Scope;
use super::value::TokenValue;
use super::variables::NameMap;

/// These cases predate `$name`; an empty namespace keeps them token-only.
fn render(parts: &[ChipPart], scope: &Scope<'_>) -> String {
    super::substitute::render(parts, scope, &NameMap::new())
}

fn fixed_clock() -> Arc<dyn Clock> {
    // Local time 21:30 at UTC+2 on 2026-07-12 → 19:30 UTC.
    Arc::new(FakeClock::at("2026-07-12T21:30:00+02:00").unwrap())
}

fn root() -> Scope<'static> {
    Scope::root(fixed_clock())
}

fn token(step_id: &str, output: &str) -> ChipPart {
    ChipPart::Token {
        token: TokenRef {
            step_id: step_id.to_string(),
            output: output.to_string(),
            field: None,
        },
    }
}

fn token_field(step_id: &str, output: &str, field: &str) -> ChipPart {
    ChipPart::Token {
        token: TokenRef {
            step_id: step_id.to_string(),
            output: output.to_string(),
            field: Some(field.to_string()),
        },
    }
}

fn record(entries: &[(&str, TokenValue)]) -> TokenValue {
    TokenValue::Record(
        entries
            .iter()
            .map(|(k, v)| (k.to_string(), v.clone()))
            .collect::<BTreeMap<_, _>>(),
    )
}

#[test]
fn integers_render_without_a_trailing_point_zero() {
    let mut scope = root();
    scope.bind("count", "exitCode", TokenValue::Number(5.0));
    scope.bind("ratio", "value", TokenValue::Number(2.5));
    assert_eq!(render(&[token("count", "exitCode")], &scope), "5");
    assert_eq!(render(&[token("ratio", "value")], &scope), "2.5");
}

#[test]
fn dot_paths_descend_records_and_list_indexes() {
    let mut scope = root();
    scope.bind(
        "gh",
        "prs",
        TokenValue::List(vec![record(&[(
            "author",
            record(&[("login", TokenValue::Text("doru".to_string()))]),
        )])]),
    );
    assert_eq!(
        render(&[token_field("gh", "prs", "0.author.login")], &scope),
        "doru"
    );
    // A miss anywhere along the path renders empty, never errors.
    assert_eq!(render(&[token_field("gh", "prs", "7.author")], &scope), "");
    assert_eq!(
        render(&[token_field("gh", "prs", "0.reviewer.login")], &scope),
        ""
    );
}

#[test]
fn builtins_come_from_the_injected_clock() {
    let scope = root();
    // `today` is the LOCAL date; `now` is the UTC instant, JS toISOString form.
    assert_eq!(render(&[token("builtin", "today")], &scope), "2026-07-12");
    assert_eq!(
        render(&[token("builtin", "now")], &scope),
        "2026-07-12T19:30:00.000Z"
    );
    assert_eq!(render(&[token("builtin", "tomorrow")], &scope), "");
}

#[test]
fn repeat_iterations_are_isolated_from_the_parent_scope() {
    let mut scope = root();
    scope.bind("outer", "result", TokenValue::Text("visible".to_string()));

    {
        let mut iteration = scope.child_iteration(TokenValue::Text("item-a".to_string()));
        // Inner steps see outer bindings…
        assert_eq!(render(&[token("outer", "result")], &iteration), "visible");
        // …and the innermost `current`.
        assert_eq!(render(&[token("current", "item")], &iteration), "item-a");
        iteration.bind("inner", "result", TokenValue::Text("secret".to_string()));
        assert_eq!(render(&[token("inner", "result")], &iteration), "secret");

        // Nested Repeat: the inner current shadows the outer one.
        let nested = iteration.child_iteration(TokenValue::Text("item-b".to_string()));
        assert_eq!(render(&[token("current", "item")], &nested), "item-b");
        assert_eq!(render(&[token("outer", "result")], &nested), "visible");
    }

    // After the block, the iteration's bindings and `current` are gone.
    assert_eq!(render(&[token("inner", "result")], &scope), "");
    assert_eq!(render(&[token("current", "item")], &scope), "");
}
