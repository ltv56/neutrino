import { createRoot } from 'react-dom/client';
import './index.css';
import { CaptureCard } from './components/capture/CaptureCard';

// its own page, so the small window does not load the reader and the editor
createRoot(document.getElementById('root')!).render(<CaptureCard />);
