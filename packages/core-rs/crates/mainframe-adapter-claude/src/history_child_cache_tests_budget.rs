use super::*;

fn entry(path: &str, bytes: u64) -> Arc<ChildEntry> {
    Arc::new(ChildEntry {
        path: path.into(),
        stamp: Stamp(bytes, SystemTime::UNIX_EPOCH, None),
        messages: Arc::default(),
        parse: Default::default(),
    })
}

fn stamp(bytes: u64) -> Stamp {
    Stamp(bytes, SystemTime::UNIX_EPOCH, None)
}

fn paths(cache: &ChildCache) -> Vec<&str> {
    cache
        .entries
        .iter()
        .map(|cached| cached.entry.path.as_str())
        .collect()
}

fn oversized(cache: &ChildCache) -> Option<&str> {
    cache
        .oversized
        .as_ref()
        .map(|cached| cached.entry.path.as_str())
}

#[test]
fn child_cache_keeps_children_within_its_byte_budget() {
    let now = Instant::now();
    let mut cache = ChildCache::new(30 * MIN_ENTRY_BYTES);
    cache.insert(entry("a", 25 * MIN_ENTRY_BYTES), now);
    cache.insert(entry("b", 4 * MIN_ENTRY_BYTES), now);
    assert_eq!(paths(&cache), ["b", "a"]);
    assert!(cache.get("a", &stamp(25 * MIN_ENTRY_BYTES), now).is_some());
    cache.insert(entry("c", 3 * MIN_ENTRY_BYTES), now);
    assert_eq!(paths(&cache), ["c", "a"]);
    assert_eq!(cache.bytes, 28 * MIN_ENTRY_BYTES);
    assert!(cache.get("a", &stamp(26 * MIN_ENTRY_BYTES), now).is_none());
    assert_eq!(paths(&cache), ["c"]);
    assert_eq!(cache.bytes, 3 * MIN_ENTRY_BYTES);
}

#[test]
fn child_cache_holds_the_benchmarks_largest_child_within_the_budget() {
    let now = Instant::now();
    let mut cache = ChildCache::new(CACHE_BUDGET_BYTES);
    cache.insert(entry("largest", 25 * 1024 * 1024), now);
    cache.insert(entry("next", 6 * 1024 * 1024), now);
    assert!(
        cache
            .get("largest", &stamp(25 * 1024 * 1024), now)
            .is_some()
    );
    assert_eq!(paths(&cache), ["largest", "next"]);
    assert!(oversized(&cache).is_none());
}

#[test]
fn child_cache_keeps_only_the_latest_child_over_the_budget_beside_the_rest() {
    let now = Instant::now();
    let mut cache = ChildCache::new(30 * MIN_ENTRY_BYTES);
    cache.insert(entry("small", 10 * MIN_ENTRY_BYTES), now);
    cache.insert(entry("huge", 31 * MIN_ENTRY_BYTES), now);
    assert_eq!(paths(&cache), ["small"]);
    assert_eq!(cache.bytes, 10 * MIN_ENTRY_BYTES);
    // Every lazy image and expand of the huge child is served without a parse.
    assert!(
        cache
            .get("huge", &stamp(31 * MIN_ENTRY_BYTES), now)
            .is_some()
    );
    assert!(
        cache
            .get("huge", &stamp(31 * MIN_ENTRY_BYTES), now)
            .is_some()
    );
    cache.insert(entry("bigger", 40 * MIN_ENTRY_BYTES), now);
    assert_eq!(oversized(&cache), Some("bigger"));
    assert!(
        cache
            .get("huge", &stamp(31 * MIN_ENTRY_BYTES), now)
            .is_none()
    );
    assert_eq!(paths(&cache), ["small"]);
}

#[test]
fn child_cache_drops_children_left_idle() {
    let start = Instant::now();
    let mut cache = ChildCache::new(30 * MIN_ENTRY_BYTES);
    cache.insert(entry("old", 10 * MIN_ENTRY_BYTES), start);
    cache.insert(entry("huge", 31 * MIN_ENTRY_BYTES), start);
    let later = start + IDLE_EVICTION - Duration::from_secs(1);
    cache.insert(entry("recent", 5 * MIN_ENTRY_BYTES), later);
    assert!(
        cache
            .get("old", &stamp(10 * MIN_ENTRY_BYTES), later)
            .is_some()
    );
    let idle = start + IDLE_EVICTION + Duration::from_secs(1);
    cache.evict_idle(idle);
    assert_eq!(paths(&cache), ["old", "recent"]);
    assert!(oversized(&cache).is_none());
    cache.evict_idle(later + IDLE_EVICTION);
    assert!(paths(&cache).is_empty());
    assert_eq!(cache.bytes, 0);
}

#[test]
fn empty_children_evict_the_oldest_entry() {
    let mut cache = ChildCache::new(8192);
    let now = Instant::now();
    for path in ["first", "second", "third"] {
        cache.insert(entry(path, 0), now);
    }
    assert_eq!(paths(&cache), ["third", "second"]);
}
