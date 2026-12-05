import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export const handleError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) return next(error);
  if (error instanceof HttpError) {
    response.status(error.status).json({ error: error.message });
  } else if (error instanceof ZodError || error.type === 'entity.parse.failed') {
    response.status(400).json({ error: 'Invalid request.' });
  } else if (error.type === 'entity.too.large') {
    response.status(413).json({ error: 'Request body is too large.' });
  } else {
    console.error('Unexpected request error.');
    response.status(500).json({ error: 'Internal server error.' });
  }
};
