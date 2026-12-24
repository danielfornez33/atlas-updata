import './env.js';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiRouter } from './api.js';
import { ensureCatalog } from './catalog.js';
import { isKeyConfigured } from './source.js';
import { startScheduler } from './scheduler.js';
import { closePersistence, initPersistence } from './persistence.js';
import { closeRedis, initRedis } from './redisCache.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const WEB_DIST = path.resolve(__dirname, '../../web/dist');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(self), payment=(self)');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', CSP);
  if (process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use(
  express.json({
    limit: '6mb',
    verify: (req, _res, buf) => {
      (req as typeof req & { rawBody?: string }).rawBody = buf.toString('utf8');
    },
  }),
);

app.use((req, res, next) => {
  if (req.path.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
  }
  next();
});

app.use('/api', createApiRouter());

if (fs.existsSync(path.join(WEB_DIST, 'index.html'))) {
  // El service worker debe revalidarse siempre para que los clientes reciban
  // nuevas versiones de la app y de los iconos.
  app.get('/sw.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.type('application/javascript');
    res.sendFile(path.join(WEB_DIST, 'sw.js'));
  });
  app.use(express.static(WEB_DIST, { index: false, maxAge: '1h' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(WEB_DIST, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(200)
      .type('text/plain')
      .send('Updata BFF activo. El frontend no está compilado: usa `npm run dev` o `npm run build`.');
  });
}

async function bootstrap(): Promise<void> {
  // Hidratar la persistencia (PostgreSQL si está configurado) y la caché L2 (Redis)
  // antes de aceptar tráfico. Si alguno no está disponible se mantiene el respaldo local.
  await initPersistence();
  await initRedis();

  const server = app.listen(PORT, () => {
    console.log(`\n  Updata BFF escuchando en http://localhost:${PORT}`);
    console.log(`  Fuente de datos: ${process.env.SOURCE_BASE_URL || 'no configurada'}`);
    console.log(`  Clave de la fuente configurada: ${isKeyConfigured() ? 'sí (solo servidor)' : 'NO — revisa server/.env'}`);
    if (fs.existsSync(path.join(WEB_DIST, 'index.html'))) {
      console.log('  Frontend compilado servido desde web/dist');
    }
    startScheduler();
    // Precalentamiento del catálogo en segundo plano (no bloquea el arranque)
    ensureCatalog()
      .then((catalog) => console.log(`  Catálogo precargado: ${catalog.items.length} entidades`))
      .catch((error) => console.warn(`  Catálogo no precargado: ${(error as Error).message}`));
  });

  let closing = false;
  const stop = (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`\n[server] ${signal} recibido, guardando datos y cerrando...`);
    const force = setTimeout(() => process.exit(1), 8000);
    force.unref();
    void (async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await closePersistence();
      await closeRedis();
      clearTimeout(force);
      process.exit(0);
    })().catch((error) => {
      console.error('[server] error al cerrar:', error instanceof Error ? error.message : error);
      process.exit(1);
    });
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
}

bootstrap().catch((error) => {
  console.error('[server] no se pudo iniciar:', error instanceof Error ? error.message : error);
  process.exit(1);
});
