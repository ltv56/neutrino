export interface PdfTextItemLike {
  str?: string;
  hasEOL?: boolean;
}

export interface PdfTextContentLike {
  items: ReadonlyArray<PdfTextItemLike | object>;
}

export interface PdfPageLike {
  getTextContent: () => Promise<PdfTextContentLike>;
}

export interface PdfDocumentLike {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageLike>;
  getMetadata?: () => Promise<{ info: object }>;
}

export interface ExtractedPageText {
  page_number: number;
  text: string;
  items_json: string | null;
}

export interface ExtractPagesOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

function isTextItem(item: PdfTextItemLike | object): item is PdfTextItemLike {
  return 'str' in item;
}

export function normalizePageText(items: ReadonlyArray<PdfTextItemLike | object>): string {
  const lines: string[] = [];
  let current = '';

  for (const item of items) {
    if (!isTextItem(item) || typeof item.str !== 'string') continue;

    if (item.str.length > 0) {
      if (current.length > 0 && !/\s$/.test(current) && !/^\s/.test(item.str)) {
        current += ' ';
      }
      current += item.str;
    }

    if (item.hasEOL) {
      lines.push(current.replace(/[ \t]+/g, ' ').trim());
      current = '';
    }
  }

  if (current.length > 0) {
    lines.push(current.replace(/[ \t]+/g, ' ').trim());
  }

  // Collapse runs of blank lines while keeping paragraph breaks
  const collapsed: string[] = [];
  let blankRun = 0;
  for (const line of lines) {
    if (line.length === 0) {
      blankRun += 1;
      if (blankRun <= 1 && collapsed.length > 0) collapsed.push('');
    } else {
      blankRun = 0;
      collapsed.push(line);
    }
  }
  while (collapsed.length > 0 && collapsed[collapsed.length - 1] === '') {
    collapsed.pop();
  }

  return collapsed.join('\n');
}

export async function extractPagesFromPdf(
  pdf: PdfDocumentLike,
  options?: ExtractPagesOptions
): Promise<ExtractedPageText[]> {
  const total = pdf.numPages;
  const pages: ExtractedPageText[] = [];

  for (let pageNumber = 1; pageNumber <= total; pageNumber++) {
    if (options?.signal?.aborted) {
      const err = new Error('PDF text extraction aborted');
      err.name = 'AbortError';
      throw err;
    }

    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push({
      page_number: pageNumber,
      text: normalizePageText(content.items),
      items_json: null,
    });
    options?.onProgress?.(pageNumber, total);

    // Yield periodically so large PDFs do not block UI rendering
    if (pageNumber % 10 === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  return pages;
}
