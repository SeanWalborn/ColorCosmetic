import { app } from './app.js';
import { environment } from './config/environment.js';
import { database } from './models/database.js';

const server = app.listen(environment.PORT, '0.0.0.0', () => {
  console.log(`Color Cosmetics API listening on port ${environment.PORT}`);
});

function shutdown() {
  server.close(() => void database?.end());
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
