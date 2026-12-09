use super::*;

#[test]
fn lazy_images_are_only_discounted_when_the_client_opted_in() {
    let item = tool_call_with_image("t", 400_000, 100);
    let lazy = Wire::new(false, true, 1).bytes(0, std::slice::from_ref(&item));
    let full = Wire::new(false, false, 1).bytes(0, std::slice::from_ref(&item));
    assert!(lazy < 1_000 && full > 400_000, "{lazy} {full}");
}
