mod model;

use rusqlite::{OptionalExtension, Row, Transaction, params};

use crate::access::Access;
use crate::error::ApiError;
use crate::store::{new_id, now};
use crate::validate::{NAME_MAX, TEXT_MAX, bounded_text, client_id, required_text};

pub use model::{BotTemplate, PublishTemplate, ReplaceTemplate};

const SKILLS_MAX: usize = 64;
const SKILL_NAME_MAX: usize = 128;
const MODEL_MAX: usize = 200;

const SELECT: &str = "SELECT id, project_id, name, instructions, skills, adapter_id, model,
     delegation, revision, author_id, updated_by, created_at, updated_at FROM bot_templates";

struct ValidatedFields {
    name: String,
    instructions: String,
    skills: Vec<String>,
    adapter_id: Option<String>,
    model: Option<String>,
    delegation: String,
}

fn read(row: &Row<'_>) -> rusqlite::Result<BotTemplate> {
    let raw_skills: String = row.get(4)?;
    let skills: Vec<String> = serde_json::from_str(&raw_skills).map_err(|err| {
        rusqlite::Error::FromSqlConversionFailure(4, rusqlite::types::Type::Text, Box::new(err))
    })?;
    Ok(BotTemplate {
        id: row.get(0)?,
        project_id: row.get(1)?,
        name: row.get(2)?,
        instructions: row.get(3)?,
        skills,
        adapter_id: row.get(5)?,
        model: row.get(6)?,
        delegation: row.get(7)?,
        revision: row.get(8)?,
        author_id: row.get(9)?,
        updated_by: row.get(10)?,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
    })
}

fn find(
    tx: &Transaction<'_>,
    filter: &str,
    args: &[&str],
) -> Result<Option<BotTemplate>, ApiError> {
    Ok(tx
        .query_row(
            &format!("{SELECT} WHERE {filter}"),
            rusqlite::params_from_iter(args),
            read,
        )
        .optional()?)
}

pub(crate) fn validate_skills(raw: Vec<String>) -> Result<Vec<String>, ApiError> {
    if raw.len() > SKILLS_MAX {
        return Err(ApiError::bad_request(
            "invalid_request",
            format!("skills cannot contain more than {SKILLS_MAX} entries."),
        ));
    }
    let mut result = Vec::with_capacity(raw.len());
    for entry in raw {
        let skill = required_text("skill", &entry, SKILL_NAME_MAX)?;
        if skill.contains('/') || skill.contains('\\') || skill.contains("..") {
            return Err(ApiError::bad_request(
                "invalid_request",
                "skill must be a name, not a path.",
            ));
        }
        if !result.contains(&skill) {
            result.push(skill);
        }
    }
    Ok(result)
}

pub(crate) fn optional_id(field: &str, value: Option<String>) -> Result<Option<String>, ApiError> {
    match value {
        None => Ok(None),
        Some(v) if v.trim().is_empty() => Ok(None),
        Some(v) => Ok(Some(client_id(field, v.trim())?)),
    }
}

pub(crate) fn optional_model(value: Option<String>) -> Result<Option<String>, ApiError> {
    match value {
        None => Ok(None),
        Some(v) if v.trim().is_empty() => Ok(None),
        Some(v) => Ok(Some(bounded_text("model", v.trim(), MODEL_MAX)?)),
    }
}

fn validate_delegation(value: &str) -> Result<String, ApiError> {
    match value {
        "ask" | "manual" => Ok(value.to_owned()),
        _ => Err(ApiError::bad_request(
            "invalid_request",
            "delegation must be ask or manual.",
        )),
    }
}

fn validate_fields(
    name: &str,
    instructions: &str,
    skills: Vec<String>,
    adapter_id: Option<String>,
    model: Option<String>,
    delegation: &str,
) -> Result<ValidatedFields, ApiError> {
    Ok(ValidatedFields {
        name: required_text("name", name, NAME_MAX)?,
        instructions: bounded_text("instructions", instructions, TEXT_MAX)?,
        skills: validate_skills(skills)?,
        adapter_id: optional_id("adapterId", adapter_id)?,
        model: optional_model(model)?,
        delegation: validate_delegation(delegation)?,
    })
}

