import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { installButtonSounds } from './lib/sound.js';
import { registerServiceWorker } from './lib/push.js';
import { installViewportFix } from './lib/viewport.js';
import { theme } from './lib/theme.js';
import { installUpdateCheck } from './lib/update.js';
import './styles.css';

// index.html already put the theme on <html>; this is only a fallback.
document.documentElement.classList.add(`theme-${theme.name}`);
installViewportFix();
installUpdateCheck();
installButtonSounds();
addEventListener('load', () => registerServiceWorker());
createRoot(document.getElementById('root')).render(<App />);
