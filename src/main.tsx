import { render } from 'preact';
import { App } from './app';
import { initSound } from './device';
import { load, markSeen, onChange } from './store';
import './style.css';

load();
initSound();
const root = document.getElementById('app')!;
const draw = () => render(<App />, root);
onChange(draw);
draw();

setInterval(() => { if (document.visibilityState === 'visible') markSeen(); }, 5000);
addEventListener('pagehide', markSeen);
navigator.storage?.persist?.().catch(() => {});
