//! A passage selected in another app, turned into the text of a note.

const TITLE_CHARS: usize = 60;
const SOURCE_TITLE_CHARS: usize = 120;

/// Program file, the name people use, what the program adds to its window titles.
const APPS: [(&str, &str, &str); 8] = [
    ("chrome.exe", "Chrome", " - Google Chrome"),
    ("msedge.exe", "Edge", " - Microsoft Edge"),
    ("firefox.exe", "Firefox", " — Mozilla Firefox"),
    ("vivaldi.exe", "Vivaldi", " - Vivaldi"),
    ("brave.exe", "Brave", " - Brave"),
    ("winword.exe", "Word", " - Word"),
    ("code.exe", "VS Code", " - Visual Studio Code"),
    ("windowsterminal.exe", "Terminal", ""),
];

/// Where a passage came from, as shown to people.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Source {
    pub app: String,
    pub title: String,
}

impl Source {
    pub fn new(program: &str, window_title: &str) -> Self {
        // Edge puts a zero-width space in its own name
        let title = window_title.replace('\u{200b}', "");
        let title = title.trim();
        let known = APPS.iter().find(|(file, ..)| program.eq_ignore_ascii_case(file));
        let (app, title) = match known {
            Some((_, name, suffix)) => {
                let title = title.strip_suffix(suffix).unwrap_or(title);
                let title = if *name == "Edge" { without_edge_extras(title) } else { title };
                (name.to_string(), title)
            }
            None => named_in_title(program, title),
        };
        // a page title must not become a link in the note
        let title = title.replace("[[", "[").replace("]]", "]");
        Self { app, title: shorten(&title, SOURCE_TITLE_CHARS) }
    }

    fn line(&self) -> String {
        [&self.title, &self.app]
            .into_iter()
            .filter(|part| !part.is_empty())
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join(" · ")
    }
}

/// "Paper and 2 more pages - Personal" is the page "Paper".
fn without_edge_extras(title: &str) -> &str {
    let title = match title.rsplit_once(" - ") {
        Some((page, profile)) if matches!(profile, "Personal" | "Work") || profile.starts_with("Profile ") => page,
        _ => title,
    };
    match title.rsplit_once(" and ") {
        Some((page, rest)) if rest.ends_with(" more page") || rest.ends_with(" more pages") => page,
        _ => title,
    }
}

/// Most programs end the window title with their name: "paper.pdf - Foxit PDF Reader".
fn named_in_title<'a>(program: &str, title: &'a str) -> (String, &'a str) {
    let file = program.strip_suffix(".exe").or(program.strip_suffix(".EXE")).unwrap_or(program);
    if let Some((rest, name)) = title.rsplit_once(" - ")
        && name.replace(' ', "").eq_ignore_ascii_case(file)
    {
        return (name.to_string(), rest);
    }
    let mut chars = file.chars();
    let app = chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_default();
    (app, if title.eq_ignore_ascii_case(file) { "" } else { title })
}

/// Tidies what the other app gave but keeps its lines. None when no text is left.
pub fn clean_text(raw: &str) -> Option<String> {
    let mut lines: Vec<String> = Vec::new();
    // Word ends paragraphs with \r and soft line breaks with \u{b}
    for line in raw.replace("\r\n", "\n").split(['\n', '\r', '\u{b}', '\u{c}', '\u{2028}', '\u{2029}']) {
        let line: String = line
            .chars()
            .map(|c| if matches!(c, '\u{a0}' | '\u{7}') { ' ' } else { c })
            .filter(|c| *c == '\t' || !(c.is_control() || matches!(c, '\u{fffc}' | '\u{feff}' | '\u{200b}')))
            .collect();
        let line = line.trim_end();
        // terminals pad the selection with empty lines; one is enough between paragraphs
        if line.is_empty() && lines.last().is_none_or(|last| last.is_empty()) {
            continue;
        }
        lines.push(line.to_string());
    }
    if lines.last().is_some_and(|last| last.is_empty()) {
        lines.pop();
    }
    (!lines.is_empty()).then(|| lines.join("\n"))
}

/// The first words of the passage.
pub fn note_title(text: &str) -> String {
    let first = text
        .lines()
        .map(|line| line.trim_start_matches(|c: char| !c.is_alphanumeric()))
        .find(|line| !line.is_empty())
        .unwrap_or("Captured text");
    // these would break a [[link]] to the note
    shorten(&first.replace(['[', ']', '|'], ""), TITLE_CHARS)
}

