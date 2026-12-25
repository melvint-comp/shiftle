import '@fontsource-variable/figtree';
import '@fontsource-variable/ibm-plex-sans';
import '@fontsource-variable/mona-sans/wdth.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './office.css';
import { App } from './ui/App';
import { Reply } from './ui/Reply';

const isReply = location.pathname.replace(/\/$/, '') === '/reply';
createRoot(document.getElementById('root')!).render(<StrictMode>{isReply ? <Reply /> : <App />}</StrictMode>);
