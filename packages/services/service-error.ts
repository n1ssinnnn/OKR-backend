import { DrizzleQueryError } from 'drizzle-orm/errors';
import { Errors } from '../domains/errors';

// What a service throws from its catch block: ApiErrors as they are, anything else as a 500
// that keeps the original error as `cause` for the log.
export const toServiceError = (error: unknown, fallbackMessage: string): Errors.ApiError => {
  if (error instanceof Errors.ApiError) return error;
  const serviceError = new Errors.InternalServerError(fallbackMessage);
  // Drizzle's own error lists the query params (emails, password hashes); keep only its reason
  serviceError.cause = error instanceof DrizzleQueryError ? (error.cause ?? 'Query failed') : error;
  return serviceError;
};
