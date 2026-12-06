use super::*;

#[tokio::test]
async fn approve_preserves_saved_plan_when_mode_delivery_fails() {
    let mut ctx = MockCtx::new(true);
    ctx.reject_mode = true;

    let result = ClaudePlanModeHandler
        .on_approve(base_response(), &ctx)
        .await;

    assert!(matches!(result, Err(AdapterError::StdinFull(id)) if id == "c1"));
    let rec = ctx.rec();
    assert!(rec.updates.is_empty());
    assert!(rec.responded.is_empty());
}
