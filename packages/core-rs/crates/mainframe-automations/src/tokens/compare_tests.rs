//! Comparator matrix. Unset tokens are false, never an error; scalar comparators reject array
//! operands/values outright (a joined-string coincidence must not match).

use std::sync::Arc;

use serde_json::Number;

use crate::domain::{
    Comparator, ConditionMatch, ConditionRow, ConditionValue, ScalarValue, TokenRef,
};
use crate::testkit::FakeClock;

use super::compare::evaluate;
use super::scope::Scope;
use super::value::TokenValue;

fn scope_with(bindings: &[(&str, &str, TokenValue)]) -> Scope<'static> {
    let mut scope = Scope::root(Arc::new(
        FakeClock::at("2026-07-12T21:30:00+02:00").unwrap(),
    ));
    for (step, output, value) in bindings {
        scope.bind(step, output, value.clone());
    }
    scope
}

fn cond(
    step: &str,
    output: &str,
    comparator: Comparator,
    value: Option<ConditionValue>,
) -> ConditionRow {
    ConditionRow {
        token: TokenRef {
            step_id: step.to_string(),
            output: output.to_string(),
            field: None,
        },
        comparator,
        value,
    }
}

fn text_value(s: &str) -> Option<ConditionValue> {
    Some(ConditionValue::Text(s.to_string()))
}

fn number_value(n: f64) -> Option<ConditionValue> {
    Some(ConditionValue::Number(Number::from_f64(n).unwrap()))
}

fn list_value(items: &[&str]) -> Option<ConditionValue> {
    Some(ConditionValue::List(
        items
            .iter()
            .map(|s| ScalarValue::Text(s.to_string()))
            .collect(),
    ))
}

fn eval_one(scope: &Scope<'_>, row: ConditionRow) -> bool {
    evaluate(&[row], ConditionMatch::All, scope)
}

#[test]
fn text_is_is_not_starts_with() {
    let scope = scope_with(&[("f", "action", TokenValue::Text("create new".to_string()))]);
    assert!(eval_one(
        &scope,
        cond("f", "action", Comparator::Is, text_value("create new"))
    ));
    assert!(!eval_one(
        &scope,
        cond("f", "action", Comparator::Is, text_value("update"))
    ));
    assert!(eval_one(
        &scope,
        cond("f", "action", Comparator::IsNot, text_value("update"))
    ));
    assert!(eval_one(
        &scope,
        cond("f", "action", Comparator::StartsWith, text_value("create"))
    ));
    assert!(!eval_one(
        &scope,
        cond("f", "action", Comparator::StartsWith, text_value("new"))
    ));
}

#[test]
fn contains_is_polymorphic() {
    let scope = scope_with(&[
        (
            "log",
            "output",
            TokenValue::Text("build passed cleanly".to_string()),
        ),
        (
            "cmd",
            "lines",
            TokenValue::List(vec![
                TokenValue::Text("alpha".to_string()),
                TokenValue::Number(3.0),
            ]),
        ),
    ]);
    // Text — substring.
    assert!(eval_one(
        &scope,
        cond("log", "output", Comparator::Contains, text_value("passed"))
    ));
    assert!(!eval_one(
        &scope,
        cond("log", "output", Comparator::Contains, text_value("failed"))
    ));
    // List — membership by stringified equality (number 3 matches "3").
    assert!(eval_one(
        &scope,
        cond("cmd", "lines", Comparator::Contains, text_value("alpha"))
    ));
    assert!(eval_one(
        &scope,
        cond("cmd", "lines", Comparator::Contains, text_value("3"))
    ));
    assert!(!eval_one(
        &scope,
        cond("cmd", "lines", Comparator::Contains, text_value("alp"))
    ));
}

#[test]
fn numbers_coerce_numeric_strings() {
    let scope = scope_with(&[
        ("run", "exitCode", TokenValue::Number(5.0)),
        ("form", "count", TokenValue::Text("5".to_string())),
        ("junk", "word", TokenValue::Text("abc".to_string())),
    ]);
    assert!(eval_one(
        &scope,
        cond("form", "count", Comparator::Eq, number_value(5.0))
    ));
    assert!(eval_one(
        &scope,
        cond("run", "exitCode", Comparator::Eq, text_value("5"))
    ));
    assert!(eval_one(
        &scope,
        cond("run", "exitCode", Comparator::Lt, text_value("10"))
    ));
    assert!(eval_one(
        &scope,
        cond("run", "exitCode", Comparator::Gt, number_value(4.5))
    ));
    assert!(!eval_one(
        &scope,
        cond("junk", "word", Comparator::Eq, number_value(0.0))
    ));
    assert!(!eval_one(
        &scope,
        cond("junk", "word", Comparator::Lt, number_value(1e9))
    ));
}