fn matches_fields(existing: &BotTemplate, fields: &ValidatedFields) -> bool {
    existing.name == fields.name
        && existing.instructions == fields.instructions
        && existing.skills == fields.skills
        && existing.adapter_id == fields.adapter_id
        && existing.model == fields.model
        && existing.delegation == fields.delegation
}

pub(crate) fn list(tx: &Transaction<'_>, access: &Access) -> Result<Vec<BotTemplate>, ApiError> {
    let mut stmt = tx.prepare(&format!(
        "{SELECT} WHERE project_id = ?1 ORDER BY name COLLATE NOCASE, id"
    ))?;
    let rows = stmt.query_map([&access.project.id], read)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn get(
    tx: &Transaction<'_>,
    access: &Access,
    template_id: &str,
) -> Result<BotTemplate, ApiError> {
    find(
        tx,
        "id = ?1 AND project_id = ?2",
        &[template_id, &access.project.id],
    )?
    .ok_or_else(|| ApiError::not_found("template_not_found", "This bot template is unavailable."))
}

pub(crate) fn publish(
    tx: &Transaction<'_>,
    access: &Access,
    input: PublishTemplate,
) -> Result<BotTemplate, ApiError> {
    access.clone().require_owner()?;
    let request_id = client_id("requestId", &input.request_id)?;
    let fields = validate_fields(
        &input.name,
        &input.instructions,
        input.skills,
        input.adapter_id,
        input.model,
        &input.delegation,
    )?;
    let key = [
        access.project.id.as_str(),
        access.membership_id(),
        request_id.as_str(),
    ];
    if let Some(existing) = find(
        tx,
        "project_id = ?1 AND author_id = ?2 AND request_id = ?3",
        &key,
    )? {
        return if matches_fields(&existing, &fields) {
            Ok(existing)
        } else {
            Err(ApiError::conflict(
                "request_id_reused",
                "This requestId was already used for different content.",
            ))
        };
    }
    let skills_json = serde_json::to_string(&fields.skills).map_err(|_| ApiError::internal())?;
    let (id, created) = (new_id(), now());
    tx.execute(
        "INSERT INTO bot_templates (id, project_id, name, instructions, skills, adapter_id, model,
           delegation, revision, author_id, updated_by, request_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?9, ?10, ?11, ?11)",
        params![
            id,
            access.project.id,
            fields.name,
            fields.instructions,
            skills_json,
            fields.adapter_id,
            fields.model,
            fields.delegation,
            access.membership_id(),
            request_id,
            created,
        ],
    )?;
    get(tx, access, &id)
}

pub(crate) fn replace(
    tx: &Transaction<'_>,
    access: &Access,
    template_id: &str,
    input: ReplaceTemplate,
) -> Result<BotTemplate, ApiError> {
    access.clone().require_owner()?;
    let existing = get(tx, access, template_id)?;
    if input.revision != existing.revision {
        return Err(ApiError::conflict(
            "stale_revision",
            "This bot template changed. Reload it and try again.",
        ));
    }
    let fields = validate_fields(
        &input.name,
        &input.instructions,
        input.skills,
        input.adapter_id,
        input.model,
        &input.delegation,
    )?;
    let skills_json = serde_json::to_string(&fields.skills).map_err(|_| ApiError::internal())?;
    tx.execute(
        "UPDATE bot_templates
         SET name = ?2, instructions = ?3, skills = ?4, adapter_id = ?5, model = ?6,
             delegation = ?7, revision = revision + 1, updated_by = ?8, updated_at = ?9
         WHERE id = ?1",
        params![
            existing.id,
            fields.name,
            fields.instructions,
            skills_json,
            fields.adapter_id,
            fields.model,
            fields.delegation,
            access.membership_id(),
            now(),
        ],
    )?;
    get(tx, access, template_id)
}
