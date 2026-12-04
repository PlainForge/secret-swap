import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { installButtonSounds } from './lib/sound.js';
import { registerServiceWorker } from './lib/push.js';
import './styles.css';

installButtonSounds();
addEventListener('load', () => registerServiceWorker());
createRoot(document.getElementById('root')).render(<App />);
