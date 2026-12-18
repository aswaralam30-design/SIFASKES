import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import './auth';
import { getDb } from './db';
import { authAndMasterRouter } from './routesAuthAndMaster';
import { facilitiesRouter } from './routesFacilities';
import { operationsRouter } from './routesOperations';
import { isLargeJsonRoute, parseTrustProxy } from './securityConfig';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

  // Header keamanan HTTP standar (kompatibel dengan preview iframe, OSM tiles, dan Google OAuth popup)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    })
  );

  // Initialize relational database and reference tables
  getDb();

  // Pembatasan laju permintaan API umum & pembatasan lebih ketat untuk autentikasi
  const authRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
    message: {
      error: 'Terlalu banyak permintaan autentikasi dari alamat ini. Silakan coba lagi dalam 15 menit.',
    },
  });

  const apiRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === '/auth' || req.path.startsWith('/auth/'),
    validate: { xForwardedForHeader: false },
    message: {
      error: 'Terlalu banyak permintaan ke server. Silakan tunggu beberapa saat lalu coba kembali.',
    },
  });

  app.use('/api/auth', authRateLimiter);
  app.use('/api', apiRateLimiter);

  // Batas body default 1 MB; hanya endpoint impor massal (GIS/Excel) dan restore yang diizinkan hingga 25 MB
  const defaultJsonParser = express.json({ limit: '1mb' });
  const largeJsonParser = express.json({ limit: '25mb' });
  app.use((req, res, next) => {
    if (isLargeJsonRoute(req.method, req.path)) {
      largeJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    const bodyErr = err as { type?: string; status?: number };
    if (bodyErr?.type === 'entity.too.large' || bodyErr?.status === 413) {
      res.status(413).json({
        error: 'Ukuran payload melebihi batas maksimal server untuk endpoint ini.',
      });
      return;
    }
    if (bodyErr?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Format JSON pada badan permintaan tidak valid.' });
      return;
    }
    next(err);
  });

  // Mount REST API endpoints
  app.use('/api', authAndMasterRouter);
  app.use('/api', facilitiesRouter);
  app.use('/api', operationsRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  return app;
}
