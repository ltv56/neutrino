use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::OnceLock;
use tauri::{AppHandle, Manager};
use tiny_http::{Response, Server, Header, StatusCode};

pub const SERVER_PORT: u16 = 43572;

static ADDRESS: OnceLock<String> = OnceLock::new();

// Where this instance really serves. The frontend asks for it instead of probing,
// so a second running app cannot be mistaken for this one.
pub fn address() -> Option<&'static str> {
    ADDRESS.get().map(String::as_str)
}

// A new secret each run. Without it any program on the machine could read the PDFs:
// only browsers send an Origin.
fn new_token() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

/// The document of a "/<token>/documents/<id>" request, None without the right token.
fn requested_document<'a>(url_path: &'a str, token: &str) -> Option<&'a str> {
    url_path.strip_prefix('/')?.strip_prefix(token)?.strip_prefix("/documents/")
}

pub fn bind_in_range(base: u16, count: u16) -> Option<(Server, u16)> {
    (base..base + count).find_map(|port| {
        match Server::http(format!("127.0.0.1:{}", port)) {
            Ok(server) => Some((server, port)),
            Err(e) => {
                log::warn!("[HTTP Server] Port {} busy ({})", port, e);
                None
            }
        }
    })
}

pub fn start_http_server(app: AppHandle) {
    let (server, actual_port) = match bind_in_range(SERVER_PORT, 10) {
        Some(found) => found,
        None => {
            log::error!("[HTTP Server] Failed to start: All ports {} to {} are busy", SERVER_PORT, SERVER_PORT + 9);
            log::error!("[HTTP Server] PDF streaming will not work. Please close other instances.");
            return;
        }
    };
    let token = new_token();
    if ADDRESS.set(format!("http://localhost:{actual_port}/{token}")).is_err() {
        log::error!("[HTTP Server] Already running");
        return;
    }

    std::thread::spawn(move || {
        let addr = format!("127.0.0.1:{}", actual_port);
        log::info!("[HTTP Server] Started on http://{}", addr);
        log::info!("[HTTP Server] Security: token per run + Origin (tauri:// and localhost dev)");

        for request in server.incoming_requests() {
            let app_handle = app.clone();

            // Parse the request path
            let url_path = request.url().to_string();
            // Security: Check Origin header (accept tauri:// and localhost dev server)
            let origin = request.headers().iter()
                .find(|h| h.field.equiv("Origin"))
                .map(|h| h.value.as_str());

            if let Some(origin_value) = origin {
                let is_valid_origin = origin_value.starts_with("tauri://")
                    || origin_value.starts_with("http://tauri.localhost")
                    || origin_value.starts_with("http://localhost:"); // Dev server

                if !is_valid_origin {
                    log::error!("[HTTP Server] Rejected request from unauthorized origin: {}", origin_value);
                    let response = Response::from_string("Forbidden: Invalid origin")
                        .with_status_code(StatusCode(403));
                    let _ = request.respond(response);
                    continue;
                }
            }

            // Handle CORS preflight (OPTIONS)
            if request.method().as_str() == "OPTIONS" {
                // Echo back the origin for dev/prod compatibility
                let cors_origin = origin.unwrap_or("tauri://localhost");

                let response = Response::from_string("")
                    .with_status_code(StatusCode(204))
                    .with_header(Header::from_bytes(&b"Access-Control-Allow-Origin"[..], cors_origin.as_bytes()).unwrap())
                    .with_header(Header::from_bytes(&b"Access-Control-Allow-Methods"[..], &b"GET, OPTIONS"[..]).unwrap())
                    .with_header(Header::from_bytes(&b"Access-Control-Allow-Headers"[..], &b"Range, Content-Type"[..]).unwrap())
                    .with_header(Header::from_bytes(&b"Access-Control-Max-Age"[..], &b"86400"[..]).unwrap());
                let _ = request.respond(response);
                continue;
            }

            let Some(document_id) = requested_document(&url_path, &token) else {
                let response = Response::from_string("Not Found")
                    .with_status_code(StatusCode(404));
                let _ = request.respond(response);
                continue;
            };

            // Get the document file path from database
            let file_path = match get_document_path(&app_handle, document_id) {
                Ok(Some(path)) => path,
                Ok(None) => {
                    let response = Response::from_string("Document not found")
                        .with_status_code(StatusCode(404));
                    let _ = request.respond(response);
                    continue;
                }
                Err(e) => {
                    log::error!("[HTTP Server] Error getting document path: {}", e);
                    let response = Response::from_string("Internal Server Error")
                        .with_status_code(StatusCode(500));
                    let _ = request.respond(response);
                    continue;
                }
            };

            if !file_path.exists() {
                let response = Response::from_string("File not found")
                    .with_status_code(StatusCode(404));
                let _ = request.respond(response);
                continue;
            }

            // Open the file
            let mut file = match File::open(&file_path) {
                Ok(f) => f,
                Err(e) => {
                    log::error!("[HTTP Server] Error opening file: {}", e);
                    let response = Response::from_string("Internal Server Error")
                        .with_status_code(StatusCode(500));
                    let _ = request.respond(response);
                    continue;
                }
            };

            let file_size = match file.metadata() {
                Ok(m) => m.len(),
                Err(e) => {
                    log::error!("[HTTP Server] Error getting file metadata: {}", e);
                    let response = Response::from_string("Internal Server Error")
                        .with_status_code(StatusCode(500));
                    let _ = request.respond(response);
                    continue;
                }
            };

            // CORS origin for responses (echo back the validated origin)
            let cors_origin = origin.unwrap_or("tauri://localhost");

            // Check for Range header
            let range_header = request.headers().iter()
                .find(|h| h.field.equiv("Range"));

            match range_header {
                Some(range) => {
                    // Parse range header (e.g., "bytes=0-1023")
                    let range_str = range.value.as_str();
                    if let Some((start, end)) = parse_range(range_str, file_size) {
                        let content_length = end - start + 1;

                        // Seek to start position
                        if let Err(e) = file.seek(SeekFrom::Start(start)) {
                            log::error!("[HTTP Server] Error seeking file: {}", e);
                            let response = Response::from_string("Internal Server Error")
                                .with_status_code(StatusCode(500));
                            let _ = request.respond(response);
                            continue;
                        }

                        log::debug!("[HTTP Server] Serving range: {}-{}/{} ({} bytes)", start, end, file_size, content_length);

                        // Return 206 Partial Content
                        let response = Response::new(StatusCode(206), vec![], file.take(content_length), Some(content_length as usize), None)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/pdf"[..]).unwrap())
                            .with_header(Header::from_bytes(&b"Accept-Ranges"[..], &b"bytes"[..]).unwrap())
                            .with_header(Header::from_bytes(
                                &b"Content-Range"[..],
                                format!("bytes {}-{}/{}", start, end, file_size).as_bytes()
                            ).unwrap())
                            .with_header(Header::from_bytes(
                                &b"Content-Length"[..],
                                content_length.to_string().as_bytes()
                            ).unwrap())
                            .with_header(Header::from_bytes(&b"Access-Control-Allow-Origin"[..], cors_origin.as_bytes()).unwrap())
                            .with_header(Header::from_bytes(&b"Access-Control-Expose-Headers"[..], &b"Content-Range,Content-Length"[..]).unwrap());

                        let _ = request.respond(response);
                    } else {
                        // Invalid range
                        let response = Response::from_string("Range Not Satisfiable")
                            .with_status_code(StatusCode(416))
                            .with_header(Header::from_bytes(
                                &b"Content-Range"[..],
                                format!("bytes */{}", file_size).as_bytes()
                            ).unwrap());
                        let _ = request.respond(response);
                    }
                }
                None => {
                    // No range header, return full file
                    log::debug!("[HTTP Server] Serving full file: {} bytes", file_size);

                    let response = Response::new(StatusCode(200), vec![], file, Some(file_size as usize), None)
                        .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/pdf"[..]).unwrap())
                        .with_header(Header::from_bytes(&b"Accept-Ranges"[..], &b"bytes"[..]).unwrap())
                        .with_header(Header::from_bytes(
                            &b"Content-Length"[..],
                            file_size.to_string().as_bytes()
                        ).unwrap())
                        .with_header(Header::from_bytes(&b"Access-Control-Allow-Origin"[..], cors_origin.as_bytes()).unwrap())
                        .with_header(Header::from_bytes(&b"Access-Control-Expose-Headers"[..], &b"Content-Length"[..]).unwrap());

                    let _ = request.respond(response);
                }
            }
        }
    });
}

