use super::*;

const UNIT: u64 = MIN_ENTRY_BYTES;

fn stamp(bytes: u64) -> Stamp {
    Stamp(bytes, SystemTime::UNIX_EPOCH, None)
}

fn insert(cache: &mut ChildCache, path: &str, bytes: u64, now: Instant) {
    let entry = ChildEntry {
        path: path.into(),
        stamp: stamp(bytes),
        messages: Arc::default(),
        parse: Default::default(),
    };
    cache.insert(Arc::new(entry), now);
}

/// Every cached path, most recently used first, the oversized one last.
fn held(cache: &ChildCache) -> Vec<&str> {
    let sum: u64 = cache.entries.iter().map(|c| c.entry.cache_cost()).sum();
    assert_eq!(cache.bytes, sum);
    let cached = cache.entries.iter().chain(&cache.oversized);
    cached.map(|cached| cached.entry.path.as_str()).collect()
}

#[test]
fn the_least_recently_used_child_goes_once_the_budget_is_passed() {
    let now = Instant::now();
    let mut cache = ChildCache::new(30 * UNIT);
    insert(&mut cache, "a", 25 * UNIT, now);
    insert(&mut cache, "b", 4 * UNIT, now);
    assert_eq!(held(&cache), ["b", "a"]);
    assert!(cache.get("a", &stamp(25 * UNIT), now).is_some());
    insert(&mut cache, "c", 3 * UNIT, now);
    assert_eq!(held(&cache), ["c", "a"]);
    assert!(cache.get("a", &stamp(26 * UNIT), now).is_none());
    assert_eq!(held(&cache), ["c"], "a changed file is dropped");

    let mut cache = ChildCache::new(2 * UNIT);
    for path in ["first", "second", "third"] {
        insert(&mut cache, path, 0, now);
    }
    assert_eq!(held(&cache), ["third", "second"], "empty files still cost");

    let mut cache = ChildCache::new(CACHE_BUDGET_BYTES);
    insert(&mut cache, "largest benchmarked", 25 * 1024 * 1024, now);
    insert(&mut cache, "next", 6 * 1024 * 1024, now);
    assert_eq!(held(&cache), ["next", "largest benchmarked"]);
    assert!(cache.oversized.is_none());
}

#[test]
fn only_the_latest_child_over_the_budget_is_kept_beside_the_rest() {
    let now = Instant::now();
    let mut cache = ChildCache::new(30 * UNIT);
    insert(&mut cache, "small", 10 * UNIT, now);
    insert(&mut cache, "huge", 31 * UNIT, now);
    for _ in 0..2 {
        assert!(cache.get("huge", &stamp(31 * UNIT), now).is_some());
        assert_eq!(held(&cache), ["small", "huge"]);
    }
    insert(&mut cache, "bigger", 40 * UNIT, now);
    assert_eq!(held(&cache), ["small", "bigger"]);
    assert!(cache.get("huge", &stamp(31 * UNIT), now).is_none());
}

#[test]
fn children_left_idle_are_dropped() {
    let start = Instant::now();
    let second = Duration::from_secs(1);
    let later = start + IDLE_EVICTION - second;
    let mut cache = ChildCache::new(30 * UNIT);
    insert(&mut cache, "used", 10 * UNIT, start);
    insert(&mut cache, "huge", 31 * UNIT, start);
    insert(&mut cache, "recent", 5 * UNIT, later);
    assert!(cache.get("used", &stamp(10 * UNIT), later).is_some());
    cache.evict_idle(start + IDLE_EVICTION + second);
    assert_eq!(held(&cache), ["used", "recent"]);
    cache.evict_idle(later + IDLE_EVICTION);
    assert!(held(&cache).is_empty());
}
