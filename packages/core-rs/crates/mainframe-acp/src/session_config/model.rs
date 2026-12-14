//! The model selector: the provider default first, then the adapter's
//! catalog in the composer's sections (its own models, each labelled group,
//! older models). A stored model no catalog lists stays selectable, so
//! `currentValue` is always one of the values.

use mainframe_types::acp::config::{SelectGroup, SelectOptions, SelectValue, SessionConfigOption};
use mainframe_types::adapter::AdapterModel;
use mainframe_types::model_choice::{find_model, inherits_model};

use super::{ConfigInputs, PROVIDER_DEFAULT, ids, select_from, value};

pub(super) fn model_option(inputs: &ConfigInputs<'_>) -> SessionConfigOption {
    let inherited = inherits_model(inputs.stored_model);
    let current = match inputs.stored_model {
        Some(id) if !inherited => id,
        _ => PROVIDER_DEFAULT,
    };
    let listed: Vec<&AdapterModel> = inputs
        .models
        .iter()
        .filter(|m| !inherits_model(Some(&m.id)))
        .collect();
    let mut main = vec![provider_default(inputs)];
    if !inherited && !listed.iter().any(|m| m.id == current) {
        main.push(stored_value(inputs.models, current));
    }
    select_from(
        ids::MODEL,
        "Model",
        "model",
        current.into(),
        sections(main, &listed),
    )
}

fn provider_default(inputs: &ConfigInputs<'_>) -> SelectValue {
    let resolved = inputs
        .inherited_model
        .map(|id| find_model(inputs.models, id).map_or(id, |m| m.label.as_str()));
    let mut entry = value(
        PROVIDER_DEFAULT,
        &resolved.map_or("Provider default".into(), |label| {
            format!("Provider default · {label}")
        }),
    );
    entry.description = Some(format!(
        "Use the model configured for {}",
        inputs.adapter_name
    ));
    entry
}

fn stored_value(models: &[AdapterModel], id: &str) -> SelectValue {
    value(id, find_model(models, id).map_or(id, |m| m.label.as_str()))
}

fn catalog_value(model: &AdapterModel) -> SelectValue {
    let mut entry = value(&model.id, &model.label);
    entry.description = model.description.clone();
    entry
}

/// Flat unless the catalog labels sections; then every value sits in a
/// group, since one list never mixes values and groups.
fn sections(mut main: Vec<SelectValue>, listed: &[&AdapterModel]) -> SelectOptions {
    let grouped = listed
        .iter()
        .any(|m| m.group.is_some() || m.is_older == Some(true));
    let native = |older: bool| {
        listed
            .iter()
            .filter(move |m| m.group.is_none() && (m.is_older == Some(true)) == older)
    };
    main.extend(native(false).map(|m| catalog_value(m)));
    if !grouped {
        return SelectOptions::Flat(main);
    }
    let mut groups = vec![group("current", "Models", main)];
    let mut labels: Vec<&str> = Vec::new();
    for label in listed.iter().filter_map(|m| m.group.as_deref()) {
        if !labels.contains(&label) {
            labels.push(label);
        }
    }
    for (index, label) in labels.into_iter().enumerate() {
        let members = listed.iter().filter(|m| m.group.as_deref() == Some(label));
        let id = format!("group-{index}-{}", slug(label));
        groups.push(group(
            &id,
            label,
            members.map(|m| catalog_value(m)).collect(),
        ));
    }
    groups.push(group(
        "older",
        "Older models",
        native(true).map(|m| catalog_value(m)).collect(),
    ));
    SelectOptions::Grouped(
        groups
            .into_iter()
            .filter(|g| !g.options.is_empty())
            .collect(),
    )
}

fn group(id: &str, name: &str, options: Vec<SelectValue>) -> SelectGroup {
    SelectGroup {
        group_id: id.into(),
        name: name.into(),
        options,
    }
}

fn slug(label: &str) -> String {
    let mut out = String::new();
    for c in label.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    out.trim_matches('-').to_string()
}
