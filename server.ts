import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleChatOrVisionRequest,
  handleHealthRequest,
  handleLiveEndRequest,
  handleLiveRagRequest,
  handleLiveSessionCreateRequest,
  handleLiveStatusRequest,
  handleUsageRequest,
} from './server/routes/handlers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// API Routes (never rewritten to SPA index.html)
app.get('/api/health', async (_req, res) => {
  const result = await handleHealthRequest();
  res.status(result.status).json(result.body);
});

app.get('/api/usage', async (req, res) => {
  const result = await handleUsageRequest(req.headers.authorization);
  res.status(result.status).json(result.body);
});

app.post('/api/chat', async (req, res) => {
  const result = await handleChatOrVisionRequest(req.headers.authorization, req.body, false);
  res.status(result.status).json(result.body);
});

app.post('/api/vision', async (req, res) => {
  const result = await handleChatOrVisionRequest(req.headers.authorization, req.body, true);
  res.status(result.status).json(result.body);
});

app.get('/api/live/status', async (req, res) => {
  const result = await handleLiveStatusRequest(req.headers.authorization);
  res.status(result.status).json(result.body);
});

app.post('/api/live/session', async (req, res) => {
  const result = await handleLiveSessionCreateRequest(req.headers.authorization, req.body);
  res.status(result.status).json(result.body);
});

app.post('/api/live/rag', async (req, res) => {
  const result = await handleLiveRagRequest(req.headers.authorization, req.body);
  res.status(result.status).json(result.body);
});

app.post('/api/live/end', async (req, res) => {
  const result = await handleLiveEndRequest(req.headers.authorization, req.body);
  res.status(result.status).json(result.body);
});

app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, code: 'NOT_FOUND', message: 'ไม่พบ API Endpoint นี้' });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    if (!process.env.DISABLE_HMR && process.env.K_SERVICE) {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`My EV Assistant server running on port ${PORT}`);
  });
}

startServer();
