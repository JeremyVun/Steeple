import './core/base.js';

import { start } from './app.js';
import { adopt } from './core/roleDocument.js';

if (import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'on') {
  const debug = await import('./debug/probe.js');
  debug.install();
}

adopt();
start();
