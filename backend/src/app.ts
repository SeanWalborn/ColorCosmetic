import { existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { environment, origins } from './config/environment.js';
import { handleError, HttpError } from './middleware/errors.js';
import { apiRouter } from './routes/api.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', environment.TRUST_PROXY_HOPS);
app.use(helmet({
  contentSecurityPolicy: { directives: { imgSrc: ["'self'", 'data:', 'blob:'] } },
}));
app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, false);
    if (origins.has(origin)) return callback(null, true);
    callback(new HttpError(403, 'Origin is not allowed.'));
  },
  credentials: true,
}));
app.use(express.json({ limit: '32kb' }));
app.use('/api', apiRouter, (_request, _response, next) => next(new HttpError(404, 'Route not found.')));

const frontend = fileURLToPath(new URL('../../dist/', import.meta.url));
const index = join(frontend, 'index.html');
if (existsSync(index)) {
  app.use(express.static(frontend, {
    redirect: false,
    setHeaders(response, file) {
      const asset = file.startsWith(join(frontend, 'assets') + '/') && /-[\w-]{8,}\.[^.]+$/.test(file);
      response.setHeader('Cache-Control', asset ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  }));
  app.get('/{*path}', (request, response, next) => {
    if (request.path === '/assets' || request.path.startsWith('/assets/') ||
        extname(request.path) || !request.accepts('html')) {
      return next();
    }
    response.sendFile(index, { headers: { 'Cache-Control': 'no-cache' } });
  });
}
app.use((_request, _response, next) => next(new HttpError(404, 'Route not found.')));
app.use(handleError);