fn parse_range(range_str: &str, file_size: u64) -> Option<(u64, u64)> {
    if file_size == 0 {
        return None;
    }
    let range_part = range_str.strip_prefix("bytes=")?;
    let (first, last) = range_part.split_once('-')?;
    let last_byte = file_size - 1;

    let (start, end) = if first.is_empty() {
        // bytes=-500: last 500 bytes
        let suffix: u64 = last.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        (file_size.saturating_sub(suffix), last_byte)
    } else {
        let start: u64 = first.parse().ok()?;
        let end = if last.is_empty() { last_byte } else { last.parse::<u64>().ok()?.min(last_byte) };
        (start, end)
    };

    if start > end || start >= file_size {
        return None;
    }
    Some((start, end))
}

async fn lookup_document_path(
    pool: &sqlx::SqlitePool,
    document_id: &str,
) -> Result<Option<PathBuf>, sqlx::Error> {
    let row = sqlx::query_as::<_, (String,)>("SELECT file_path FROM live_documents WHERE id = ?")
        .bind(document_id)
        .fetch_optional(pool)
        .await?;
    Ok(row.map(|(file_path,)| PathBuf::from(file_path)))
}

fn get_document_path(app: &AppHandle, document_id: &str) -> Result<Option<PathBuf>, String> {
    use crate::database::Database;

    let db = app.state::<Database>();

    tauri::async_runtime::block_on(lookup_document_path(db.pool(), document_id))
        .map_err(|e| format!("Database error: {}", e))
}

