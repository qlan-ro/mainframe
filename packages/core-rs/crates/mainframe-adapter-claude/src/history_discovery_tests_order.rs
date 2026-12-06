use super::*;

#[test]
fn sibling_order_is_independent_of_enumeration() {
    for names in [["z.jsonl", "a.jsonl"], ["a.jsonl", "z.jsonl"]] {
        let mut files = names.map(str::to_owned);
        sort_siblings(&mut files);
        assert_eq!(files, ["a.jsonl", "z.jsonl"]);
    }
}

#[path = "history_discovery_tests_entries.rs"]
mod entries;
