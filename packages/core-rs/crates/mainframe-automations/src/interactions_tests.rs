//! ask_me pause (pending interaction + event + notification) and
//! respond (validate → one-transaction claim → advance).

use std::sync::{Arc, Mutex};

use mainframe_types::BoxFuture;
use serde_json::{Map, Value, json};

use crate::domain::{
    AskAgentStep, AskMeStep, AutomationFormField, FormFieldType, NotifyStep, RunActionStep,
    ShowWhen, Step,
};
use crate::engine::agent_test_support::wait_for_run;
use crate::engine::test_support::{
    FakePorts, completed, definition, empty_outputs, harness, manual, notify_step, text, token_ref,
};
use crate::engine::{Interpreter, StepOutcome, VerbContext, VerbPorts};
use crate::interactions::{AskMeVerb, InteractionError, InteractionService, validate_form};
use crate::store::{InteractionStatus, RunStatus, StepStatus};
use crate::testkit::FakeNotifier;

struct AskMeWiredPorts {
    ask_me: Arc<AskMeVerb>,
    fallback: FakePorts,
}

impl VerbPorts for AskMeWiredPorts {
    fn ask_agent<'a>(
        &'a self,
        step: &'a AskAgentStep,
        ctx: VerbContext<'a>,
    ) -> BoxFuture<'a, StepOutcome> {
        self.fallback.ask_agent(step, ctx)
    }

    fn ask_me<'a>(
        &'a self,
        step: &'a AskMeStep,
        ctx: VerbContext<'a>,
    ) -> BoxFuture<'a, StepOutcome> {
        let verb = self.ask_me.clone();
        Box::pin(async move { verb.execute(step, ctx).await })
    }

    fn run_action<'a>(
        &'a self,
        step: &'a RunActionStep,
        ctx: VerbContext<'a>,
    ) -> BoxFuture<'a, StepOutcome> {
        self.fallback.run_action(step, ctx)
    }

    fn notify<'a>(
        &'a self,
        step: &'a NotifyStep,
        ctx: VerbContext<'a>,
    ) -> BoxFuture<'a, StepOutcome> {
        self.fallback.notify(step, ctx)
    }
}

struct Rig {
    h: crate::engine::test_support::Harness,
    notifier: Arc<FakeNotifier>,
    engine: Arc<Interpreter>,
    service: InteractionService,
}

async fn rig_with(fallback: FakePorts, notifier_fails: bool) -> Rig {
    let h = harness().await;
    let notifier = Arc::new(if notifier_fails {
        FakeNotifier::failing()
    } else {
        FakeNotifier::default()
    });
    let ask_me = AskMeVerb::new(
        h.interactions.clone(),
        h.store.clone(),
        crate::store::AutomationStore::new(h.db.clone()),
        h.sink.clone(),
        notifier.clone(),
    );
    let ports = AskMeWiredPorts {
        ask_me: Arc::new(ask_me),
        fallback,
    };
    let engine = Arc::new(Interpreter::new(h.deps(ports)));
    let service = InteractionService::new(h.interactions.clone(), engine.clone(), h.sink.clone());
    Rig {
        h,
        notifier,
        engine,
        service,
    }
}

fn field(key: &str, field_type: FormFieldType) -> AutomationFormField {
    AutomationFormField {
        key: key.to_string(),
        field_type,
        label: None,
        options: None,
        required: None,
        show_when: None,
    }
}

fn form_fields() -> Vec<AutomationFormField> {
    vec![
        AutomationFormField {
            options: Some(vec!["great".to_string(), "bad".to_string()]),
            required: Some(true),
            ..field("mood", FormFieldType::Choice)
        },
        AutomationFormField {
            required: Some(true),
            ..field("sleep", FormFieldType::Number)
        },
        field("extra", FormFieldType::Text),
        AutomationFormField {
            required: Some(false),
            ..field("note", FormFieldType::Text)
        },
    ]
}

fn ask_me_def(fields: Vec<AutomationFormField>) -> Vec<Step> {
    vec![Step::AskMe(AskMeStep {
        id: "form-1".to_string(),
        keep_going: false,
        title: "Log your day".to_string(),
        fields,
        output_name: None,
    })]
}

fn payload(entries: &[(&str, Value)]) -> Map<String, Value> {
    entries
        .iter()
        .map(|(k, v)| (k.to_string(), v.clone()))
        .collect()
}

