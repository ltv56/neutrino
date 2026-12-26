import React, { useEffect, useRef, useState } from 'react';
import { Maximize, Minus, Plus, X } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { drawDiagram, onColourChange } from '@/components/ui/markdown-editor/widgets/drawDiagram';
import { PanZoom } from '@/components/ui/markdown-editor/widgets/PanZoom';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { fitView } from '@/lib/panZoom';
import { log } from '@/lib/logger';

interface DiagramViewerProps {
  source: string;
  title: string;
  onClose: () => void;
}

const STEP = 1.25;
const buttonClass = `w-7 h-7 grid place-items-center rounded-md text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-active)] transition-colors ${FOCUS_RING_CLASS}`;

/** A diagram over the whole window: the wheel zooms, dragging moves it. */
export const DiagramViewer: React.FC<DiagramViewerProps> = ({ source, title, onClose }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const zoomRef = useRef<PanZoom | null>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let isGone = false;
    let isFit = true;
    const zoom = new PanZoom(stage, {
      isInNote: false,
      fit: fitView,
      onChange: (view, nowFit) => {
        isFit = nowFit;
        setScale(view.scale);
      },
    });
    zoomRef.current = zoom;
    const draw = (): void => {
      drawDiagram(source, stage.clientWidth)
        .then((drawing) => {
          if (isGone) return;
          stage.replaceChildren(drawing.svg);
          zoom.set(drawing);
        })
        .catch((err) => log.error('Could not draw the diagram:', err));
    };
    draw();
    const stopColours = onColourChange(draw);
    // Follows the window until the reader zooms or drags
    const resized = new ResizeObserver(() => isFit && zoom.fit());
    resized.observe(stage);
    return () => {
      isGone = true;
      zoom.destroy();
      resized.disconnect();
      stopColours();
    };
  }, [source]);

  useEffect(() => closeRef.current?.focus(), []);

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === '+' || e.key === '=') zoomRef.current?.zoomBy(STEP);
    else if (e.key === '-') zoomRef.current?.zoomBy(1 / STEP);
    else if (e.key === '0') zoomRef.current?.fit();
    else return;
    e.preventDefault();
  };

  return (
    <Dialog isOpen onClose={onClose} ariaLabel={title} className="w-full h-full overflow-hidden">
      {/* Takes the focus after a drag, so the keys go on working */}
      <div tabIndex={-1} className="h-full flex flex-col outline-none" onKeyDown={handleKeyDown}>
        <div className="h-10 pl-4 pr-2 shrink-0 flex items-center gap-1">
          <h2 className="flex-1 min-w-0 truncate text-[13px] font-medium" style={{ color: 'var(--fg-secondary)' }}>
            {title}
          </h2>
          <button type="button" aria-label="Zoom out" className={buttonClass} onClick={() => zoomRef.current?.zoomBy(1 / STEP)}>
            <Minus size={14} strokeWidth={1.75} />
          </button>
          <span className="w-11 text-center text-xs tabular-nums" style={{ color: 'var(--fg-secondary)' }}>
            {Math.round(scale * 100)}%
          </span>
          <button type="button" aria-label="Zoom in" className={buttonClass} onClick={() => zoomRef.current?.zoomBy(STEP)}>
            <Plus size={14} strokeWidth={1.75} />
          </button>
          <button type="button" aria-label="Fit to window" data-tooltip="Fit to window" className={buttonClass} onClick={() => zoomRef.current?.fit()}>
            <Maximize size={14} strokeWidth={1.75} />
          </button>
          <button ref={closeRef} type="button" aria-label="Close diagram" className={buttonClass} onClick={onClose}>
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>
        <div ref={stageRef} className="diagram-stage flex-1 min-h-0 mx-3 mb-3" />
      </div>
    </Dialog>
  );
};