/// The passage as a quote, with its source under it.
pub fn note_content(text: &str, source: &Source) -> String {
    let quote = text
        .lines()
        .map(|line| if line.is_empty() { ">".to_string() } else { format!("> {line}") })
        .collect::<Vec<_>>()
        .join("\n");
    match source.line() {
        line if line.is_empty() => quote,
        line => format!("{quote}\n\n{line}"),
    }
}

/// One line of at most `max` characters, cut between words when it can be.
fn shorten(text: &str, max: usize) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let Some((end, _)) = text.char_indices().nth(max) else {
        return text;
    };
    let head = &text[..end];
    let cut = head.rfind(' ').filter(|at| *at > end / 2).unwrap_or(end);
    format!("{}…", head[..cut].trim_end_matches(|c: char| !c.is_alphanumeric()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_lines_and_paragraphs() {
        for (raw, clean) in [
            ("First.\r\n\r\nSecond.\r\n\r\nitem one\r\nitem two", "First.\n\nSecond.\n\nitem one\nitem two"),
            ("Word one.\rWord two.\u{b}same paragraph", "Word one.\nWord two.\nsame paragraph"),
            // Windows Terminal pads lines, VS Code's terminal adds the empty screen
            ("first line      \r\nsecond line     \r\n\r\n\r\n\r\n", "first line\nsecond line"),
            ("fn main() {\n    run();\n}", "fn main() {\n    run();\n}"),
            ("cell\u{7}next\u{a0}one", "cell next one"),
        ] {
            assert_eq!(clean_text(raw).as_deref(), Some(clean));
        }
    }

    #[test]
    fn long_text_is_not_cut() {
        let long = "word ".repeat(20_000);
        assert_eq!(clean_text(&long).unwrap().len(), long.len() - 1);
    }

    #[test]
    fn nothing_readable_is_no_text() {
        for raw in ["", "\r\n", " \t\r\n ", "\u{fffc}"] {
            assert_eq!(clean_text(raw), None, "{raw:?}");
        }
    }

    #[test]
    fn title_is_the_first_words() {
        for (text, title) in [
            ("Attention removes that queue.", "Attention removes that queue."),
            ("• item one\n• item two", "item one"),
            ("## [[Notes]] | draft", "Notes draft"),
            ("***\n\"Go,\" she said", "Go,\" she said"),
            ("=> ->", "Captured text"),
            (
                "Every word can look straight at every other word and decide which ones matter",
                "Every word can look straight at every other word and decide…",
            ),
        ] {
            assert_eq!(note_title(text), title);
        }
        // no spaces to cut at
        assert_eq!(note_title(&"学".repeat(80)), format!("{}…", "学".repeat(60)));
    }

    #[test]
    fn source_uses_names_people_know() {
        for (program, window, app, title) in [
            ("chrome.exe", "How attention works - Google Chrome", "Chrome", "How attention works"),
            ("msedge.exe", "Paper and 2 more pages - Personal - Microsoft\u{200b} Edge", "Edge", "Paper"),
            ("msedge.exe", "War and peace - Microsoft Edge", "Edge", "War and peace"),
            ("WINWORD.EXE", "Thesis.docx - Word", "Word", "Thesis.docx"),
            ("FoxitPDFReader.exe", "bert.pdf - Foxit PDF Reader", "Foxit PDF Reader", "bert.pdf"),
            ("notepad.exe", "todo.txt - Notepad", "Notepad", "todo.txt"),
            ("spotify.exe", "Song - Artist", "Spotify", "Song - Artist"),
            ("slack.exe", "Slack", "Slack", ""),
            ("chrome.exe", "[[Trap]] - Google Chrome", "Chrome", "[Trap]"),
        ] {
            let source = Source::new(program, window);
            assert_eq!((source.app.as_str(), source.title.as_str()), (app, title));
        }
    }

    #[test]
    fn content_is_a_quote_with_its_source() {
        let source = Source { app: "Chrome".into(), title: "How attention works".into() };
        assert_eq!(
            note_content("One.\n\nTwo.", &source),
            "> One.\n>\n> Two.\n\nHow attention works · Chrome"
        );
        let unknown = Source { app: String::new(), title: String::new() };
        assert_eq!(note_content("One.", &unknown), "> One.");
    }
}
