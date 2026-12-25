//! A passage selected in another app, turned into the text of a note.

use super::overlay::Rect;

const TITLE_CHARS: usize = 60;
const SOURCE_TITLE_CHARS: usize = 120;
const PREVIEW_CHARS: usize = 400;
const SEPARATOR: &str = " · ";

/// Program file, the name people use, what the program adds to its window titles.
const APPS: [(&str, &str, &str); 9] = [
    ("chrome.exe", "Chrome", " - Google Chrome"),
    ("msedge.exe", "Edge", " - Microsoft Edge"),
    ("firefox.exe", "Firefox", " — Mozilla Firefox"),
    ("zen.exe", "Zen", " — Zen Browser"),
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

/// The note that collects the passages of one source.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceNote {
    pub title: String,
    /// Its first line when it is new. The note also remembers it apart from its text, so the user can edit that line.
    pub heading: String,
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
                let title = match *name {
                    "Edge" => without_edge_extras(title),
                    // "draft.docx  -  Protected View": the mode changes while the document is open
                    "Word" => title.split("  -  ").next().unwrap_or(title),
                    _ => title,
                };
                (name.to_string(), title)
            }
            None => named_in_title(program, title),
        };
        let title = without_count(title);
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
            .join(SEPARATOR)
    }

    pub fn note(&self) -> SourceNote {
        let line = self.line();
        SourceNote {
            title: note_title(if self.title.is_empty() { &self.app } else { &self.title }),
            heading: if line.is_empty() { "Unknown source".into() } else { line },
        }
    }
}

