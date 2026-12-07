use super::*;

#[test]
fn rejects_chunk_that_would_exceed_body_limit() {
    let mut body = vec![0; MAX_BODY_BYTES - 1];
    append_chunk(&mut body, &[1]).unwrap();
    assert!(matches!(
        append_chunk(&mut body, &[2]),
        Err(RegistryError::TooLarge)
    ));
    assert_eq!(body.len(), MAX_BODY_BYTES);
}
