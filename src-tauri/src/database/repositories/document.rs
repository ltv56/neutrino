use super::{DbResult, DatabaseError};
use super::super::models::*;
use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::{Row, Sqlite, SqlitePool, Transaction};
use std::sync::Arc;
use uuid::Uuid;

/// What a reference in another paper can be matched by.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Paper {
    pub id: String,
    /// None until the PDF was read for it, empty when it shows no title.
    pub paper_title: Option<String>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub page1: String,
    /// 0 until the text of the PDF was read.
    pub page_count: u32,
    /// None until the references were read.
    pub reference_count: Option<u32>,
}

/// The palette filters that pick documents: `path:`, `type:` and `in:`, each with a negated form.
#[derive(Debug, Clone, Copy, Default)]
pub struct DocumentScope<'a> {
    pub path: Option<&'a str>,
    pub path_negate: bool,
    pub type_: Option<&'a str>,
    pub type_negate: bool,
    pub location: Option<&'a str>,
    pub location_negate: bool,
    pub current_session_id: Option<Uuid>,
}

impl DocumentScope<'_> {
    /// WHERE clauses over `documents d`, `session_documents sd` and `research_sessions s`, with their
    /// parameters in order. None when no document can match.
    pub(super) fn clauses(&self) -> Option<(Vec<String>, Vec<String>)> {
        let mut where_clauses = Vec::new();
        let mut params: Vec<String> = Vec::new();

        // Path filter (match file_path)
        if let Some(path) = self.path {
            if self.path_negate {
                where_clauses.push("d.file_path NOT LIKE ?".to_string());
            } else {
                where_clauses.push("d.file_path LIKE ?".to_string());
            }
            params.push(format!("%{}%", path));
        }

        // Type filter (match content_type)
        if let Some(type_val) = self.type_ {
            if self.type_negate {
                where_clauses.push("d.content_type != ?".to_string());
            } else {
                where_clauses.push("d.content_type = ?".to_string());
            }
            params.push(type_val.to_string());
        }

        // In filter (location filter - replaces session filter)
        if let Some(in_val) = self.location {
            match in_val {
                "current" => {
                    // Documents in current session
                    if let Some(current_id) = self.current_session_id {
                        if self.location_negate {
                            where_clauses.push("(sd.session_id IS NULL OR sd.session_id != ?)".to_string());
                        } else {
                            where_clauses.push("sd.session_id = ?".to_string());
                        }
                        params.push(current_id.to_string());
                    } else {
                        // No current session
                        if self.location_negate {
                            // -in:current with no session → show all (no filter)
                        } else {
                            // in:current with no session → return empty
                            return None;
                        }
                    }
                }
                "other" => {
                    // Documents in other sessions (not current)
                    if let Some(current_id) = self.current_session_id {
                        if self.location_negate {
                            // NOT in other → in current OR in vault
                            where_clauses.push("(sd.session_id IS NULL OR sd.session_id = ?)".to_string());
                            params.push(current_id.to_string());
                        } else {
                            // in other → in a session AND not current
                            where_clauses.push("(sd.session_id IS NOT NULL AND sd.session_id != ?)".to_string());
                            params.push(current_id.to_string());
                        }
                    } else {
                        // No current session → "other" means any session
                        if self.location_negate {
                            where_clauses.push("sd.session_id IS NULL".to_string());
                        } else {
                            where_clauses.push("sd.session_id IS NOT NULL".to_string());
                        }
                    }
                }
                "vault" => {
                    // Documents NOT in any session
                    if self.location_negate {
                        where_clauses.push("sd.session_id IS NOT NULL".to_string());
                    } else {
                        where_clauses.push("sd.session_id IS NULL".to_string());
                    }
                }
                "sessions" => {
                    // Documents in any session (≥1)
                    if self.location_negate {
                        where_clauses.push("sd.session_id IS NULL".to_string());
                    } else {
                        where_clauses.push("sd.session_id IS NOT NULL".to_string());
                    }
                }
                _ => {
                    // Match session by name
                    if self.location_negate {
                        where_clauses.push("(sd.session_id IS NULL OR s.title NOT LIKE ?)".to_string());
                    } else {
                        where_clauses.push("s.title LIKE ?".to_string());
                    }
                    params.push(format!("%{}%", in_val));
                }
            }
        }

        Some((where_clauses, params))
    }
}

