use super::*;

fn tagline_probe() -> Vec<AdapterModel> {
    [
        (
            "default",
            "For your toughest challenges",
            "claude-fable-5-1",
        ),
        ("fable", "For your toughest challenges", "claude-fable-5-2"),
        ("sonnet", "For everyday tasks", "claude-sonnet-5-5"),
        ("haiku", "For quick answers", "claude-haiku-5-5"),
    ]
    .into_iter()
    .map(|(id, description, resolved)| probed_full(id, description, resolved))
    .collect()
}

#[test]
fn tagline_aliases_receive_registry_windows() {
    let enriched = enrich_with_context_window(tagline_probe(), None);
    assert_eq!(enriched.len(), 4);
    for model in enriched {
        assert_eq!(model.context_window, Some(1_000_000), "{}", model.id);
    }
}

#[test]
fn merging_tagline_aliases_preserves_probe_without_concrete_duplicates() {
    let probe = tagline_probe();
    let merged = merge_older_models(probe.clone());
    assert_eq!(&merged[..4], probe.as_slice());
    for model in probe {
        assert_eq!(merged.iter().filter(|m| m.id == model.id).count(), 1);
        assert!(
            !merged
                .iter()
                .any(|m| Some(&m.id) == model.resolved_model.as_ref())
        );
    }
    let unique: HashSet<_> = merged.iter().map(|m| &m.id).collect();
    assert_eq!(unique.len(), merged.len());
}

#[test]
fn known_models_say_what_they_are_for_in_one_short_line() {
    let mut probe = tagline_probe();
    probe.push(probed_full(
        "next",
        "A model this version has never heard of",
        "claude-opus-6",
    ));
    let described: Vec<_> = describe_from_catalog(probe)
        .into_iter()
        .map(|model| model.description.unwrap())
        .collect();
    assert_eq!(
        described,
        [
            "For your toughest challenges",
            "Strong at long tasks",
            "Best for everyday tasks",
            "Fastest for quick answers",
            "A model this version has never heard of",
        ]
    );
    for model in claude_models() {
        let line = model.description.unwrap_or_default();
        assert!(line.chars().count() <= 27, "{}: {line}", model.id);
    }
}
