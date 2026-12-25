import React from 'react';
import HighlightOverlay from '@/components/pdf/HighlightOverlay';
import type { Highlight } from '@/types';

const SCALE = 1.2;
const PAGE = { width: 612, height: 330 };
const LINE_PITCH = 14;
const FIRST_LINE = 30;
const LEFT = 60;
const CHAR_W = 5.6;
const WORDS = 'attention transformer encoder decoder embedding gradient layer softmax token sequence'.split(' ');

const lineText = (i: number) => Array.from({ length: 12 }, (_, k) => WORDS[(i * 3 + k) % WORDS.length]).join(' ');
const LINES = Array.from({ length: 18 }, (_, i) => lineText(i));

// Like pdf.js text-layer spans: one rect per few words, taller than the glyphs.
const spanRects = (line: number, fromChar: number, toChar: number) => {
  const rects = [];
  for (let c = fromChar; c < toChar; c += 24) {
    rects.push({
      x: LEFT + c * CHAR_W,
      y: FIRST_LINE + line * LINE_PITCH - 3,
      width: (Math.min(c + 24, toChar) - c) * CHAR_W,
      height: 14,
    });
  }
  return rects;
};

const make = (id: string, rects: ReturnType<typeof spanRects>, extra: Partial<Highlight> = {}, color = '#ffff00'): Highlight => ({
  id,
  document_id: 'sandbox',
  event_type: 'highlight',
  page_number: 1,
  position_data: { rects },
  metadata: { color },
  created_at: '',
  updated_at: '',
  ...extra,
});

const HIGHLIGHTS: Highlight[] = [
  make('one-line', spanRects(1, 10, 70)),
  make('multi', [...spanRects(4, 40, 100), ...spanRects(5, 0, 100), ...spanRects(6, 0, 45)]),
  make('overlap', [...spanRects(5, 30, 100), ...spanRects(6, 0, 80)], {}, '#00ff00'),
  make('note', spanRects(10, 5, 50), { note: 'Compare with the scaling argument in section 3.2 before citing this.' }, '#ff69b4'),
  make('linked', spanRects(12, 20, 80), { linked_note_id: 'n1', note: 'Linked to [[Scaling notes]]' }, '#00bfff'),
];

const HighlightSandbox: React.FC = () => (
  <div style={{ padding: 24, background: 'var(--bg-primary)', minHeight: '100vh' }}>
    <div style={{ position: 'relative', paddingLeft: 16, width: PAGE.width * SCALE + 16 + 340 }}>
      <div
        style={{
          position: 'relative',
          width: PAGE.width * SCALE,
          height: PAGE.height * SCALE,
          marginLeft: 16,
          background: 'white',
          color: 'black',
          fontFamily: 'Helvetica, Arial, sans-serif',
        }}
      >
        {LINES.map((text, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: LEFT * SCALE,
              top: (FIRST_LINE + i * LINE_PITCH) * SCALE,
              fontSize: 9.6 * SCALE,
              lineHeight: 1,
              whiteSpace: 'pre',
              letterSpacing: 0,
            }}
          >
            {text}
          </div>
        ))}
      </div>
      <HighlightOverlay
        highlights={HIGHLIGHTS}
        canvasWidth={PAGE.width * SCALE}
        canvasHeight={PAGE.height * SCALE}
        currentScale={SCALE}
        onHighlightClick={() => {}}
        onHighlightDelete={() => {}}
        onHighlightColor={() => {}}
      />
    </div>
  </div>
);

export default HighlightSandbox;