#[derive(Clone)]
pub struct DocumentRepository {
    pool: Arc<SqlitePool>,
}

impl DocumentRepository {
    pub fn new(pool: Arc<SqlitePool>) -> Self {
        Self { pool }
    }

    pub async fn set_doc_hash(&self, id: Uuid, hash: &str) -> DbResult<()> {
        sqlx::query("UPDATE documents SET doc_hash = ? WHERE id = ?")
            .bind(hash)
            .bind(id.to_string())
            .execute(&*self.pool)
            .await?;
        Ok(())
    }

    pub async fn get_doc_hash(&self, id: Uuid) -> DbResult<Option<String>> {
        let row: Option<(Option<String>,)> = sqlx::query_as("SELECT doc_hash FROM documents WHERE id = ?")
            .bind(id.to_string())
            .fetch_optional(&*self.pool)
            .await?;
        Ok(row.and_then(|(h,)| h))
    }

    pub async fn find_by_hash(&self, hash: &str) -> DbResult<Option<Document>> {
        let row: Option<(String,)> = sqlx::query_as("SELECT id FROM live_documents WHERE doc_hash = ? LIMIT 1")
            .bind(hash)
            .fetch_optional(&*self.pool)
            .await?;
        let Some((id,)) = row else {
            return Ok(None);
        };
        let id = Uuid::parse_str(&id).map_err(|_| DatabaseError::InvalidUuid { value: id.clone() })?;
        self.find_by_id(id).await
    }

    /// The most recently trashed copy, as (id, title).
    pub async fn find_trashed_by_hash(&self, hash: &str) -> DbResult<Option<(Uuid, String)>> {
        let row: Option<(String, String)> = sqlx::query_as(
            "SELECT d.id, d.title FROM documents d JOIN trash t ON t.id = d.id AND t.kind = 'document'
             WHERE d.doc_hash = ? ORDER BY t.deleted_at DESC LIMIT 1",
        )
        .bind(hash)
        .fetch_optional(&*self.pool)
        .await?;
        row.map(|(id, title)| match Uuid::parse_str(&id) {
            Ok(uuid) => Ok((uuid, title)),
            Err(_) => Err(DatabaseError::InvalidUuid { value: id }),
        })
        .transpose()
    }

    /// Hides the document; nothing under it is touched until it is removed for good.
    pub async fn trash(&self, id: Uuid) -> DbResult<bool> {
        let done = sqlx::query(
            "INSERT INTO trash (id, kind, title, payload, deleted_at)
             SELECT id, 'document', title, '{}', ?2 FROM live_documents WHERE id = ?1",
        )
        .bind(id.to_string())
        .bind(Utc::now().to_rfc3339())
        .execute(&*self.pool)
        .await?;
        Ok(done.rows_affected() > 0)
    }

    pub async fn restore(&self, id: Uuid) -> DbResult<()> {
        let id_str = id.to_string();
        let mut tx = self.pool.begin().await?;
        let done = sqlx::query("DELETE FROM trash WHERE kind = 'document' AND id = ?")
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;
        if done.rows_affected() == 0 {
            return Err(DatabaseError::InternalError { message: "Document is no longer in the Trash".into() });
        }
        // Notes saved meanwhile could not see it.
        sqlx::query(
            "UPDATE note_links SET target_document_id = ?1, resolved = 1
             WHERE resolved = 0 AND LOWER(link_text) = (SELECT LOWER(title) FROM documents WHERE id = ?1)",
        )
        .bind(&id_str)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(())
    }

    /// Documents stored before migration 013, as (id, file_path)
    pub async fn ids_without_hash(&self) -> DbResult<Vec<(Uuid, String)>> {
        let rows: Vec<(String, String)> = sqlx::query_as("SELECT id, file_path FROM documents WHERE doc_hash IS NULL")
            .fetch_all(&*self.pool)
            .await?;
        rows.into_iter()
            .map(|(id, path)| {
                Uuid::parse_str(&id)
                    .map(|u| (u, path))
                    .map_err(|_| DatabaseError::InvalidUuid { value: id })
            })
            .collect()
    }

