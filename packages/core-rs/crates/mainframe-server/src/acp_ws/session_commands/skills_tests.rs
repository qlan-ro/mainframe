use super::*;

fn key() -> SkillKey {
    SkillKey::new("claude", "/work/app".into())
}

fn skill(name: &str) -> Skill {
    Skill {
        id: name.into(),
        adapter_id: "claude".into(),
        name: name.into(),
        display_name: name.into(),
        description: String::new(),
        scope: mainframe_types::skill::SkillScope::Project,
        plugin_name: None,
        file_path: String::new(),
        content: String::new(),
        invocation_name: None,
        argument_hint: None,
    }
}

#[test]
fn one_scan_runs_at_a_time_and_a_fresh_set_is_not_rescanned() {
    let cache = SkillCache::default();
    let (skills, claim) = cache.read(&key());
    assert!(skills.is_empty());
    let claim = claim.expect("a set never scanned is due");
    assert_eq!(
        cache.read(&key()).1,
        None,
        "the first scan is still running"
    );
    let (changed, again) = cache.finish(&key(), claim, Some(vec![skill("review")]));
    assert!(changed);
    assert_eq!(again, None);
    let (skills, claim) = cache.read(&key());
    assert_eq!(skills.len(), 1);
    assert_eq!(claim, None, "a fresh set is served as is");
}

#[test]
fn an_edit_during_a_scan_leaves_the_set_due_for_another() {
    let cache = SkillCache::default();
    let claim = cache.read(&key()).1.unwrap();
    assert!(
        cache.invalidate(Some("claude")).is_empty(),
        "a scan is already running"
    );
    let (changed, again) = cache.finish(&key(), claim, Some(vec![]));
    assert!(!changed, "an empty set found an empty set");
    assert!(again.is_some(), "the scan may have missed the edit");
}

#[test]
fn an_edit_claims_a_rescan_of_that_adapters_sets_only() {
    let cache = SkillCache::default();
    let other = SkillKey::new("codex", "/work/app".into());
    for key in [key(), other.clone()] {
        let claim = cache.read(&key).1.unwrap();
        cache.finish(&key, claim, Some(vec![]));
    }
    let claimed: Vec<SkillKey> = cache
        .invalidate(Some("claude"))
        .into_iter()
        .map(|(key, _)| key)
        .collect();
    assert_eq!(claimed, vec![key()]);
    assert_eq!(cache.read(&other).1, None);
    assert_eq!(
        cache.invalidate(None).len(),
        1,
        "claude's rescan is still running"
    );
}

#[test]
fn a_failed_scan_keeps_the_last_set() {
    let cache = SkillCache::default();
    let claim = cache.read(&key()).1.unwrap();
    cache.finish(&key(), claim, Some(vec![skill("review")]));
    let claim = cache.invalidate(None).pop().unwrap().1;
    assert_eq!(cache.finish(&key(), claim, None), (false, None));
    assert_eq!(cache.read(&key()).0.len(), 1);
}
