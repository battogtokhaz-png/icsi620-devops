import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { listEquipment, getEquipment } from './catalog.js';
import { createNotificationService } from './notification.js';
import { createBookingService, DomainError } from './booking.js';
import { loadConfig } from './config.js';
import { parseTokens, authenticate } from './auth.js';
import { authorize, logDenied } from './authz.js';
const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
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
  // Токенууд кодонд биш, орчны хувьсагч AUTH_TOKENS-оос (тестэд options-оор).
  const users = parseTokens(options.authTokens ?? process.env.AUTH_TOKENS ?? '');
  const notification = createNotificationService();
  const booking = createBookingService({ getEquipment, notification });
  return http.createServer(async (req, res) => {
    const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); };
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      // ---- Нийтэд нээлттэй ----
      if (req.method === 'GET' && path === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(html); }
      if (req.method === 'GET' && path === '/healthz') return send(200, { status: 'ok' });
      if (req.method === 'GET' && path === '/equipment') return send(200, listEquipment());

      // ---- Энэнээс доош нэвтрэлт шаардлагатай ----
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
        const body = await readJson(req);
        // userId-г body-оос биш, баталгаажсан токеноос авна (A07/A01).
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
      console.error(error); return send(500, { code: 'INTERNAL_ERROR', message: 'Internal error' });
    }
  });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createApp();
  server.on('error', e => { console.error(e.message); process.exitCode = 1; });
  const { host, port } = loadConfig();
  server.listen(port, host, () => console.log(`ICSI620: http://${host}:${port} (Ctrl+C to stop)`));
}
