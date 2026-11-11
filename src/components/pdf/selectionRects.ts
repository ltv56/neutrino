// range.getClientRects() also returns the boxes of wrapper and line-break elements the range fully
// contains, some of which start at the page edge. Only the text itself is wanted.
export function textNodeRects(range: Range): DOMRect[] {
  const root = range.commonAncestorContainer;
  const nodes: Text[] = [];
  if (root.nodeType === Node.TEXT_NODE) {
    nodes.push(root as Text);
  } else {
    const walker = window.document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  }

  const rects: DOMRect[] = [];
  for (const node of nodes) {
    if (!range.intersectsNode(node)) continue;
    const part = window.document.createRange();
    part.selectNodeContents(node);
    if (node === range.startContainer) part.setStart(node, range.startOffset);
    if (node === range.endContainer) part.setEnd(node, range.endOffset);
    for (const rect of Array.from(part.getClientRects())) {
      if (rect.width > 0 && rect.height > 0) rects.push(rect);
    }
  }
  return rects;
}