    pub async fn set_identifiers(
        &self,
        id: Uuid,
        doi: Option<&str>,
        arxiv_id: Option<&str>,
    ) -> DbResult<()> {
        if doi.is_none() && arxiv_id.is_none() {
            return Ok(());
        }
        // COALESCE keeps any previously stored identifier when a re-save omits it
        sqlx::query(
            "UPDATE documents SET doi = COALESCE(?, doi), arxiv_id = COALESCE(?, arxiv_id) WHERE id = ?",
        )
        .bind(doi)
        .bind(arxiv_id)
        .bind(id.to_string())
        .execute(&*self.pool)
        .await?;
        Ok(())
    }

    pub async fn get_identifiers(
        &self,
        id: Uuid,
    ) -> DbResult<crate::core::identifiers::DocumentIdentifiers> {
        let row: Option<(Option<String>, Option<String>)> =
            sqlx::query_as("SELECT doi, arxiv_id FROM documents WHERE id = ?")
                .bind(id.to_string())
                .fetch_optional(&*self.pool)
                .await?;
        Ok(match row {
            Some((doi, arxiv_id)) => crate::core::identifiers::DocumentIdentifiers { doi, arxiv_id },
            None => crate::core::identifiers::DocumentIdentifiers::default(),
        })
    }

    pub async fn set_paper_title(&self, id: Uuid, title: &str) -> DbResult<()> {
        sqlx::query("UPDATE documents SET paper_title = ? WHERE id = ?")
            .bind(title)
            .bind(id.to_string())
            .execute(&*self.pool)
            .await?;
        Ok(())
    }

    pub async fn papers(&self) -> DbResult<Vec<Paper>> {
        let papers = sqlx::query_as(
            "SELECT d.id, d.paper_title, d.doi, d.arxiv_id, d.reference_count, COALESCE(p.text, '') AS page1,
                    (SELECT COUNT(*) FROM document_pages c WHERE c.document_id = d.id) AS page_count
             FROM live_documents d
             LEFT JOIN document_pages p ON p.document_id = d.id AND p.page_number = 1
             WHERE d.content_type = 'pdf'",
        )
        .fetch_all(&*self.pool)
        .await?;
        Ok(papers)
    }

    pub async fn find_by_doi(&self, doi: &str) -> DbResult<Option<Document>> {
        let row: Option<(String,)> =
            sqlx::query_as("SELECT id FROM live_documents WHERE doi = ? LIMIT 1")
                .bind(doi)
                .fetch_optional(&*self.pool)
                .await?;
        let Some((id,)) = row else {
            return Ok(None);
        };
        let id = Uuid::parse_str(&id).map_err(|_| DatabaseError::InvalidUuid { value: id.clone() })?;
        self.find_by_id(id).await
    }

    pub async fn find_by_arxiv_id(&self, arxiv_id: &str) -> DbResult<Option<Document>> {
        let row: Option<(String,)> =
            sqlx::query_as("SELECT id FROM live_documents WHERE arxiv_id = ? LIMIT 1")
                .bind(arxiv_id)
                .fetch_optional(&*self.pool)
                .await?;
        let Some((id,)) = row else {
            return Ok(None);
        };
        let id = Uuid::parse_str(&id).map_err(|_| DatabaseError::InvalidUuid { value: id.clone() })?;
        self.find_by_id(id).await
    }

