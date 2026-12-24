import './env.js';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiRouter } from './api.js';
import { ensureCatalog } from './catalog.js';
import { isKeyConfigured } from './source.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const WEB_DIST = path.resolve(__dirname, '../../web/dist');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '6mb' }));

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

app.listen(PORT, () => {
  console.log(`\n  Updata BFF escuchando en http://localhost:${PORT}`);
  console.log(`  Fuente de datos: ${process.env.SOURCE_BASE_URL || 'no configurada'}`);
  console.log(`  Clave de la fuente configurada: ${isKeyConfigured() ? 'sí (solo servidor)' : 'NO — revisa server/.env'}`);
  if (fs.existsSync(path.join(WEB_DIST, 'index.html'))) {
    console.log('  Frontend compilado servido desde web/dist');
  }
  // Precalentamiento del catálogo en segundo plano (no bloquea el arranque)
  ensureCatalog()
    .then((catalog) => console.log(`  Catálogo precargado: ${catalog.items.length} entidades`))
    .catch((error) => console.warn(`  Catálogo no precargado: ${(error as Error).message}`));
});
