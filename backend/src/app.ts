import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { environment, origins } from './config/environment.js';
import { handleError, HttpError } from './middleware/errors.js';
import { apiRouter } from './routes/api.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', environment.TRUST_PROXY_HOPS);
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, false);
    if (origins.has(origin)) return callback(null, true);
    callback(new HttpError(403, 'Origin is not allowed.'));
  },
  credentials: true,
}));
app.use(express.json({ limit: '32kb' }));
app.use('/api', apiRouter);
app.use((_request, _response, next) => next(new HttpError(404, 'Route not found.')));
app.use(handleError);
