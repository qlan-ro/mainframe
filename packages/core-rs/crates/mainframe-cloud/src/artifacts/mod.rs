mod bundle;
pub(crate) mod discussion;
pub(crate) mod library;
mod model;
pub(crate) mod versions;

pub use model::*;

use crate::ApiError;

fn reused() -> ApiError {
    ApiError::conflict(
        "request_id_reused",
        "This requestId was already used for different content.",
    )
}
