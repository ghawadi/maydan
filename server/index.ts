import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server as IOServer } from 'socket.io';
import { Store } from './db';
import { RoomManager } from './rooms';
import { createApi } from './api';
import { setupSockets } from './socket';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
const CLIENT_DIR = process.env.CLIENT_DIR || path.resolve(__dirname, '../client');

const store = new Store(DATA_DIR);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1.5mb' }));

// tiny request logger (skip static noise)
app.use((req, _res, next) => {
  if (req.path.startsWith('/api') && !req.path.startsWith('/api/health')) {
    // keep logs compact; errors are logged by handlers
  }
  next();
});

const server = http.createServer(app);
const io = new IOServer(server, {
  cors: { origin: true, credentials: true },
  pingInterval: 10000,
  pingTimeout: 9000,
  maxHttpBufferSize: 80000,
});

const manager = new RoomManager(io, {
  saveRecord: (rec) => store.addRecord(rec),
  resolveGame: (gameId, ownerId) => store.resolveGame(gameId, ownerId),
  customCode: (gameId) => store.customCode(gameId),
});

app.use('/api', createApi(store, manager));
// malformed JSON bodies -> JSON error instead of HTML
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
    res.status(400).json({ error: 'bad_json' });
    return;
  }
  if (err && err.type === 'entity.too.large') {
    res.status(413).json({ error: 'too_large' });
    return;
  }
  next(err);
});
setupSockets(io, store, manager);

// ─── static SPA (production build) ──────────────────────────────────────────
if (fs.existsSync(path.join(CLIENT_DIR, 'index.html'))) {
  app.use(
    express.static(CLIENT_DIR, {
      index: false,
      setHeaders: (res, filePath) => {
        if (/\.(js|css|woff2|woff|png|jpg|jpeg|svg|webp|ico|webmanifest)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(CLIENT_DIR, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.type('text/plain').send('Maydan API is running. Build the client with `npm run build` or use the Vite dev server.');
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[maydan] listening on http://0.0.0.0:${PORT} (data: ${DATA_DIR}, client: ${CLIENT_DIR})`);
});

// graceful shutdown
function shutdown(): void {
  try {
    store.flush();
  } catch {
    /* ignore */
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// keep process alive on stray rejections but log them
process.on('unhandledRejection', (err) => {
  console.error('[maydan] unhandled rejection', err);
});
