import { HttpError } from '../utils/validation.js';

export function notFoundHandler(_req, res) {
  res.status(404).json({ message: 'Not found' });
}

export function errorHandler(err, req, res, _next) {
  let status = err.statusCode || err.status || 500;
  let message = err.message;

  if (err.name === 'ValidationError') {
    status = 400;
    message = Object.values(err.errors || {})[0]?.message || message;
  } else if (err.name === 'CastError') {
    status = 400;
    message = `Invalid ${err.path || 'value'}`;
  } else if (err.code === 11000) {
    status = 409;
    message = 'This record already exists.';
  } else if (err.type === 'entity.parse.failed') {
    message = 'Invalid JSON body';
  } else if (err.type === 'entity.too.large') {
    message = 'Request is too large';
  }

  // An HttpError was written for the user; anything else may hold internal details
  if (status >= 500 && !(err instanceof HttpError)) {
    console.error(err);
    message = 'Something went wrong on the server. Please try again.';
  }
  res.status(status).json({ message, ...(typeof err.code === 'string' ? { code: err.code } : {}) });
}
