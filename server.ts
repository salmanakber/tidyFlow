/**
 * Custom Next.js server — API + Socket.io on the same port (default 3000).
 *
 * IMPORTANT: /socket.io requests must NOT go through Next.js — otherwise the
 * polling/WebSocket handshake gets a 404 HTML page and mobile never connects.
 */
import { loadEnvConfig } from '@next/env';

// Must load .env BEFORE any module reads process.env.JWT_SECRET (auth.ts)
loadEnvConfig(process.cwd());

import { createServer, type IncomingMessage, type ServerResponse } from 'http';
import { parse } from 'url';
import next from 'next';
import { initSocketIO } from './lib/socket-io';
import { attachCoownerLiveRelay, installCoownerLiveUpgradeGate } from './lib/coowner/live-relay';
import { attachCoownerVoiceRelay } from './lib/coowner/voice-relay';
import { ensurePdfFontsAvailable } from './lib/pdf-fonts';
import { initCronScheduler } from './lib/cron-scheduler';

ensurePdfFontsAvailable();

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOSTNAME || '0.0.0.0';
const port = parseInt(process.env.PORT || '3000', 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

function rewriteLegacySocketPath(req: IncomingMessage) {
  const url = req.url || '';
  if (url === '/api/socket' || url.startsWith('/api/socket?') || url.startsWith('/api/socket/')) {
    req.url = `/socket.io${url.slice('/api/socket'.length)}`;
  }
}

function isSocketIoRequest(url?: string | null): boolean {
  return !!url && url.startsWith('/socket.io');
}

app.prepare().then(() => {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    rewriteLegacySocketPath(req);
    const url = req.url || '';

    // Let Socket.io engine handle these — Next.js must not consume the request
    if (isSocketIoRequest(url)) {
      return;
    }

    try {
      const parsedUrl = parse(url, true);
      await handle(req, res, parsedUrl);
      installCoownerLiveUpgradeGate(server);
    } catch (err) {
      console.error('Request error:', err);
      res.statusCode = 500;
      res.end('internal server error');
    }
  });

  const io = initSocketIO(server);
  if (!io) {
    console.error('[server] Socket.io failed to initialize');
    process.exit(1);
  }
  // Engine.io checks the path before Next runs, so rewrite the legacy web path first.
  server.prependListener('request', (req) => {
    rewriteLegacySocketPath(req);
  });
  server.prependListener('upgrade', (req) => {
    rewriteLegacySocketPath(req);
  });
  attachCoownerLiveRelay(server);
  attachCoownerVoiceRelay(server);

  server.listen(port, hostname, () => {
    const jwtLoaded = !!process.env.JWT_SECRET;
    console.log(`> TidyFlow ready on http://${hostname}:${port} (REST + Socket.io)`);
    console.log(`> JWT_SECRET: ${jwtLoaded ? 'loaded from .env' : '⚠️  MISSING — socket auth will fail, set JWT_SECRET in web/.env'}`);
    console.log(`> Health: http://${hostname}:${port}/api/health`);
    console.log(`> Socket.io path: /socket.io`);
    console.log(`> Deepgram voice relay: /api/coowner/voice`);
    console.log(`> Gemini Live relay: /api/coowner/live`);
    initCronScheduler();
  });
}).catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