#[test]
fn list_and_text_emptiness() {
    use Comparator::{IsEmpty, NotEmpty};
    let full = TokenValue::List(vec![TokenValue::Text("pr".to_string())]);
    for (value, comparator, expected) in [
        (TokenValue::List(vec![]), IsEmpty, true),
        (TokenValue::List(vec![]), NotEmpty, false),
        (full, NotEmpty, true),
        (TokenValue::Text(String::new()), IsEmpty, true),
    ] {
        let scope = scope_with(&[("s", "v", value.clone())]);
        let row = cond("s", "v", comparator, None);
        assert_eq!(eval_one(&scope, row), expected, "{value:?} {comparator:?}");
    }
}

/// The clock sits at UTC+2, 2026-07-12.
#[test]
fn dates_order_by_the_instant_they_name() {
    for (operand, earlier, later) in [
        ("2026-07-12", "2026-07-11", "2026-07-13"),
        ("2026-07-12", "2026-07-11 23:59", "2026-07-12 00:01"),
        (
            "2026-07-12T10:00:00+02:00",
            "2026-07-12 09:59",
            "2026-07-12T08:01:00Z",
        ),
        ("2026-07-12", "2026-07-11T21:59:59Z", "2026-07-11T22:00:01Z"),
    ] {
        let scope = scope_with(&[("s", "v", TokenValue::Text(operand.to_string()))]);
        for (value, before, after) in [(earlier, false, true), (later, true, false)] {
            let is = |comparator| eval_one(&scope, cond("s", "v", comparator, text_value(value)));
            assert_eq!(is(Comparator::Lt), before, "{operand} < {value}");
            assert_eq!(is(Comparator::Gt), after, "{operand} > {value}");
        }
    }
    let scope = scope_with(&[("s", "v", TokenValue::Text("2026-07-12".to_string()))]);
    let unordered = cond("s", "v", Comparator::Gt, text_value("soon"));
    assert!(!eval_one(&scope, unordered));
}

#[test]
fn is_one_of_tests_the_operand_against_an_array_value() {
    let word = |s: &str| TokenValue::Text(s.to_string());
    for (operand, value, expected) in [
        (word("xs"), list_value(&["xs", "s"]), true),
        (word("m"), list_value(&["xs", "s"]), false),
        // A number matches its text form.
        (TokenValue::Number(2.0), list_value(&["1", "2"]), true),
        (word("xs"), text_value("xs"), false),
    ] {
        let scope = scope_with(&[("s", "v", operand.clone())]);
        let row = cond("s", "v", Comparator::IsOneOf, value);
        assert_eq!(eval_one(&scope, row), expected, "{operand:?}");
    }
}

#[test]
fn scalar_comparators_return_false_for_array_operands_and_values() {
    let scope = scope_with(&[
        (
            "list",
            "items",
            TokenValue::List(vec![TokenValue::Text("a".to_string())]),
        ),
        ("plain", "word", TokenValue::Text("a".to_string())),
    ]);
    for comparator in [
        Comparator::Is,
        Comparator::IsNot,
        Comparator::StartsWith,
        Comparator::Eq,
        Comparator::Lt,
        Comparator::Gt,
    ] {
        // Array operand: even a would-be-true comparison is false.
        assert!(
            !eval_one(&scope, cond("list", "items", comparator, text_value("a"))),
            "{comparator:?} must reject an array operand"
        );
        // Array value against a scalar operand: same.
        assert!(
            !eval_one(
                &scope,
                cond("plain", "word", comparator, list_value(&["a"]))
            ),
            "{comparator:?} must reject an array value"
        );
    }
}

#[test]
fn unset_tokens_are_false_never_an_error() {
    let scope = scope_with(&[]);
    // Even is_not / is_empty — a null operand short-circuits to false.
    assert!(!eval_one(
        &scope,
        cond("ghost", "result", Comparator::IsNot, text_value("x"))
    ));
    assert!(!eval_one(
        &scope,
        cond("ghost", "result", Comparator::IsEmpty, None)
    ));
    assert!(!eval_one(
        &scope,
        cond("ghost", "result", Comparator::IsOneOf, list_value(&["x"]))
    ));
}

#[test]
fn all_and_any_match_modes() {
    let scope = scope_with(&[("f", "a", TokenValue::Text("yes".to_string()))]);
    let hit = || cond("f", "a", Comparator::Is, text_value("yes"));
    let miss = || cond("f", "a", Comparator::Is, text_value("no"));

    assert!(evaluate(&[hit(), hit()], ConditionMatch::All, &scope));
    assert!(!evaluate(&[hit(), miss()], ConditionMatch::All, &scope));
    assert!(evaluate(&[miss(), hit()], ConditionMatch::Any, &scope));
    assert!(!evaluate(&[miss(), miss()], ConditionMatch::Any, &scope));
    // Vacuous truth: an empty `all` holds, an empty `any` does not.
    assert!(evaluate(&[], ConditionMatch::All, &scope));
    assert!(!evaluate(&[], ConditionMatch::Any, &scope));
}
