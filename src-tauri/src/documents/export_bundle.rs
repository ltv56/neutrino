use crate::core::file_name::{file_stem, markdown_file_name};
use crate::database::bundle::{Bundle, FILE_NAME};
use serde::Deserialize;
use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExportFolder {
    Root,
    Notes,
    Highlights,
}

#[derive(Debug, Deserialize)]
pub struct ExportFile {
    pub folder: ExportFolder,
    pub title: String,
    pub content: String,
}

pub struct ExportPdf {
    pub title: String,
    pub source: PathBuf,
}

#[derive(Debug)]
pub struct Written {
    pub path: PathBuf,
    /// PDFs that are no longer on disk
    pub missing_pdfs: usize,
}

/// Writes everything into a new folder in `parent`. Nothing that was there is touched, and a failure leaves nothing behind.
pub fn write_bundle(parent: &Path, name: &str, files: &[ExportFile], pdfs: &[ExportPdf], data: &Bundle) -> io::Result<Written> {
    write_bundle_with(parent, name, |root| {
        let missing = fill(root, files, pdfs)?;
        std::fs::write(root.join(FILE_NAME), serde_json::to_vec_pretty(data)?)?;
        Ok(missing)
    })
}

fn write_bundle_with(parent: &Path, name: &str, fill: impl FnOnce(&Path) -> io::Result<usize>) -> io::Result<Written> {
    let root = create_new_dir(parent, &file_stem(name))?;
    match fill(&root) {
        Ok(missing_pdfs) => Ok(Written { path: root, missing_pdfs }),
        Err(e) => {
            let _ = std::fs::remove_dir_all(&root);
            Err(e)
        }
    }
}

fn fill(root: &Path, files: &[ExportFile], pdfs: &[ExportPdf]) -> io::Result<usize> {
    let mut taken = HashSet::new();
    for file in files {
        let dir = match file.folder {
            ExportFolder::Root => root.to_path_buf(),
            ExportFolder::Notes => root.join("Notes"),
            ExportFolder::Highlights => root.join("Highlights"),
        };
        std::fs::create_dir_all(&dir)?;
        std::fs::write(free_path(&mut taken, &dir, &markdown_file_name(&file.title)), &file.content)?;
    }
    let mut missing = 0;
    for pdf in pdfs {
        if !pdf.source.is_file() {
            missing += 1;
            continue;
        }
        let dir = root.join("PDFs");
        std::fs::create_dir_all(&dir)?;
        std::fs::copy(&pdf.source, free_path(&mut taken, &dir, &format!("{}.pdf", file_stem(&pdf.title))))?;
    }
    Ok(missing)
}

fn create_new_dir(parent: &Path, stem: &str) -> io::Result<PathBuf> {
    let mut n = 1;
    loop {
        let path = parent.join(if n == 1 { stem.to_string() } else { format!("{stem} ({n})") });
        match std::fs::create_dir(&path) {
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists && n < 1000 => n += 1,
            result => return result.map(|()| path),
        }
    }
}

// Windows and macOS take "A.md" and "a.md" for the same file
fn free_path(taken: &mut HashSet<String>, dir: &Path, name: &str) -> PathBuf {
    let (stem, extension) = name.rsplit_once('.').unwrap_or((name, ""));
    let mut path = dir.join(name);
    let mut n = 2;
    while !taken.insert(path.to_string_lossy().to_lowercase()) {
        path = dir.join(format!("{stem} ({n}).{extension}"));
        n += 1;
    }
    path
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Scratch(PathBuf);
    impl Scratch {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("neutrino-export-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir(&dir).unwrap();
            Self(dir)
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn file(folder: ExportFolder, title: &str, content: &str) -> ExportFile {
        ExportFile { folder, title: title.into(), content: content.into() }
    }

    fn read(root: &Path, name: &str) -> String {
        std::fs::read_to_string(root.join(name)).unwrap()
    }

    #[test]
    fn puts_each_kind_in_its_folder() {
        let dir = Scratch::new();
        let source = dir.0.join("stored.pdf");
        std::fs::write(&source, "pdf").unwrap();
        let files = [file(ExportFolder::Notes, "Idea", "a"), file(ExportFolder::Highlights, "bert", "b"), file(ExportFolder::Root, "All", "c")];
        let written = write_bundle(&dir.0, "Review", &files, &[ExportPdf { title: "bert".into(), source }], &Bundle::default()).unwrap();
        assert_eq!(written.path, dir.0.join("Review"));
        assert_eq!(written.missing_pdfs, 0);
        assert_eq!(read(&written.path, "Notes/Idea.md"), "a");
        assert_eq!(read(&written.path, "Highlights/bert.md"), "b");
        assert_eq!(read(&written.path, "All.md"), "c");
        assert_eq!(read(&written.path, "PDFs/bert.pdf"), "pdf");
        assert!(written.path.join(FILE_NAME).is_file());
    }

    #[test]
    fn never_writes_into_a_folder_that_exists() {
        let dir = Scratch::new();
        std::fs::create_dir(dir.0.join("Review")).unwrap();
        std::fs::write(dir.0.join("Review/mine.md"), "mine").unwrap();
        let written = write_bundle(&dir.0, "Review", &[file(ExportFolder::Root, "mine", "new")], &[], &Bundle::default()).unwrap();
        assert_eq!(written.path, dir.0.join("Review (2)"));
        assert_eq!(read(&dir.0, "Review/mine.md"), "mine");
    }

    #[test]
    fn keeps_every_file_when_titles_clash() {
        let dir = Scratch::new();
        let files = [file(ExportFolder::Notes, "Plan", "1"), file(ExportFolder::Notes, "plan", "2"), file(ExportFolder::Notes, "Plan?", "3")];
        let root = write_bundle(&dir.0, "R", &files, &[], &Bundle::default()).unwrap().path;
        assert_eq!(read(&root, "Notes/Plan.md"), "1");
        assert_eq!(read(&root, "Notes/plan (2).md"), "2");
        assert_eq!(read(&root, "Notes/Plan (3).md"), "3");
    }

    #[test]
    fn a_title_cannot_lead_out_of_the_folder() {
        let dir = Scratch::new();
        let root = write_bundle(&dir.0, "../../R", &[file(ExportFolder::Notes, "..\\..\\evil", "x")], &[], &Bundle::default()).unwrap().path;
        assert_eq!(root.parent(), Some(dir.0.as_path()));
        let names: Vec<_> = std::fs::read_dir(root.join("Notes")).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names.len(), 1);
        assert_eq!(std::fs::read_dir(&dir.0).unwrap().count(), 1);
    }

    #[test]
    fn a_pdf_that_is_gone_is_counted_not_fatal() {
        let dir = Scratch::new();
        let gone = ExportPdf { title: "gone".into(), source: dir.0.join("nope.pdf") };
        let written = write_bundle(&dir.0, "R", &[file(ExportFolder::Notes, "a", "a")], &[gone], &Bundle::default()).unwrap();
        assert_eq!(written.missing_pdfs, 1);
        assert!(written.path.join("Notes/a.md").is_file());
    }

    #[test]
    fn a_failure_halfway_leaves_nothing_behind() {
        let dir = Scratch::new();
        std::fs::write(dir.0.join("other.txt"), "mine").unwrap();
        let result = write_bundle_with(&dir.0, "R", |root| {
            std::fs::write(root.join("first.md"), "x")?;
            Err(io::Error::other("disk full"))
        });
        assert!(result.is_err());
        assert!(!dir.0.join("R").exists());
        assert!(dir.0.join("other.txt").is_file());
    }
}
