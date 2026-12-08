import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource/ibm-plex-sans-condensed/400.css';
import '@fontsource/ibm-plex-sans-condensed/600.css';
import '@fontsource/ibm-plex-serif/400-italic.css';
import 'katex/dist/katex.min.css';
import 'uplot/dist/uPlot.min.css';
import './styly.css';
import { Aplikace } from './Aplikace';
import { pripojMost } from './most';

pripojMost();

createRoot(document.getElementById('koren')!).render(<Aplikace />);
