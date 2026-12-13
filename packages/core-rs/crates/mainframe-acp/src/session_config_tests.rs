use mainframe_types::acp::config::{ConfigKind, ConfigValue, SelectOptions, SessionConfigOption};
use mainframe_types::adapter::{AdapterModel, EffortLevel};
use mainframe_types::chat::ResolvedTuning;
use mainframe_types::model_choice::unlisted_model;
use mainframe_types::settings::{ExecutionMode, PermissionMode};
use serde_json::json;

use super::*;

fn fixture_model(id: &str, efforts: &[EffortLevel], fast: bool, ultracode: bool) -> AdapterModel {
    AdapterModel {
        label: format!("Label {id}"),
        supported_efforts: (!efforts.is_empty()).then(|| efforts.to_vec()),
        supports_fast: fast.then_some(true),
        supports_ultracode: ultracode.then_some(true),
        ..unlisted_model(id)
    }
}

fn catalog() -> Vec<AdapterModel> {
    use EffortLevel::{High, Low, Max, Medium, Xhigh};
    vec![
        fixture_model("fixture-swift", &[], false, false),
        fixture_model("fixture-steady", &[Low, Medium, High], true, false),
        fixture_model("fixture-deep", &[Low, Medium, High, Xhigh, Max], true, true),
    ]
}

fn tuning(effort: Option<EffortLevel>, ultracode: bool) -> ResolvedTuning {
    ResolvedTuning {
        effort,
        fast: false,
        ultracode,
        adaptive_thinking: false,
    }
}

fn inputs<'a>(
    models: &'a [AdapterModel],
    stored: Option<&'a str>,
    tuning: &'a ResolvedTuning,
) -> ConfigInputs<'a> {
    let running = stored.and_then(|id| models.iter().find(|m| m.id == id));
    ConfigInputs {
        adapter_name: "Fixture CLI",
        models,
        plan_mode_supported: true,
        auto_mode_supported: false,
        stored_model: stored,
        inherited_model: None,
        running,
        requested_mode: ExecutionMode::Default,
        effective_mode: None,
        plan_mode: false,
        tuning,
    }
}

fn option<'a>(options: &'a [SessionConfigOption], id: &str) -> Option<&'a SessionConfigOption> {
    options.iter().find(|o| o.config_id == id)
}

fn select_state(options: &[SessionConfigOption], id: &str) -> Option<(String, Vec<String>)> {
    match &option(options, id)?.kind {
        ConfigKind::Select {
            current_value,
            options,
        } => Some((
            current_value.clone(),
            options.values().iter().map(|v| v.value.clone()).collect(),
        )),
        ConfigKind::Boolean { .. } => None,
    }
}

fn ids_of(options: &[SessionConfigOption]) -> Vec<&str> {
    options.iter().map(|o| o.config_id.as_str()).collect()
}

#[test]
fn the_running_model_decides_which_efforts_and_features_exist() {
    let models = catalog();
    let deep = tuning(Some(EffortLevel::Xhigh), false);
    let steady = tuning(Some(EffortLevel::Medium), false);
    let swift = tuning(None, false);
    let rows = [
        (
            "deep",
            Some("fixture-deep"),
            &deep,
            vec!["model", "effort", "fast", "ultracode", "mode", "plan"],
        ),
        (
            "steady",
            Some("fixture-steady"),
            &steady,
            vec!["model", "effort", "fast", "mode", "plan"],
        ),
        (
            "swift",
            Some("fixture-swift"),
            &swift,
            vec!["model", "mode", "plan"],
        ),
    ];
    for (name, stored, tuning, expected) in rows {
        let options = build_options(&inputs(&models, stored, tuning));
        assert_eq!(ids_of(&options), expected, "{name}");
    }
    let options = build_options(&inputs(&models, Some("fixture-steady"), &steady));
    assert_eq!(
        select_state(&options, ids::EFFORT),
        Some((
            "medium".into(),
            vec!["low".into(), "medium".into(), "high".into()]
        )),
    );
    let swift_options = build_options(&inputs(&models, Some("fixture-swift"), &swift));
    let refused = resolve_choice(&swift_options, ids::EFFORT, &ConfigValue::Id("high".into()))
        .map_err(|error| error.to_string());
    assert_eq!(refused, Err("unknown configId effort".into()));
}

#[test]
fn effort_values_follow_ultracode_and_an_unknown_effort() {
    let models = catalog();
    let locked = tuning(Some(EffortLevel::Xhigh), true);
    let options = build_options(&inputs(&models, Some("fixture-deep"), &locked));
    assert_eq!(
        select_state(&options, ids::EFFORT),
        Some(("xhigh".into(), vec!["xhigh".into()]))
    );
    let stale = resolve_choice(&options, ids::EFFORT, &ConfigValue::Id("low".into()))
        .map_err(|error| error.to_string());
    assert_eq!(stale, Err("low is not a value of effort".into()));

    let unknown = tuning(None, false);
    let options = build_options(&inputs(&models, Some("fixture-steady"), &unknown));
    let (current, values) = select_state(&options, ids::EFFORT).unwrap();
    assert_eq!(
        (current.as_str(), values[0].as_str()),
        ("default", "default")
    );
    assert_eq!(
        resolve_choice(&options, ids::EFFORT, &ConfigValue::Id("default".into())),
        Ok(ConfigChoice::Effort(None)),
    );
}

