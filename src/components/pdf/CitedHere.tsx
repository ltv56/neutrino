import React from 'react';
import { BookOpen, Columns2 } from 'lucide-react';
import type { CitedPaper } from '@/lib/citations/citedHere';
import { count, progressLabel, recall, withoutLabel } from '@/lib/citations/recall';
import { useKnownPaper } from '@/hooks/useKnownPaper';
import { SIDEBAR_ICON_BUTTON_CLASS } from '@/constants/sidebar';
import PanelItem from '../links/PanelItem';
import PanelSection from '../links/PanelSection';
import { openPaper } from './openPaper';

/** The paper whose citations are marked on the pages, and which of them was shown last. */
export interface LitPaper {
  id: string;
  place: number;
}

interface CitedHereProps {
  papers: CitedPaper[];
  lit: LitPaper | null;
  onPick: (cited: CitedPaper) => void;
}

const CitedHereRow: React.FC<{ cited: CitedPaper; place: number | null; onPick: () => void }> = ({ cited, place, onPick }) => {
  const { paper, reference, places } = cited;
  const known = useKnownPaper(paper.id);
  const title = paper.paper_title || known?.name || withoutLabel(reference.text);
  const { shown, more } = recall(known?.highlights ?? []);
  const highlights = shown.length + more;
  return (
    <div className="group relative flex flex-col">
      <PanelItem
        icon={BookOpen}
        title={title}
        isTitleLong
        isPressed={place !== null}
        snippet={[
          known && (highlights > 0 ? count(highlights, 'highlight') : progressLabel(known.readTo, paper.page_count)),
          place === null ? `cited ${count(places.length, 'time')}` : `${place + 1} of ${places.length}, p. ${places[place].page}`,
        ]
          .filter(Boolean)
          .join(' · ')}
        onClick={onPick}
      />
      <button
        type="button"
        aria-label={`Open ${title} beside`}
        data-tooltip="Open beside"
        onClick={() => openPaper(paper, known?.name ?? title)}
        className={`${SIDEBAR_ICON_BUTTON_CLASS} absolute! bottom-1 right-2.5 opacity-0 focus-visible:opacity-100 group-hover:opacity-100`}
      >
        <Columns2 size={14} strokeWidth={1.75} />
      </button>
    </div>
  );
};

/** The papers in the library that the open one cites. A click marks the places and goes from one to the next. */
const CitedHere: React.FC<CitedHereProps> = ({ papers, lit, onPick }) => (
  <PanelSection title="Cited here" count={papers.length}>
    {papers.map((cited) => (
      <CitedHereRow
        key={cited.paper.id}
        cited={cited}
        place={lit?.id === cited.paper.id ? lit.place : null}
        onPick={() => onPick(cited)}
      />
    ))}
  </PanelSection>
);

export default CitedHere;
