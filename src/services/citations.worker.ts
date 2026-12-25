import { readPaper } from '@/lib/citations';
import type { CitationPage } from '@/lib/citations/types';

self.onmessage = ({ data }: MessageEvent<CitationPage[]>): void => {
  self.postMessage(readPaper(data));
};
