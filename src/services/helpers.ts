import { ApiError } from './api';

/** Mensagem amigável em pt-BR para mostrar em toasts e formulários. */
export function friendlyError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401 && !err.message) return 'Entre na sua conta para continuar.';
    return err.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return 'Algo deu errado. Tente de novo.';
}