#[cfg(test)]
mod tests {
    use super::{bind_in_range, new_token, parse_range, requested_document};

    #[test]
    fn serves_only_paths_with_the_token() {
        let token = new_token();
        assert_eq!(token.len(), 64);
        assert_ne!(token, new_token());
        assert_eq!(requested_document(&format!("/{token}/documents/a-1"), &token), Some("a-1"));
        for path in ["/documents/a-1".to_string(), format!("/{}/documents/a-1", new_token()), format!("/{token}"), "//documents/a-1".into(), String::new()] {
            assert_eq!(requested_document(&path, &token), None, "{path}");
        }
    }

    #[test]
    fn bind_skips_a_busy_port_and_reports_the_one_it_took() {
        let base = 47100;
        let _busy = std::net::TcpListener::bind(("127.0.0.1", base)).unwrap();
        let (_server, port) = bind_in_range(base, 3).unwrap();
        assert_eq!(port, base + 1);
    }

    #[test]
    fn bind_gives_up_when_the_whole_range_is_busy() {
        let base = 47200;
        let _a = std::net::TcpListener::bind(("127.0.0.1", base)).unwrap();
        let _b = std::net::TcpListener::bind(("127.0.0.1", base + 1)).unwrap();
        assert!(bind_in_range(base, 2).is_none());
    }

    #[test]
    fn zero_byte_file_has_no_satisfiable_range() {
        assert_eq!(parse_range("bytes=0-", 0), None);
        assert_eq!(parse_range("bytes=0-10", 0), None);
        assert_eq!(parse_range("bytes=-5", 0), None);
    }

    #[test]
    fn explicit_and_open_ranges() {
        assert_eq!(parse_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range("bytes=900-", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=900-5000", 1000), Some((900, 999)));
    }

    #[test]
    fn suffix_range() {
        assert_eq!(parse_range("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=-5000", 1000), Some((0, 999)));
    }

    #[test]
    fn rejects_bad_ranges() {
        assert_eq!(parse_range("bytes=1000-", 1000), None);
        assert_eq!(parse_range("bytes=50-10", 1000), None);
        assert_eq!(parse_range("items=0-1", 1000), None);
        assert_eq!(parse_range("bytes=a-b", 1000), None);
        assert_eq!(parse_range("bytes=0-1,5-9", 1000), None);
    }

    #[tokio::test]
    async fn lookup_document_path_returns_none_for_missing_id() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();

        let missing = super::lookup_document_path(&pool, "does-not-exist").await.unwrap();
        assert!(missing.is_none());
    }
}
