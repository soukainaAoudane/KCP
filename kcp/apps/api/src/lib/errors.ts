export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, code = 'BAD_REQUEST', details?: unknown): AppError =>
  new AppError(400, code, message, details);
export const unauthorized = (message = 'Authentification requise.'): AppError =>
  new AppError(401, 'UNAUTHENTICATED', message);
export const forbidden = (message = 'Accès refusé.', code = 'FORBIDDEN'): AppError =>
  new AppError(403, code, message);
export const notFound = (message = 'Ressource introuvable.'): AppError =>
  new AppError(404, 'NOT_FOUND', message);
export const conflict = (message: string, code = 'CONFLICT', details?: unknown): AppError =>
  new AppError(409, code, message, details);
