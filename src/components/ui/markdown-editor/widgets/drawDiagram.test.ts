import { describe, expect, it } from 'vitest';
import mermaid from 'mermaid';
import { colours, DRAWING, KEPT, whyNot } from './drawDiagram';

const markup = async (source: string): Promise<string> => {
  const { svg } = await mermaid.render('test', source, { config: DRAWING });
  return svg.match(/<[^>]*>/g)?.join('') ?? '';
};

const problem = async (source: string): Promise<string> =>
  mermaid.render('test', source, { config: DRAWING }).then(
    () => '',
    (err) => whyNot(err)
  );

describe('drawing a diagram', () => {
  it('puts no script, handler, picture or address of a note into the drawing', async () => {
    const hostile = [
      'flowchart LR\n A["<img src=x onerror=alert(1)><script>alert(1)</script>"] --> B\n click A href "javascript:alert(1)"\n click B call alert(1)',
      'flowchart LR\n A@{ img: "https://x.test/a.png", label: "pic" } --> B["<foreignObject><iframe src=https://x.test></iframe>"]\n click B href "https://x.test"',
      '%%{init: {"themeCSS": "*{background:url(https://x.test)}", "securityLevel": "loose", "htmlLabels": true}}%%\nflowchart LR\n A --> B',
      'sequenceDiagram\n participant A\n link A: Page @ https://x.test\n A->>B: <svg onload=alert(1)>',
    ];
    for (const source of hostile) expect(await markup(source)).not.toMatch(/\son\w+=|x\.test|javascript:/i);
  });

  it('is made only of parts that are kept', async () => {
    const kinds = [
      'flowchart LR\n A --> B',
      'sequenceDiagram\n A->>B: hi',
      'mindmap\n root((T))\n  A',
      'timeline\n 2017 : A',
      'pie\n "a": 1',
      'gantt\n section S\n a :a1, 2024-01-01, 3d',
      'classDiagram\n A <|-- B',
      'stateDiagram-v2\n [*] --> A',
      'erDiagram\n A ||--o{ B : has',
      'block-beta\n a b',
      'treemap-beta\n "A"\n  "B": 10',
    ];
    for (const source of kinds) {
      const names = [...(await markup(source)).matchAll(/<([a-zA-Z]+)/g)].map(([, name]) => name);
      expect(names.filter((name) => !KEPT.test(name))).toEqual([]);
    }
  });

  it('paints mind maps and timelines like the other kinds', async () => {
    const tokens: Record<string, string> = { '--fg-primary': '#111111', '--diagram-fill': '#222222', '--diagram-border': '#333333', '--diagram-line': '#444444' };
    const read = (token: string): string => tokens[token] ?? '#ff0000';
    for (const source of ['mindmap\n  root((T))\n    A\n      B\n    C', 'timeline\n  2017 : A\n  2018 : B : C']) {
      const { svg } = await mermaid.render('test', source, { config: { ...DRAWING, ...colours(source, read, true) } });
      expect([...new Set(svg.match(/#[0-9a-f]{6}\b/gi))].sort()).toEqual(['#111111', '#222222', '#333333', '#444444']);
      expect(svg.includes('--mermaid-fontSize,13px')).toBe(source.startsWith('mindmap'));
    }
  });

  it('names the line that is wrong, or what is missing', async () => {
    expect(await problem('flowchart LR\n  A[x --> B')).toMatch(/^Line 2: Unclosed node label/);
    expect(await problem('hello')).toBe('Start with the kind of diagram, such as flowchart or mindmap');
    expect(await problem('')).toBe('Start with the kind of diagram, such as flowchart or mindmap');
  });
});
