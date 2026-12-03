/** Entrada do Cloudflare Worker: /api/* vai para a API; o resto são os arquivos de dist/ (SPA). */
import type { ExecutionContext } from 'hono';
import { createApp, type Env } from './app';

const app = createApp();

export default {
  fetch: (req: Request, env: Env, ctx: ExecutionContext) => app.fetch(req, env, ctx),
};