    pub async fn create_with_metadata(
        &self,
        title: String,
        file_path: String,
        content_type: String,
        metadata: Option<String>,
    ) -> DbResult<Document> {
        let document_id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();

        let document_id_str = document_id.to_string();

        sqlx::query!(
            r#"
            INSERT INTO documents (id, title, file_path, content_type, metadata, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            "#,
            document_id_str,
            title,
            file_path,
            content_type,
            metadata,
            now_str,
            now_str
        )
        .execute(&*self.pool)
        .await?;

        Ok(Document {
            id: document_id,
            title,
            file_path,
            content_type,
            metadata,
            reading_progress: 0,
            created_at: now,
            updated_at: now,
        })
    }

    // Removed: find_by_session - now handled by SessionDocumentRepository

    pub async fn find_by_id(&self, id: Uuid) -> DbResult<Option<Document>> {
        let id_str = id.to_string();
        let row = sqlx::query_as!(
            DocumentRow,
            "SELECT id, title, file_path, content_type, metadata, reading_progress, created_at, updated_at
             FROM live_documents WHERE id = ?",
            id_str
        )
        .fetch_optional(&*self.pool)
        .await?;

        let Some(row) = row else {
            return Ok(None);
        };

        let doc_id = row.id.as_ref().ok_or_else(|| DatabaseError::InvalidUuid {
            value: "null".to_string(),
        })?;
        let created_at_str =
            row.created_at
                .as_ref()
                .ok_or_else(|| DatabaseError::InvalidDateTime {
                    value: "null".to_string(),
                })?;
        let updated_at_str =
            row.updated_at
                .as_ref()
                .ok_or_else(|| DatabaseError::InvalidDateTime {
                    value: "null".to_string(),
                })?;

        let doc = Document {
            id: Uuid::parse_str(doc_id).map_err(|_| DatabaseError::InvalidUuid {
                value: doc_id.clone(),
            })?,
            title: row.title.ok_or_else(|| DatabaseError::InternalError {
                message: "Missing title".to_string(),
            })?,
            file_path: row.file_path.ok_or_else(|| DatabaseError::InternalError {
                message: "Missing file_path".to_string(),
            })?,
            content_type: row.content_type.ok_or_else(|| DatabaseError::InternalError {
                message: "Missing content_type".to_string(),
            })?,
            metadata: row.metadata,
            reading_progress: row.reading_progress.unwrap_or(0) as i32,
            created_at: DateTime::parse_from_rfc3339(created_at_str)
                .map(|dt| dt.with_timezone(&Utc))
                .map_err(|_| DatabaseError::InvalidDateTime {
                    value: created_at_str.clone(),
                })?,
            updated_at: DateTime::parse_from_rfc3339(updated_at_str)
                .map(|dt| dt.with_timezone(&Utc))
                .map_err(|_| DatabaseError::InvalidDateTime {
                    value: updated_at_str.clone(),
                })?,
        };

        Ok(Some(doc))
    }

    pub async fn update_reading_progress(&self, id: Uuid, progress: i32) -> DbResult<()> {
        let now_str = Utc::now().to_rfc3339();
        let id_str = id.to_string();

        let progress_i64 = progress as i64;

        let result = sqlx::query!(
            "UPDATE documents SET reading_progress = ?, updated_at = ? WHERE id = ?",
            progress_i64,
            now_str,
            id_str
        )
        .execute(&*self.pool)
        .await?;

        if result.rows_affected() == 0 {
            return Err(DatabaseError::DocumentNotFound { id: id.to_string() });
        }

        Ok(())
    }

    // Get all documents
    pub async fn find_all(&self) -> DbResult<Vec<Document>> {
        let rows = sqlx::query_as!(
            DocumentRow,
            "SELECT id, title, file_path, content_type, metadata, reading_progress, created_at, updated_at
             FROM live_documents ORDER BY created_at DESC"
        )
        .fetch_all(&*self.pool)
        .await?;

        let mut documents = Vec::new();
        for row in rows {
            let doc_id = row.id.as_ref().ok_or_else(|| DatabaseError::InvalidUuid {
                value: "null".to_string(),
            })?;
            let created_at_str =
                row.created_at
                    .as_ref()
                    .ok_or_else(|| DatabaseError::InvalidDateTime {
                        value: "null".to_string(),
                    })?;
            let updated_at_str =
                row.updated_at
                    .as_ref()
                    .ok_or_else(|| DatabaseError::InvalidDateTime {
                        value: "null".to_string(),
                    })?;

            let doc = Document {
                id: Uuid::parse_str(doc_id).map_err(|_| DatabaseError::InvalidUuid {
                    value: doc_id.clone(),
                })?,
                title: row.title.ok_or_else(|| DatabaseError::InternalError {
                    message: "Missing title".to_string(),
                })?,
                file_path: row.file_path.ok_or_else(|| DatabaseError::InternalError {
                    message: "Missing file_path".to_string(),
                })?,
                content_type: row.content_type.ok_or_else(|| DatabaseError::InternalError {
                    message: "Missing content_type".to_string(),
                })?,
                metadata: row.metadata,
                reading_progress: row.reading_progress.unwrap_or(0) as i32,
                created_at: DateTime::parse_from_rfc3339(created_at_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .map_err(|_| DatabaseError::InvalidDateTime {
                        value: created_at_str.clone(),
                    })?,
                updated_at: DateTime::parse_from_rfc3339(updated_at_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .map_err(|_| DatabaseError::InvalidDateTime {
                        value: updated_at_str.clone(),
                    })?,
            };
            documents.push(doc);
        }

        Ok(documents)
    }

    // Delete all documents (for testing/clearing data)
    pub async fn delete_all(&self) -> DbResult<u64> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM trash WHERE kind = 'document'").execute(&mut *tx).await?;
        let result = sqlx::query!("DELETE FROM documents")
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;

        Ok(result.rows_affected())
    }

    /// Search documents with session context for command palette
    /// Returns documents grouped by session association
    /// Supports filtering by: file_filter, path_filter, type_filter, in_filter
    /// Supports negation for all filters via negate flags
    // mirrors the palette filter syntax one-to-one
    #[allow(clippy::too_many_arguments)]
    pub async fn search_with_session_context(
        &self,
        query: &str,
        file_filter: Option<&str>,
        file_negate: bool,
        path_filter: Option<&str>,
        path_negate: bool,
        type_filter: Option<&str>,
        type_negate: bool,
        in_filter: Option<&str>,
        in_negate: bool,
        current_session_id: Option<Uuid>,
    ) -> DbResult<Vec<DocumentSearchResult>> {
        // Build WHERE clauses dynamically
        let mut where_clauses = Vec::new();
        let mut params: Vec<String> = Vec::new();

        // FTS query (if not empty after sanitization)
        let fts_query = if !query.trim().is_empty() {
            Some(crate::core::fts::to_prefix_query(query))
        } else {
            None
        };

        if let Some(ref fts_q) = fts_query
            && !fts_q.is_empty() {
                where_clauses.push("documents_fts MATCH ?".to_string());
                params.push(fts_q.clone());
            }

        // File filter (match title or file_path)
        if let Some(file) = file_filter {
            let pattern = format!("%{}%", file);
            if file_negate {
                where_clauses.push("(d.title NOT LIKE ? AND d.file_path NOT LIKE ?)".to_string());
            } else {
                where_clauses.push("(d.title LIKE ? OR d.file_path LIKE ?)".to_string());
            }
            params.push(pattern.clone());
            params.push(pattern);
        }

        let scope = DocumentScope { path: path_filter, path_negate, type_: type_filter, type_negate, location: in_filter, location_negate: in_negate, current_session_id };
        let Some((scope_clauses, scope_params)) = scope.clauses() else {
            return Ok(Vec::new());
        };
        where_clauses.extend(scope_clauses);
        params.extend(scope_params);

        let where_sql = if where_clauses.is_empty() {
            "1=1".to_string()
        } else {
            where_clauses.join(" AND ")
        };

        // Build query dynamically
        let needs_fts_join = fts_query.as_ref().map(|q| !q.is_empty()).unwrap_or(false);
        let sql = format!(
            r#"
            SELECT DISTINCT d.id, d.title, d.content_type,
                   sd.session_id, s.title as session_name,
                   d.created_at
            FROM live_documents d
            {}
            LEFT JOIN session_documents sd ON d.id = sd.document_id
            LEFT JOIN research_sessions s ON sd.session_id = s.id
            WHERE {}
            ORDER BY d.created_at DESC
            "#,
            if needs_fts_join { "INNER JOIN documents_fts fts ON d.id = fts.id" } else { "" },
            where_sql
        );

        // Execute query with dynamic parameters
        // sql is built from fixed fragments only; user input goes through bind
        let mut query_builder = sqlx::query(sqlx::AssertSqlSafe(sql));
        for param in params {
            query_builder = query_builder.bind(param);
        }

        let rows = query_builder
            .fetch_all(&*self.pool)
            .await?;

        let mut results = Vec::new();
        for row in rows {
            let id_str: String = row.try_get("id")?;
            let title: String = row.try_get("title")?;
            let content_type: String = row.try_get("content_type")?;
            let session_id: Option<String> = row.try_get("session_id").ok();
            let session_name: Option<String> = row.try_get("session_name").ok();
            let created_at_str: String = row.try_get("created_at")?;

            results.push(DocumentSearchResult {
                id: Uuid::parse_str(&id_str).map_err(|_| DatabaseError::InvalidUuid {
                    value: id_str.clone(),
                })?,
                title,
                content_type,
                session_id: session_id.as_deref().and_then(|s| Uuid::parse_str(s).ok()),
                session_name,
                created_at: DateTime::parse_from_rfc3339(&created_at_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .map_err(|_| DatabaseError::InvalidDateTime {
                        value: created_at_str.clone(),
                    })?,
            });
        }

        Ok(results)
    }

    /// Search documents using Full-Text Search (FTS5)
    /// Query is automatically transformed for prefix matching (e.g., "hello" → "hello*")
    pub async fn search(&self, query: &str) -> DbResult<Vec<Document>> {
        if query.trim().is_empty() {
            return Ok(Vec::new());
        }

        // Transform user query to FTS5 prefix search
        let fts_query = crate::core::fts::to_prefix_query(query);

        let rows = sqlx::query_as!(
            DocumentRow,
            r#"
            SELECT d.id, d.title, d.file_path, d.content_type,
                   d.metadata, d.reading_progress, d.created_at, d.updated_at
            FROM live_documents d
            INNER JOIN documents_fts fts ON d.id = fts.id
            WHERE documents_fts MATCH ?
            ORDER BY rank
            "#,
            fts_query
        )
        .fetch_all(&*self.pool)
        .await?;

        let mut documents = Vec::new();
        for row in rows {
            let doc_id = row.id.as_ref().ok_or_else(|| DatabaseError::InvalidUuid {
                value: "null".to_string(),
            })?;
            let created_at_str =
                row.created_at
                    .as_ref()
                    .ok_or_else(|| DatabaseError::InvalidDateTime {
                        value: "null".to_string(),
                    })?;
            let updated_at_str =
                row.updated_at
                    .as_ref()
                    .ok_or_else(|| DatabaseError::InvalidDateTime {
                        value: "null".to_string(),
                    })?;

            let doc = Document {
                id: Uuid::parse_str(doc_id).map_err(|_| DatabaseError::InvalidUuid {
                    value: doc_id.clone(),
                })?,
                title: row.title.ok_or_else(|| DatabaseError::InternalError {
                    message: "Missing title".to_string(),
                })?,
                file_path: row.file_path.ok_or_else(|| DatabaseError::InternalError {
                    message: "Missing file_path".to_string(),
                })?,
                content_type: row.content_type.ok_or_else(|| DatabaseError::InternalError {
                    message: "Missing content_type".to_string(),
                })?,
                metadata: row.metadata,
                reading_progress: row.reading_progress.unwrap_or(0) as i32,
                created_at: DateTime::parse_from_rfc3339(created_at_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .map_err(|_| DatabaseError::InvalidDateTime {
                        value: created_at_str.clone(),
                    })?,
                updated_at: DateTime::parse_from_rfc3339(updated_at_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .map_err(|_| DatabaseError::InvalidDateTime {
                        value: updated_at_str.clone(),
                    })?,
            };
            documents.push(doc);
        }

        Ok(documents)
    }
}

/// Removes a document for good, with what only makes sense while it exists.
pub(super) async fn delete_in_tx(tx: &mut Transaction<'_, Sqlite>, id: &str) -> DbResult<bool> {
    // Its trashed highlights could never be restored, and hold the user's text.
    sqlx::query(
        "DELETE FROM trash WHERE kind = 'highlight' AND json_valid(payload)
           AND json_extract(payload, '$.highlight.document_id') = ?",
    )
    .bind(id)
    .execute(&mut **tx)
    .await?;
    sqlx::query("DELETE FROM trash WHERE kind = 'document' AND id = ?")
        .bind(id)
        .execute(&mut **tx)
        .await?;
    let result = sqlx::query("DELETE FROM documents WHERE id = ?")
        .bind(id)
        .execute(&mut **tx)
        .await?;
    Ok(result.rows_affected() > 0)
}

// Row structs so SQLx maps types correctly: all TEXT fields are Option<String>
#[derive(Debug)]
struct DocumentRow {
    pub id: Option<String>,
    pub title: Option<String>,
    pub file_path: Option<String>,
    pub content_type: Option<String>,
    pub metadata: Option<String>,
    pub reading_progress: Option<i64>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}


#[cfg(test)]
mod hash_tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    #[tokio::test]
    async fn doc_hash_roundtrip() {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let repo = DocumentRepository::new(Arc::new(pool));

        let doc = repo.create_with_metadata("Paper".into(), "a.pdf".into(), "pdf".into(), None).await.unwrap();
        assert_eq!(repo.get_doc_hash(doc.id).await.unwrap(), None);

        repo.set_doc_hash(doc.id, "abc123").await.unwrap();
        assert_eq!(repo.get_doc_hash(doc.id).await.unwrap().as_deref(), Some("abc123"));
        assert_eq!(repo.get_doc_hash(Uuid::new_v4()).await.unwrap(), None);
    }

    #[tokio::test]
    async fn find_by_hash_and_backfill_list() {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let repo = DocumentRepository::new(Arc::new(pool));

        let hashed = repo.create_with_metadata("A".into(), "a.pdf".into(), "pdf".into(), None).await.unwrap();
        let legacy = repo.create_with_metadata("B".into(), "b.pdf".into(), "pdf".into(), None).await.unwrap();
        repo.set_doc_hash(hashed.id, "h1").await.unwrap();

        assert_eq!(repo.find_by_hash("h1").await.unwrap().map(|d| d.id), Some(hashed.id));
        assert!(repo.find_by_hash("missing").await.unwrap().is_none());
        assert_eq!(repo.ids_without_hash().await.unwrap(), vec![(legacy.id, "b.pdf".to_string())]);
    }

    #[tokio::test]
    async fn papers_carry_what_a_reference_can_be_matched_by() {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let pool = Arc::new(pool);
        let repo = DocumentRepository::new(pool.clone());

        let read = repo.create_with_metadata("bert_paper.pdf".into(), "a.pdf".into(), "pdf".into(), None).await.unwrap();
        let unread = repo.create_with_metadata("scan.pdf".into(), "b.pdf".into(), "pdf".into(), None).await.unwrap();
        let trashed = repo.create_with_metadata("old.pdf".into(), "c.pdf".into(), "pdf".into(), None).await.unwrap();
        repo.set_identifiers(read.id, None, Some("1810.04805")).await.unwrap();
        repo.set_paper_title(read.id, "BERT: Pre-training").await.unwrap();
        for (page, text) in [(1, "BERT Jacob Devlin"), (2, "second page")] {
            sqlx::query("INSERT INTO document_pages (document_id, page_number, text) VALUES (?, ?, ?)")
                .bind(read.id.to_string())
                .bind(page)
                .bind(text)
                .execute(&*pool)
                .await
                .unwrap();
        }
        repo.trash(trashed.id).await.unwrap();

        let mut papers = repo.papers().await.unwrap();
        papers.sort_by_key(|p| p.paper_title.is_none());
        assert_eq!(papers.len(), 2);
        assert_eq!(papers[0].id, read.id.to_string());
        assert_eq!(papers[0].paper_title.as_deref(), Some("BERT: Pre-training"));
        assert_eq!(papers[0].arxiv_id.as_deref(), Some("1810.04805"));
        assert_eq!(papers[0].page1, "BERT Jacob Devlin");
        assert_eq!((papers[0].page_count, papers[1].page_count), (2, 0));
        assert_eq!((papers[1].id.clone(), papers[1].page1.as_str()), (unread.id.to_string(), ""));
        // the name shown in the library stays the file name
        assert_eq!(repo.find_by_id(read.id).await.unwrap().unwrap().title, "bert_paper.pdf");
    }

    #[tokio::test]
    async fn identifiers_roundtrip_preserve_existing_and_lookup() {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let repo = DocumentRepository::new(Arc::new(pool));

        let doc = repo.create_with_metadata("Attention".into(), "a.pdf".into(), "pdf".into(), None).await.unwrap();
        assert_eq!(
            repo.get_identifiers(doc.id).await.unwrap(),
            crate::core::identifiers::DocumentIdentifiers::default()
        );

        repo.set_identifiers(doc.id, Some("10.1145/3292500.3330701"), None).await.unwrap();
        repo.set_identifiers(doc.id, None, Some("1706.03762")).await.unwrap();
        assert_eq!(
            repo.get_identifiers(doc.id).await.unwrap(),
            crate::core::identifiers::DocumentIdentifiers {
                doi: Some("10.1145/3292500.3330701".into()),
                arxiv_id: Some("1706.03762".into()),
            }
        );

        assert_eq!(
            repo.find_by_doi("10.1145/3292500.3330701").await.unwrap().map(|d| d.id),
            Some(doc.id)
        );
        assert_eq!(
            repo.find_by_arxiv_id("1706.03762").await.unwrap().map(|d| d.id),
            Some(doc.id)
        );
        assert!(repo.find_by_doi("10.1000/missing").await.unwrap().is_none());
        assert!(repo.find_by_arxiv_id("9999.99999").await.unwrap().is_none());
    }
}
