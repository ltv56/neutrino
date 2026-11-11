use serde_json::{json, Map, Value};

// `kind` marks comment-only anchors (no fill); unknown kinds are ignored.
pub fn build_highlight_metadata(color: Option<&str>, kind: Option<&str>) -> Option<String> {
    let mut meta = Map::new();
    if let Some(c) = color {
        meta.insert("color".into(), json!(c));
    }
    if kind == Some("comment") {
        meta.insert("kind".into(), json!("comment"));
    }
    if meta.is_empty() {
        None
    } else {
        Some(Value::Object(meta).to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(s: &str) -> serde_json::Value {
        serde_json::from_str(s).unwrap()
    }

    #[test]
    fn color_only() {
        let m = build_highlight_metadata(Some("#ffff00"), None).unwrap();
        assert_eq!(parse(&m), serde_json::json!({"color": "#ffff00"}));
    }

    #[test]
    fn comment_kind_has_no_color() {
        let m = build_highlight_metadata(None, Some("comment")).unwrap();
        assert_eq!(parse(&m), serde_json::json!({"kind": "comment"}));
    }

    #[test]
    fn nothing_gives_none() {
        assert!(build_highlight_metadata(None, None).is_none());
    }

    #[test]
    fn quotes_in_color_stay_valid_json() {
        let m = build_highlight_metadata(Some(r#"a"b"#), None).unwrap();
        assert_eq!(parse(&m)["color"], r#"a"b"#);
    }

    #[test]
    fn unknown_kind_is_dropped() {
        assert!(build_highlight_metadata(None, Some("weird")).is_none());
    }
}
