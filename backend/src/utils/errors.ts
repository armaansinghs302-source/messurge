import type { NextFunction, Request, RequestHandler, Response } from 'express';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;
  public readonly isOperational: boolean;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export const Errors = {
  badRequest: (
    message = 'Invalid request payload',
    code = 'BAD_REQUEST',
    details?: Record<string, unknown>
  ) => new AppError(400, code, message, details),

  unauthorized: (message = 'Authentication required', code = 'UNAUTHORIZED') =>
    new AppError(401, code, message),

  forbidden: (message = 'You do not have permission to perform this action', code = 'FORBIDDEN') =>
    new AppError(403, code, message),

  notFound: (message = 'Requested resource was not found', code = 'NOT_FOUND') =>
    new AppError(404, code, message),

  conflict: (message = 'Resource conflict', code = 'CONFLICT') =>
    new AppError(409, code, message),

  tooManyRequests: (
    message = 'Too many requests, please try again later',
    retryAfterSeconds?: number
  ) =>
    new AppError(
      429,
      'RATE_LIMIT_EXCEEDED',
      message,
      retryAfterSeconds ? { retryAfterSeconds } : undefined
    ),

  capacityReached: (message = 'Registration capacity limit reached') =>
    new AppError(503, 'CAPACITY_REACHED', message),
};

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
