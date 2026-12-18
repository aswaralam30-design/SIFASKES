import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';

let appPromise: Promise<Express> | null = null;

function loadApp(): Promise<Express> {
  if (!appPromise) {
    // Bundled modules stay half-initialized after a failed first load, so retrying would hide the
    // original error behind an unrelated one. Keep the first failure until the next deployment.
    appPromise = import('./app').then(({ createApp }) => createApp());
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const app = await loadApp();
    app(req as Parameters<Express>[0], res as Parameters<Express>[1]);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Server gagal dijalankan.';
    console.error('[SIFASKES] Gagal menginisialisasi API:', err);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: message }));
  }
}
