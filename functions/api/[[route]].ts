import { handle } from 'hono/cloudflare-pages';
import { createApp } from '../../server/app';

// Cloudflare Pages Functions: tudo em /api/* cai aqui.
export const onRequest = handle(createApp());
