import { NextFunction, Request, Response } from 'express';
import { ZodSchema } from 'zod';
import { BadRequestError } from '../utils/errors.js';

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(
        new BadRequestError('Validation failed', 'VALIDATION_ERROR', result.error.flatten().fieldErrors),
      );
    }
    req.body = result.data;
    return next();
  };
}

export function validateQuery<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      return next(
        new BadRequestError('Invalid query parameters', 'VALIDATION_ERROR', result.error.flatten().fieldErrors),
      );
    }
    (req as Request & { validatedQuery: T }).validatedQuery = result.data;
    return next();
  };
}
