// API routes (/api/*). JSON responses; unknown routes -> 404 JSON.
// The router and each group of routes live in api/ (see api/router.module.ts); this module is the door the rest of the server
// uses: it hands out the router, the response helpers and the types.
export { modSummary } from './api/mod-summary.util';
export { HttpError, readJson, sendJson } from './api/response.util';
export { createApiHandler } from './api/router.module';
export type { ApiDeps } from './api/types.type';
