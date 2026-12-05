use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;

pub fn sign_sha256(secret: &[u8], data: &[u8]) -> Option<[u8; 32]> {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret).ok()?;
    mac.update(data);
    Some(mac.finalize().into_bytes().into())
}

pub fn verify_sha256(secret: &[u8], data: &[u8], signature: &[u8]) -> bool {
    let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(secret) else {
        return false;
    };
    mac.update(data);
    mac.verify_slice(signature).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_rfc_4231_case_one() {
        let key = [0x0b; 20];
        let message = b"Hi There";
        let expected =
            hex::decode("b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7")
                .unwrap();

        assert_eq!(sign_sha256(&key, message).unwrap().as_slice(), expected);
        assert!(verify_sha256(&key, message, &expected));
        assert!(!verify_sha256(&key, message, &expected[..31]));
    }

    #[test]
    fn matches_rfc_4231_case_six() {
        let key = [0xaa; 131];
        let message = b"Test Using Larger Than Block-Size Key - Hash Key First";
        let expected =
            hex::decode("60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54")
                .unwrap();

        assert_eq!(sign_sha256(&key, message).unwrap().as_slice(), expected);
        assert!(verify_sha256(&key, message, &expected));
    }

    #[test]
    fn signs_and_verifies_literal_sha256_vector() {
        let signature = sign_sha256(b"key", b"body").unwrap();
        assert_eq!(
            hex::encode(signature),
            "515aae133b435d4000956731f68ae5cf5eb85d4f0dc6a546d2bfcd3595ec1ae1"
        );
        assert!(verify_sha256(b"key", b"body", &signature));
        assert!(!verify_sha256(b"key", b"other", &signature));
    }
}
