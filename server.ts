import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp } from './server/app';
import {
  getDb,
  STORAGE_BACKUPS_DIR,
  STORAGE_DOCS_DIR,
  STORAGE_PHOTOS_DIR,
} from './server/db';
import { startDailyBackupScheduler } from './server/backupService';

async function startServer() {
  const app = createApp();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT || 3000);

  startDailyBackupScheduler({
    getDb,
    backupsDir: STORAGE_BACKUPS_DIR,
    photosDir: STORAGE_PHOTOS_DIR,
    docsDir: STORAGE_DOCS_DIR,
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
        ws: { server: httpServer },
        allowedHosts: true,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        let html = fs.readFileSync(indexPath, 'utf8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        next(e);
      }
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`REKAP FASKESJAL server running at http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start REKAP FASKESJAL server:', err);
  process.exit(1);
});
