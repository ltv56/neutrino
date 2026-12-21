import React from 'react';

// line widths in %, 0 is the gap between paragraphs
const LINES = [55, 80, 70, 0, 95, 100, 92, 97, 60, 0, 100, 94, 98, 88, 96, 45, 0, 90, 97, 85, 93];

/** A page of grey text lines, shown until the first page is drawn. */
const PageSkeleton: React.FC = () => (
  <div className="page-skeleton" role="status" aria-label="Loading PDF">
    {LINES.map((width, i) => (
      <i key={i} style={{ width: `${width}%`, visibility: width ? undefined : 'hidden' }} />
    ))}
  </div>
);

export default PageSkeleton;
