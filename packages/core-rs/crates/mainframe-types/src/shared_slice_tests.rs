use super::SharedSlice;

#[test]
fn serializes_and_deserializes_like_vec() {
    let items = vec!["a".to_string(), "b\"c".to_string()];
    let shared = SharedSlice::from(items.clone());
    assert_eq!(
        serde_json::to_string(&shared).unwrap(),
        serde_json::to_string(&items).unwrap()
    );
    let back: SharedSlice<String> = serde_json::from_str(r#"["a","b\"c"]"#).unwrap();
    assert_eq!(&*back, items.as_slice());
}

#[test]
fn clones_share_one_allocation() {
    let shared = SharedSlice::from(vec![1, 2, 3]);
    let clone = shared.clone();
    assert!(shared.ptr_eq(&clone));
    assert_eq!(shared.strong_count(), 2);
    drop(clone);
    assert_eq!(shared.strong_count(), 1);
}

#[test]
fn equality_is_by_content() {
    let a = SharedSlice::from(vec![1, 2]);
    let b = SharedSlice::from(vec![1, 2]);
    assert!(!a.ptr_eq(&b));
    assert_eq!(a, b);
    assert_ne!(a, SharedSlice::from(vec![2, 1]));
}
