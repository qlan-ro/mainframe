use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SearchContentResult {
    pub file: String,
    pub line: i64,
    pub column: i64,
    pub text: String,
}
