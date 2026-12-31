use serde::{Deserialize, Serialize};

/// A private specialist on another of the person's workers. Only their app
/// knows that worker, and names it by the app's own ID.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteSpecialist {
    pub worker_id: String,
    pub worker_name: String,
    pub project_id: String,
    pub bot_id: String,
    pub name: String,
}

impl RemoteSpecialist {
    #[must_use]
    pub fn is_valid(&self) -> bool {
        let fields = [
            &self.worker_id,
            &self.worker_name,
            &self.project_id,
            &self.bot_id,
            &self.name,
        ];
        fields
            .iter()
            .all(|text| !text.trim().is_empty() && text.len() <= 200 && !text.contains('\n'))
    }
}
