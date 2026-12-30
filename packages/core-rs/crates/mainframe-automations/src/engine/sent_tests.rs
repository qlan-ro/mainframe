//! Values that are put together from parts, and a keychain that cannot be read.

use std::sync::Arc;

use mainframe_types::automation::{
    AutomationMissingValue as MissingValue, AutomationSentPart as SentPart,
};

use super::masked_parts;
use crate::actions::{ActionRegistry, register_all_actions};
use crate::credentials::{
    CredentialError, CredentialStore, Credentials, RefreshingCredentialStore, SecretMask,
};
use crate::domain::Step;
use crate::engine::run_action_verb::RunActionVerb;
use crate::engine::test_support::{
    definition, fake_clock, harness, manual, run_action_step, text, token,
};
use crate::engine::{BoxFuture, StepOutcome, VerbContext};
use crate::store::{AutomationStore, StepKind, StepStatus, StepTransition};
use crate::testkit::{AnyFile, FixedProjects};
use crate::tokens::{NameMap, Scope, TokenValue};

fn parts(chips: Vec<crate::domain::ChipPart>) -> Vec<SentPart> {
    let mut scope = Scope::root(fake_clock());
    scope.bind("s1", "half", TokenValue::Text("-half".into()));
    let mask = SecretMask::new([&Credentials::token("first-half".into())]);
    masked_parts(&chips, &scope, &NameMap::new(), &mask)
}

fn empty(name: &str) -> SentPart {
    SentPart::Empty {
        empty: MissingValue {
            step_id: "s1".into(),
            name: name.into(),
        },
    }
}

#[test]
fn a_token_put_together_from_parts_is_masked_around_a_missing_value() {
    let gone = token("s1", "gone", None);
    let half = token("s1", "half", None);
    let shown = parts(vec![
        gone.clone(),
        text("a first"),
        gone.clone(),
        half,
        text(" b"),
        gone,
    ]);
    let mask = |after: &str| SentPart::Text(format!("{after}••••••"));
    let expected = vec![
        empty("gone"),
        mask("a "),
        empty("gone"),
        SentPart::Text(" b".into()),
        empty("gone"),
    ];
    assert_eq!(shown, expected);
}

#[test]
fn a_long_field_is_cut() {
    let shown = parts(vec![text(&"é".repeat(20 * 1024))]);
    let [SentPart::Text(shown)] = shown.as_slice() else {
        panic!("one text expected, got {} parts", shown.len());
    };
    assert_eq!(shown.len(), 16 * 1024 + '…'.len_utf8());
    assert!(shown.ends_with('…'));
}

/// Holds the step's own token, and one more that the keychain doesn't give out.
pub(crate) struct HalfLocked;

impl CredentialStore for HalfLocked {
    fn get<'a>(
        &'a self,
        label: &'a str,
    ) -> BoxFuture<'a, Result<Option<Credentials>, CredentialError>> {
        Box::pin(async move {
            match label {
                "own" => Ok(Some(Credentials::token("own-token".into()))),
                _ => Err(CredentialError::Locked),
            }
        })
    }

    fn set<'a>(
        &'a self,
        _label: &'a str,
        _creds: Credentials,
    ) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async { Ok(()) })
    }

    fn renew<'a>(
        &'a self,
        _label: &'a str,
        _previous: &'a Credentials,
        _creds: Credentials,
    ) -> BoxFuture<'a, Result<bool, CredentialError>> {
        Box::pin(async { Ok(false) })
    }

    fn delete<'a>(&'a self, _label: &'a str) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async { Ok(()) })
    }

    fn labels(&self) -> BoxFuture<'_, Vec<String>> {
        Box::pin(async { vec!["own".into(), "other".into()] })
    }
}

#[tokio::test]
async fn nothing_is_kept_while_a_stored_token_cannot_be_read() {
    let h = harness().await;
    let run = h
        .store
        .create_run(&h.automation_id, definition(vec![]), manual(), None);
    let run = run.await.unwrap().id;
    let mark = h.store.patch_checkpoint(&run, |cp| {
        let running = StepTransition {
            status: StepStatus::Running,
            outputs: None,
            error: None,
            wake_at: None,
        };
        cp.set_step("act", "act", StepKind::RunAction, running);
    });
    mark.await.unwrap();
    let mut registry = ActionRegistry::new();
    register_all_actions(&mut registry).unwrap();
    let verb = RunActionVerb::new(
        Arc::new(registry),
        Arc::new(RefreshingCredentialStore::new(
            Arc::new(HalfLocked),
            fake_clock(),
        )),
        Arc::new(FixedProjects("/tmp".into())),
        Arc::new(AnyFile),
        h.store.clone(),
        AutomationStore::new(h.db.clone()),
    );
    let Step::RunAction(mut step) = run_action_step("act", "http.request", false) else {
        unreachable!("run_action_step builds a RunAction")
    };
    step.credential = Some("own".into());
    step.params
        .insert("url".into(), vec![text("nowhere://own-token/")]);
    let ctx = VerbContext {
        run_id: &run,
        step_ref: "act",
        scope: &Scope::root(fake_clock()),
        names: &NameMap::new(),
    };
    let StepOutcome::Failed { error } = verb.execute(&step, ctx).await else {
        panic!("a request to nowhere cannot work");
    };
    assert!(error.contains("nowhere://••••••/"), "{error}");
    let stored = h.store.get_run(&run).await.unwrap().unwrap().checkpoint;
    assert!(stored.steps["act"].sent.is_empty());
}