#[tokio::test]
async fn ask_me_parks_with_a_pending_interaction_event_and_notification() {
    let rig = rig_with(FakePorts::default(), false).await;
    let run = rig
        .engine
        .start_run(
            &rig.h.automation_id,
            definition(ask_me_def(form_fields())),
            manual(),
            None,
        )
        .await
        .unwrap();
    rig.engine.advance(&run.id).await.unwrap();

    let parked = rig.h.store.get_run(&run.id).await.unwrap().unwrap();
    assert_eq!(parked.status, RunStatus::Waiting);
    let entry = &parked.checkpoint.steps["form-1"];
    assert_eq!(entry.status, StepStatus::Waiting);

    let pending = rig.h.interactions.list_pending().await.unwrap();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].run_id, run.id);
    assert_eq!(pending[0].step_ref, "form-1");
    assert_eq!(pending[0].title, "Log your day");
    assert_eq!(pending[0].fields, form_fields());
    assert_eq!(
        entry.interaction_id.as_deref(),
        Some(pending[0].id.as_str())
    );

    // Wire event: automation.interaction.created carries the summary.
    let created = rig.h.sink.interactions_created();
    assert_eq!(created.len(), 1);
    assert_eq!(created[0].id, pending[0].id);
    assert_eq!(created[0].status, InteractionStatus::Pending);

    // Best-effort notification: automation name + form title.
    {
        let notifications = rig.notifier.sent.lock().unwrap();
        assert_eq!(notifications.len(), 1);
        assert_eq!(notifications[0].title, "A");
        assert_eq!(notifications[0].body, "Log your day");
        assert_eq!(notifications[0].links.run_id, run.id);
    }

    // A second advance never duplicates the pending interaction.
    rig.engine.advance(&run.id).await.unwrap();
    assert_eq!(rig.h.interactions.list_pending().await.unwrap().len(), 1);
}

#[tokio::test]
async fn a_failing_notifier_does_not_fail_the_pause() {
    let rig = rig_with(FakePorts::default(), true).await;
    let run = rig
        .engine
        .start_run(
            &rig.h.automation_id,
            definition(ask_me_def(form_fields())),
            manual(),
            None,
        )
        .await
        .unwrap();
    rig.engine.advance(&run.id).await.unwrap();

    assert_eq!(
        rig.h.store.get_run(&run.id).await.unwrap().unwrap().status,
        RunStatus::Waiting
    );
    assert_eq!(rig.notifier.sent.lock().unwrap().len(), 1);
}

mod responses;

// --- validate_form unit coverage -----------------------------------------

#[test]
fn only_explicitly_required_questions_block_a_skipped_answer() {
    let errors = validate_form(&form_fields(), &Map::new());
    assert_eq!(
        errors,
        vec![
            "missing required field 'mood'".to_string(),
            "missing required field 'sleep'".to_string(),
        ]
    );
}

#[test]
fn show_when_hides_a_field_from_validation() {
    let fields = vec![
        AutomationFormField {
            options: Some(vec!["create new".to_string(), "skip".to_string()]),
            ..field("action", FormFieldType::Choice)
        },
        AutomationFormField {
            show_when: Some(ShowWhen {
                key: "action".to_string(),
                equals: "create new".to_string(),
            }),
            required: Some(true),
            ..field("title", FormFieldType::Text)
        },
    ];
    let hidden = validate_form(&fields, &payload(&[("action", json!("skip"))]));
    assert!(hidden.is_empty());

    let visible = validate_form(&fields, &payload(&[("action", json!("create new"))]));
    assert_eq!(visible, vec!["missing required field 'title'".to_string()]);
}

#[test]
fn multi_fields_validate_arrays_and_option_membership() {
    let fields = vec![AutomationFormField {
        options: Some(vec!["a".to_string(), "b".to_string()]),
        ..field("tags", FormFieldType::Multi)
    }];
    assert_eq!(
        validate_form(&fields, &payload(&[("tags", json!("a"))])),
        vec!["'tags' must be an array".to_string()]
    );
    assert_eq!(
        validate_form(&fields, &payload(&[("tags", json!(["a", "c"]))])),
        vec!["'tags' contains invalid values: [\"c\"]".to_string()]
    );
    assert!(validate_form(&fields, &payload(&[("tags", json!(["a", "b"]))])).is_empty());
}

#[test]
fn textarea_and_text_require_strings() {
    let fields = vec![field("essay", FormFieldType::Textarea)];
    assert_eq!(
        validate_form(&fields, &payload(&[("essay", json!(4))])),
        vec!["'essay' must be a string".to_string()]
    );
}
