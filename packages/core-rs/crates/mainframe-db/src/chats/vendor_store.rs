use super::ChatsRepository;
use crate::DbError;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum VendorStore {
    Pending,
    Owner,
    Mainframe,
}

impl VendorStore {
    pub(super) fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Owner => "owner",
            Self::Mainframe => "mainframe",
        }
    }
}

impl ChatsRepository {
    pub fn vendor_store(&self, id: &str) -> Result<VendorStore, DbError> {
        let value: String =
            self.db
                .query_row("SELECT vendor_store FROM chats WHERE id = ?", [id], |row| {
                    row.get(0)
                })?;
        match value.as_str() {
            "pending" => Ok(VendorStore::Pending),
            "owner" => Ok(VendorStore::Owner),
            "mainframe" => Ok(VendorStore::Mainframe),
            _ => Err(DbError::Invariant("Unknown chat vendor store".into())),
        }
    }

    pub fn select_vendor_store(&self, id: &str, store: VendorStore) -> Result<(), DbError> {
        self.db.execute(
            "UPDATE chats SET vendor_store = ? WHERE id = ? AND vendor_store = 'pending'",
            [store.as_str(), id],
        )?;
        Ok(())
    }
}
