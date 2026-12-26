use std::rc::Rc;

use mainframe_types::device::{Device, DeviceRow};
use mainframe_types::time::now_iso8601;
use rusqlite::Connection;

use crate::{
    DbError,
    sql_types::{FromRow, query_all, query_opt},
};

pub struct DevicesRepository {
    db: Rc<Connection>,
}

impl DevicesRepository {
    pub fn new(db: Rc<Connection>) -> Self {
        Self { db }
    }

    pub fn add(&self, device_id: &str, device_name: &str) -> Result<(), DbError> {
        self.db.execute(
            "INSERT INTO devices (device_id, device_name, created_at)
             VALUES (?, ?, ?)
             ON CONFLICT(device_id) DO UPDATE SET device_name = excluded.device_name",
            rusqlite::params![device_id, device_name, now_iso8601()],
        )?;
        Ok(())
    }

    pub fn request_previews(
        &self,
        id: &str,
        change: Option<bool>,
    ) -> Result<Option<bool>, DbError> {
        use rusqlite::OptionalExtension;
        if let Some(value) = change {
            self.db.execute(
                "UPDATE devices SET request_previews = ? WHERE device_id = ?",
                rusqlite::params![value, id],
            )?;
        }
        Ok(self
            .db
            .query_row(
                "SELECT request_previews FROM devices WHERE device_id = ?",
                [id],
                |row| row.get(0),
            )
            .optional()?)
    }

    pub fn remove(&self, device_id: &str) -> Result<(), DbError> {
        self.db
            .execute("DELETE FROM devices WHERE device_id = ?", [device_id])?;
        Ok(())
    }

    pub fn get_all(&self) -> Result<Vec<Device>, DbError> {
        query_all(
            &self.db,
            "SELECT device_id, device_name, created_at, last_seen FROM devices ORDER BY created_at DESC",
            [],
        )
    }

    pub fn update_last_seen(&self, device_id: &str) -> Result<(), DbError> {
        self.db.execute(
            "UPDATE devices SET last_seen = ? WHERE device_id = ?",
            rusqlite::params![now_iso8601(), device_id],
        )?;
        Ok(())
    }

    pub fn find_by_device_id(&self, device_id: &str) -> Result<Option<DeviceRow>, DbError> {
        query_opt(
            &self.db,
            "SELECT device_id, device_name, created_at, last_seen, auth_epoch FROM devices WHERE device_id = ?",
            [device_id],
        )
    }

    /// Records the device's push token; `false` when no such device is paired.
    pub fn set_push_token(&self, device_id: &str, push_token: &str) -> Result<bool, DbError> {
        let updated = self.db.execute(
            "UPDATE devices SET push_token = ? WHERE device_id = ?",
            rusqlite::params![push_token, device_id],
        )?;
        Ok(updated > 0)
    }

    /// Clears the device's push token, or only `push_token` when given, so a
    /// token registered since is kept.
    pub fn clear_push_token(
        &self,
        device_id: &str,
        push_token: Option<&str>,
    ) -> Result<(), DbError> {
        self.db.execute(
            "UPDATE devices SET push_token = NULL
             WHERE device_id = ?1 AND (?2 IS NULL OR push_token = ?2)",
            rusqlite::params![device_id, push_token],
        )?;
        Ok(())
    }

    /// `(device_id, push_token)` for every paired device that registered one.
    pub fn push_tokens(&self) -> Result<Vec<(String, String)>, DbError> {
        let mut stmt = self
            .db
            .prepare("SELECT device_id, push_token FROM devices WHERE push_token IS NOT NULL")?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Ends every earlier token of the device. A count would start over after a removal and revive
    /// one, so the epoch is random, from 2^40 up to stay clear of the counts older versions used.
    pub fn renew_auth_epoch(&self, device_id: &str) -> Result<i64, DbError> {
        match self.db.query_row(
            "UPDATE devices SET auth_epoch = (random() & 0xFFFFFFFFFFFF) + 0x10000000000
             WHERE device_id = ? RETURNING auth_epoch",
            [device_id],
            |row| row.get::<_, i64>(0),
        ) {
            Ok(value) => Ok(value),
            // No row updated → 0.
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(0),
            Err(err) => Err(err.into()),
        }
    }
}

impl FromRow for Device {
    type Error = DbError;
    fn from_row(row: &rusqlite::Row<'_>) -> Result<Self, DbError> {
        Ok(Self {
            device_id: row.get("device_id")?,
            device_name: row.get("device_name")?,
            created_at: row.get("created_at")?,
            last_seen: row.get("last_seen")?,
        })
    }
}

impl FromRow for DeviceRow {
    type Error = DbError;
    fn from_row(row: &rusqlite::Row<'_>) -> Result<Self, DbError> {
        Ok(Self {
            device: Device::from_row(row)?,
            auth_epoch: row.get("auth_epoch")?,
        })
    }
}