/// "(3) Chat" is the page "Chat" with three new messages. A year stays.
fn without_count(title: &str) -> &str {
    let Some((count, page)) = title.strip_prefix('(').and_then(|rest| rest.split_once(") ")) else { return title };
    let digits = count.strip_suffix('+').unwrap_or(count);
    let is_count = (1..=3).contains(&digits.len()) && digits.chars().all(|c| c.is_ascii_digit());
    if is_count { page.trim_start() } else { title }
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
    for line in word_rows(&raw.replace("\r\n", "\n")).split(['\n', '\r', '\u{b}', '\u{c}', '\u{2028}', '\u{2029}']) {
        let line: String = line
            .chars()
            .map(|c| if c == '\u{a0}' { ' ' } else { c })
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

/// Word ends a table cell with \u{7} and a row with one more. An empty cell inside a row looks like the end of it.
fn word_rows(text: &str) -> String {
    let mut text = text.to_string();
    // empty cells at the end of a row
    while text.contains("\u{7}\u{7}\u{7}") {
        text = text.replace("\u{7}\u{7}\u{7}", "\u{7}\u{7}");
    }
    text.replace("\u{7}\u{7}", "\n").replace('\u{7}', "\t")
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

/// The passage as a quote, and the reader's thought about it.
pub fn passage_block(text: &str, thought: &str) -> String {
    let quote = text
        .lines()
        .map(|line| if line.is_empty() { ">".to_string() } else { format!("> {line}") })
        .collect::<Vec<_>>()
        .join("\n");
    paragraphs(&[&quote, thought])
}

/// A note of one passage, with its source at the end.
pub fn note_content(text: &str, source: &Source, thought: &str) -> String {
    paragraphs(&[&passage_block(text, thought), &source.line()])
}

pub fn with_passage(content: &str, block: &str) -> String {
    paragraphs(&[content.trim_end(), block])
}

/// None when the passage is not there as it was written.
pub fn without_passage(content: &str, block: &str) -> Option<String> {
    replace_block(content, block, "")
}

/// What the note says once `thought` is written under its passage. `written` is the passage and the thought it has now.
/// When the user has changed them the thought goes to the end.
pub fn with_thought(content: &str, written: Option<(&str, &str)>, thought: &str) -> String {
    let in_place = written
        .and_then(|(text, before)| replace_block(content, &passage_block(text, before), &passage_block(text, thought)));
    in_place.unwrap_or_else(|| if thought.is_empty() { content.to_string() } else { with_passage(content, thought) })
}

/// What a list shows of a captured note.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Preview {
    pub text: String,
    pub source: Option<String>,
}

/// The start of the first passage, line by line, and where it is from. `heading` is the source of a note that collects passages.
pub fn preview(content: &str, heading: Option<&str>) -> Preview {
    let quote = content.lines().skip_while(|line| !line.starts_with('>')).map_while(|line| line.strip_prefix('>'));
    let passage = quote.collect::<Vec<_>>().join("\n");
    let text = if passage.trim().is_empty() { content } else { &passage };
    // the user can have written under it since
    let last = content.lines().rfind(|line| !line.trim().is_empty());
    let source = heading.or(last.filter(|line| !line.starts_with('>') && line.contains(SEPARATOR)));
    let lines: Vec<String> = text.lines().map(one_line).filter(|line| !line.is_empty()).collect();
    Preview { text: cut(&lines.join("\n"), PREVIEW_CHARS), source: source.map(str::to_string) }
}

/// Puts `new` where the paragraphs `old` are, the last ones when they are there twice.
fn replace_block(content: &str, old: &str, new: &str) -> Option<String> {
    let (before, after) = content.rmatch_indices(old).find_map(|(at, _)| {
        let (before, after) = (&content[..at], &content[at + old.len()..]);
        let is_whole =
            (before.is_empty() || before.ends_with("\n\n")) && (after.trim().is_empty() || after.starts_with("\n\n"));
        is_whole.then_some((before, after))
    })?;
    Some(paragraphs(&[before.trim_end_matches('\n'), new, after.trim_start_matches('\n')]))
}

fn paragraphs(parts: &[&str]) -> String {
    parts.iter().filter(|part| !part.is_empty()).copied().collect::<Vec<_>>().join("\n\n")
}

/// One line of at most `max` characters, cut between words when it can be.
fn shorten(text: &str, max: usize) -> String {
    cut(&one_line(text), max)
}

fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn cut(text: &str, max: usize) -> String {
    let Some((end, _)) = text.char_indices().nth(max) else {
        return text.to_string();
    };
    let head = &text[..end];
    let cut = head.rfind(char::is_whitespace).filter(|at| *at > end / 2).unwrap_or(end);
    format!("{}…", head[..cut].trim_end_matches(|c: char| !c.is_alphanumeric()))
}

/// True when things next to each other on the screen came as lines of their own, like the cells
/// of a table. `pieces` are the places of the text on the screen.
pub fn splits_rows(text: &str, pieces: &[Rect]) -> bool {
    let mut pieces = pieces.to_vec();
    pieces.sort_by_key(|piece| piece.top);
    let mut rows = 0;
    let mut row_bottom = i32::MIN;
    for piece in pieces {
        if piece.center().1 >= row_bottom {
            rows += 1;
            row_bottom = piece.bottom;
        }
    }
    let lines = text.lines().filter(|line| !line.trim().is_empty()).count();
    rows > 0 && rows < lines
}

/// Puts the cells of a table back into rows, with tabs between them as copying does. None when the
/// places do not make clear which cell belongs where: a cell of several lines, or a missing one.
pub fn join_rows(text: &str, pieces: &[Rect]) -> Option<String> {
    let cells: Vec<&str> = text.lines().map(str::trim).filter(|cell| !cell.is_empty()).collect();
    if cells.len() != pieces.len() {
        return None;
    }
    let mut rows: Vec<Vec<&str>> = Vec::new();
    let mut before: Option<Rect> = None;
    for (cell, &piece) in cells.into_iter().zip(pieces) {
        let height = piece.center().1;
        let is_beside = before.is_some_and(|b| piece.left >= b.right && b.top < height && height < b.bottom);
        match rows.last_mut() {
            Some(row) if is_beside => row.push(cell),
            _ => rows.push(vec![cell]),
        }
        before = Some(piece);
    }
    let is_even = rows.windows(2).all(|pair| pair[0].len() == pair[1].len());
    (is_even && !rows.is_empty()).then(|| rows.iter().map(|row| row.join("\t")).collect::<Vec<_>>().join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn piece(left: i32, top: i32, width: i32) -> Rect {
        Rect { left, top, right: left + width, bottom: top + 20 }
    }

    #[test]
    fn notices_a_table_that_lost_its_rows() {
        let table = [piece(0, 0, 10), piece(100, 0, 80), piece(300, 2, 60), piece(0, 40, 10), piece(100, 40, 90), piece(300, 42, 70)];
        assert!(splits_rows("7\nGroups\nShown\n8\nMessages\nPartly", &table));
        assert!(!splits_rows("7\tGroups\tShown\n8\tMessages\tPartly", &table));
    }

    #[test]
    fn a_table_from_word_keeps_its_rows() {
        let raw = "Before.\rModel\u{7}Cost\u{7}\u{7}Sparse\u{7}\u{7}\u{7}Dense\u{7}High\u{7}\u{7}After.";
        assert_eq!(clean_text(raw).unwrap(), "Before.\nModel\tCost\nSparse\nDense\tHigh\nAfter.");
        assert_eq!(clean_text("Model\u{7}Cost\u{7}\u{7}").unwrap(), "Model\tCost");
    }

    #[test]
    fn a_word_document_has_one_name_in_every_mode() {
        for mode in ["", "  -  Compatibility Mode", "  -  Protected View", "  -  Read-Only  -  Compatibility Mode"] {
            let source = Source::new("WINWORD.EXE", &format!("Thesis - draft.docx{mode} - Word"));
            assert_eq!(source.line(), "Thesis - draft.docx · Word", "{mode}");
        }
    }

    #[test]
    fn zen_is_named_once() {
        assert_eq!(Source::new("zen.exe", "Paper — Zen Browser").line(), "Paper · Zen");
    }

    #[test]
    fn a_thought_goes_between_the_quote_and_the_source() {
        let source = Source { app: "Chrome".into(), title: "Paper".into() };
        let saved = note_content("One.", &source, "");
        let first = with_thought(&saved, Some(("One.", "")), "Compare with sparse attention");
        assert_eq!(first, "> One.\n\nCompare with sparse attention\n\nPaper · Chrome");
        // written again from the same card: replaced, not added
        let second = with_thought(&first, Some(("One.", "Compare with sparse attention")), "Check the cost");
        assert_eq!(second, "> One.\n\nCheck the cost\n\nPaper · Chrome");
        assert_eq!(with_thought(&second, Some(("One.", "Check the cost")), ""), saved);
    }

    #[test]
    fn a_thought_never_replaces_what_was_typed_in_the_editor() {
        let edited = "> One.\n\nPaper · Chrome\n\nmy own words";
        let expected = "> One.\n\nWhy?\n\nPaper · Chrome\n\nmy own words";
        assert_eq!(with_thought(edited, Some(("One.", "")), "Why?"), expected);
        // the passage or the thought was changed
        let at_the_end = "> One.\n\nPaper · Chrome\n\nmy own words\n\nWhy?";
        assert_eq!(with_thought(edited, Some(("Two.", "")), "Why?"), at_the_end);
        assert_eq!(with_thought(edited, Some(("One.", "Old")), "Why?"), at_the_end);
        assert_eq!(with_thought(edited, None, "Why?"), at_the_end);
        assert_eq!(with_thought(edited, None, ""), edited);
    }

    #[test]
    fn one_note_collects_the_passages_of_a_source() {
        let note = Source::new("chrome.exe", "How attention works? - Google Chrome").note();
        assert_eq!((note.title.as_str(), note.heading.as_str()), ("How attention works?", "How attention works? · Chrome"));

        let one = with_passage(&note.heading, &passage_block("One.", ""));
        let two = with_passage(&one, &passage_block("Two.\n\nThree.", ""));
        assert_eq!(two, "How attention works? · Chrome\n\n> One.\n\n> Two.\n>\n> Three.");
        let thought = with_thought(&two, Some(("One.", "")), "Why?");
        assert_eq!(thought, "How attention works? · Chrome\n\n> One.\n\nWhy?\n\n> Two.\n>\n> Three.");

        assert_eq!(without_passage(&thought, &passage_block("One.", "Why?")).unwrap(), "How attention works? · Chrome\n\n> Two.\n>\n> Three.");
        assert_eq!(without_passage(&one, &passage_block("One.", "")).unwrap(), note.heading);
    }

    #[test]
    fn a_list_shows_the_passage_and_its_source() {
        let shown = |content: &str, heading: Option<&str>| {
            let Preview { text, source } = preview(content, heading);
            (text, source)
        };
        let source = Source { app: "Chrome".into(), title: "Paper".into() };
        let from_paper = Some("Paper · Chrome".to_string());
        let saved = note_content("One `row`.\n\nTwo.", &source, "");
        assert_eq!(shown(&saved, None), ("One `row`.\nTwo.".into(), from_paper.clone()));
        // the cells of a table row are divided by tabs
        assert_eq!(shown("> 8\tMessages\tsome\n>\n> 9\tLedger", None).0, "8 Messages some\n9 Ledger");
        let thought = note_content("One.", &source, "Why?");
        assert_eq!(shown(&thought, None), ("One.".into(), from_paper.clone()));
        let collected = with_passage(&with_passage("Paper · Chrome", "> One."), "> Two.");
        assert_eq!(shown(&collected, Some("Paper · Chrome")), ("One.".into(), from_paper));

        // edited since: the last line is the user's own, and the quote can be gone
        assert_eq!(shown("> One.\n\nPaper · Chrome\n\nmy own words", None), ("One.".into(), None));
        assert_eq!(shown("my own words", None), ("my own words".into(), None));
        assert_eq!(shown("", None), (String::new(), None));
        // a quote with the same sign in it is not a source
        assert_eq!(shown("> One · two", None), ("One · two".into(), None));

        let long = shown(&passage_block(&"word ".repeat(500), ""), None).0;
        assert!(long.chars().count() <= PREVIEW_CHARS + 1 && long.ends_with('…'));
    }

    #[test]
    fn only_the_passage_just_saved_is_taken_out() {
        let twice = "Paper · Chrome\n\n> One.\n\nmine\n\n> One.\n\nalso mine\n";
        assert_eq!(without_passage(twice, "> One.").unwrap(), "Paper · Chrome\n\n> One.\n\nmine\n\nalso mine\n");
        // a part of a longer quote is another passage
        for content in ["> One.\n> Two.", "> Zero.\n> One.", "> One. And more"] {
            assert_eq!(without_passage(content, "> One."), None, "{content}");
        }
    }

    #[test]
    fn a_page_keeps_its_note_when_it_only_counts_messages() {
        let title = |window: &str| Source::new("chrome.exe", window).title;
        assert_eq!([title("(3) Chat"), title("(99+) Chat"), title("Chat")], ["Chat", "Chat", "Chat"]);
        for stays in ["(2019) Results", "(a) Results", "(3)", "()  x"] {
            assert_eq!(title(stays), stays.split_whitespace().collect::<Vec<_>>().join(" "));
        }
        // nothing known about the window
        let unknown = Source::new("", "").note();
        assert_eq!((unknown.title.as_str(), unknown.heading.as_str()), ("Captured text", "Unknown source"));
        let terminal = Source { app: "Terminal".into(), title: String::new() }.note();
        assert_eq!((terminal.title.as_str(), terminal.heading.as_str()), ("Terminal", "Terminal"));
    }

    #[test]
    fn puts_cells_back_into_rows() {
        let two_rows = [piece(0, 0, 10), piece(100, 0, 80), piece(300, 2, 60), piece(0, 40, 10), piece(100, 40, 90), piece(300, 42, 70)];
        let cells = "7\r\nGroups\r\nShown\r\n8\r\nMessages\r\nPartly";
        assert_eq!(join_rows(cells, &two_rows).as_deref(), Some("7\tGroups\tShown\n8\tMessages\tPartly"));
        // a wrapped cell has two places
        assert_eq!(join_rows("7\nGroups\nShown\n8\nMessages", &two_rows), None);
        // the second row has an empty cell: which one is not known
        assert_eq!(join_rows("7\nGroups\nShown\n8\nPartly", &two_rows[..5]), None);
        assert_eq!(join_rows("", &[]), None);
    }

    #[test]
    fn plain_paragraphs_have_their_rows() {
        // one paragraph over three rows, with a bold word in the second
        let wrapped = [piece(0, 0, 500), piece(0, 24, 200), piece(200, 24, 60), piece(260, 24, 240), piece(0, 48, 90)];
        assert!(!splits_rows("One long paragraph", &wrapped));
        assert!(!splits_rows("Title\n\nFirst\nSecond", &[piece(0, 0, 90), piece(0, 40, 90), piece(0, 60, 90)]));
        assert!(!splits_rows("No\nplaces\nknown", &[]));
    }

    #[test]
    fn keeps_lines_and_paragraphs() {
        for (raw, clean) in [
            ("First.\r\n\r\nSecond.\r\n\r\nitem one\r\nitem two", "First.\n\nSecond.\n\nitem one\nitem two"),
            ("Word one.\rWord two.\u{b}same paragraph", "Word one.\nWord two.\nsame paragraph"),
            // Windows Terminal pads lines, VS Code's terminal adds the empty screen
            ("first line      \r\nsecond line     \r\n\r\n\r\n\r\n", "first line\nsecond line"),
            ("fn main() {\n    run();\n}", "fn main() {\n    run();\n}"),
            ("cell\u{7}next\u{a0}one", "cell\tnext one"),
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
            note_content("One.\n\nTwo.", &source, ""),
            "> One.\n>\n> Two.\n\nHow attention works · Chrome"
        );
        let unknown = Source { app: String::new(), title: String::new() };
        assert_eq!(note_content("One.", &unknown, ""), "> One.");
        assert_eq!(note_content("One.", &unknown, "Why?"), "> One.\n\nWhy?");
    }
}
