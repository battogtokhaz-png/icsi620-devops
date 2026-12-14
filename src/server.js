import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { listEquipment, getEquipment } from './catalog.js';
import { createNotificationService } from './notification.js';
import { createBookingService, DomainError } from './booking.js';
import { loadConfig } from './config.js';
import { parseTokens, authenticate } from './auth.js';
import { authorize as defaultAuthorize, logDenied } from './authz.js';
import { createRateLimiter } from './ratelimit.js';
const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');

// Засвар 1 (A02): бүх хариунд аюулгүй байдлын header.
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
};

async function readJson(req) {
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw new DomainError(413, 'BODY_TOO_LARGE', 'Maximum 16 KiB');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new DomainError(400, 'INVALID_JSON', 'Invalid JSON body'); }
}
export function createApp(options = {}) {
  const users = parseTokens(options.authTokens ?? process.env.AUTH_TOKENS ?? '');
  const notification = createNotificationService();
  const booking = createBookingService({ getEquipment, notification });
  const limiter = createRateLimiter({ limit: options.rateLimitPerMin ?? Number(process.env.RATE_LIMIT_PER_MIN ?? 20), now: options.now });
  // Засвар 2 (A10): эрх шалгахад алдаа гарвал "нээлттэй" үлдэхгүй — fail closed (false → 403).
  const policy = options.authorize ?? defaultAuthorize;
  const authorize = (user, action, resource) => {
    try { return policy(user, action, resource) === true; }
    catch (err) { console.error(JSON.stringify({ event: 'authz_error', action, error: err.message })); return false; }
  };
  return http.createServer(async (req, res) => {
    const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); };
    // Засвар 1 (A02): header-ийг хариу бичигдэхээс өмнө тавина.
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'GET' && path === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(html); }
      if (req.method === 'GET' && path === '/healthz') return send(200, { status: 'ok' });
      if (req.method === 'GET' && path === '/equipment') return send(200, listEquipment());
      const user = authenticate(req.headers.authorization, users);
      if (!user) {
        logDenied(null, `${req.method} ${path}`, null, 'unauthenticated');
        res.setHeader('WWW-Authenticate', 'Bearer');
        return send(401, { code: 'UNAUTHENTICATED', message: 'Bearer token required' });
      }
      const deny = (action, resource) => { logDenied(user, action, resource); return send(403, { code: 'FORBIDDEN', message: 'Not allowed' }); };
      if (req.method === 'GET' && path === '/reservations')
        return send(200, booking.list().filter(r => authorize(user, 'reservation:read', r)));
      if (req.method === 'GET' && path === '/notifications') {
        if (!authorize(user, 'notification:list')) { return deny('notification:list'); }
        return send(200, notification.list());
      }
      if (req.method === 'POST' && path === '/reservations') {
        if (!authorize(user, 'reservation:create')) { return deny('reservation:create'); }
        // Засвар 3 (A06/A07): нэг хэрэглэгчийн хүсэлтийг минутад хязгаарлана.
        const quota = limiter.check(user.id);
        if (!quota.allowed) {
          logDenied(user, 'reservation:create', null, 'rate_limited');
          res.setHeader('Retry-After', String(quota.retryAfterSeconds));
          return send(429, { code: 'RATE_LIMITED', message: 'Too many reservation requests' });
        }
        const body = await readJson(req);
        const r = booking.create({ ...(body && typeof body === 'object' ? body : {}), userId: user.id });
        return send(201, { reservationId: r.id, ...r });
      }
      const cancel = path.match(/^\/reservations\/([^/]+)\/cancel$/);
      if (req.method === 'POST' && cancel) {
        const r = booking.list().find(x => x.id === cancel[1]);
        if (!r) { return send(404, { code: 'RESERVATION_NOT_FOUND', message: 'Reservation not found' }); }
        if (!authorize(user, 'reservation:cancel', r)) { return deny('reservation:cancel', r); }
        return send(200, booking.cancel(r.id));
      }
      return send(404, { code: 'ROUTE_NOT_FOUND', message: 'Route not found' });
    } catch (error) {
      if (error instanceof DomainError) return send(error.status, { code: error.code, message: error.message });
      // Засвар 2 (A10): дэлгэрэнгүйг (stack) зөвхөн серверийн лог руу, хэрэглэгчид ерөнхий хариу.
      console.error(JSON.stringify({ event: 'unhandled_error', error: error?.message, stack: error?.stack }));
      return send(500, { error: 'internal' });
    }
  });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createApp();
  server.on('error', e => { console.error(e.message); process.exitCode = 1; });
  const { host, port } = loadConfig();
  server.listen(port, host, () => console.log(`ICSI620: http://${host}:${port} (Ctrl+C to stop)`));
}
