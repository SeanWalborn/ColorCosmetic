import { Router } from 'express';
import { getHealth } from '../controllers/health.js';

import { accountsRouter } from './accounts.js';

export const apiRouter = Router();
apiRouter.get('/health', getHealth);
apiRouter.use('/account', accountsRouter);
