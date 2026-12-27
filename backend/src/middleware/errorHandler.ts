import { Prisma } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/errors.js';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        success: false,
        error: {
          code: 'DUPLICATE_CONFLICT',
          message: 'A record with this unique value already exists.',
        },
      });
    }
    if (err.code === 'P2025') {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: 'Requested record was not found.',
        },
      });
    }
    if (err.code === 'P2034') {
      return res.status(409).json({
        success: false,
        error: {
          code: 'TRANSACTION_CONFLICT',
          message: 'Concurrent modification detected. Please retry safely with the same idempotency key.',
        },
      });
    }
  }

  logger.error({ err, path: req.path, method: req.method }, 'Unhandled backend error');
  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred.',
    },
  });
}