#[test]
fn the_reported_mode_wins_and_names_the_requested_one() {
    let models = catalog();
    let t = tuning(None, false);
    let rows = [
        ("nothing reported", None, false, "default", false, None),
        (
            "cli reports auto-edits",
            Some(PermissionMode::AcceptEdits),
            false,
            "acceptEdits",
            false,
            Some("default"),
        ),
        (
            "cli reports plan",
            Some(PermissionMode::Plan),
            false,
            "default",
            true,
            None,
        ),
        (
            "plan requested, unreported",
            None,
            true,
            "default",
            true,
            None,
        ),
    ];
    for (name, effective, plan_mode, mode, planning, requested) in rows {
        let mut input = inputs(&models, Some("fixture-swift"), &t);
        input.effective_mode = effective;
        input.plan_mode = plan_mode;
        let options = build_options(&input);
        let (current, values) = select_state(&options, ids::MODE).unwrap();
        assert_eq!(current, mode, "{name}");
        assert_eq!(
            values,
            ["default", "acceptEdits", "yolo"],
            "{name}: auto is unsupported"
        );
        let plan = &option(&options, ids::PLAN).unwrap().kind;
        assert_eq!(
            plan,
            &ConfigKind::Boolean {
                current_value: planning
            },
            "{name}"
        );
        let meta = option(&options, ids::MODE).unwrap().meta.clone();
        assert_eq!(
            meta,
            requested.map(|r| json!({ "_mainframe.dev": { "requested": r } })),
            "{name}"
        );
    }
}

#[test]
fn the_model_list_keeps_the_provider_default_and_an_unlisted_choice() {
    let models = catalog();
    let t = tuning(None, false);
    let mut inherited = inputs(&models, None, &t);
    inherited.inherited_model = Some("fixture-steady");
    let options = build_options(&inherited);
    let (current, values) = select_state(&options, ids::MODEL).unwrap();
    assert_eq!(current, "default");
    assert_eq!(
        values,
        ["default", "fixture-swift", "fixture-steady", "fixture-deep"]
    );
    let ConfigKind::Select { options: list, .. } = &option(&options, ids::MODEL).unwrap().kind
    else {
        panic!("model is a select");
    };
    assert_eq!(
        list.values()[0].name,
        "Provider default · Label fixture-steady"
    );

    let options = build_options(&inputs(&models, Some("fixture-retired"), &t));
    let (current, values) = select_state(&options, ids::MODEL).unwrap();
    assert_eq!(
        (current.as_str(), values[1].as_str()),
        ("fixture-retired", "fixture-retired")
    );
}

#[test]
fn a_sectioned_catalog_is_grouped_and_never_mixed() {
    let mut models = catalog();
    models[0].is_older = Some(true);
    models[1].group = Some("Proxy endpoints".into());
    let t = tuning(None, false);
    let options = build_options(&inputs(&models, None, &t));
    let ConfigKind::Select { options: list, .. } = &option(&options, ids::MODEL).unwrap().kind
    else {
        panic!("model is a select");
    };
    let SelectOptions::Grouped(groups) = list else {
        panic!("a sectioned catalog is grouped");
    };
    let shape: Vec<(&str, Vec<&str>)> = groups
        .iter()
        .map(|g| {
            (
                g.group_id.as_str(),
                g.options.iter().map(|v| v.value.as_str()).collect(),
            )
        })
        .collect();
    assert_eq!(
        shape,
        [
            ("current", vec!["default", "fixture-deep"]),
            ("group-0-proxy-endpoints", vec!["fixture-steady"]),
            ("older", vec!["fixture-swift"]),
        ]
    );
}

#[test]
fn choices_are_checked_against_the_advertised_options() {
    let models = catalog();
    let t = tuning(Some(EffortLevel::High), false);
    let options = build_options(&inputs(&models, Some("fixture-deep"), &t));
    let id = |v: &str| ConfigValue::Id(v.into());
    let rows = [
        (
            "model",
            ids::MODEL,
            id("fixture-swift"),
            Ok(ConfigChoice::Model("fixture-swift".into())),
        ),
        (
            "effort",
            ids::EFFORT,
            id("max"),
            Ok(ConfigChoice::Effort(Some(EffortLevel::Max))),
        ),
        (
            "mode",
            ids::MODE,
            id("yolo"),
            Ok(ConfigChoice::Mode(ExecutionMode::Yolo)),
        ),
        (
            "plan",
            ids::PLAN,
            ConfigValue::Boolean(true),
            Ok(ConfigChoice::Plan(true)),
        ),
        (
            "fast",
            ids::FAST,
            ConfigValue::Boolean(true),
            Ok(ConfigChoice::Feature(ConfigFeature::Fast, true)),
        ),
        (
            "unadvertised auto",
            ids::MODE,
            id("auto"),
            Err("auto is not a value of mode".into()),
        ),
        (
            "boolean for a select",
            ids::MODEL,
            ConfigValue::Boolean(true),
            Err("value type does not match model".into()),
        ),
        (
            "id for a boolean",
            ids::PLAN,
            id("true"),
            Err("value type does not match plan".into()),
        ),
        (
            "unknown option",
            "brave_mode",
            ConfigValue::Boolean(true),
            Err("unknown configId brave_mode".into()),
        ),
    ];
    for (name, config_id, value, expected) in rows {
        let resolved = resolve_choice(&options, config_id, &value).map_err(|e| e.to_string());
        assert_eq!(resolved, expected, "{name}");
    }
}
