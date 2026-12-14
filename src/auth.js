import { createHash, timingSafeEqual } from 'node:crypto';

// AUTH_TOKENS="alice:user:<token>,bob:user:<token>,admin:admin:<token>"
// Нууц токенууд кодонд биш, орчны хувьсагчид (K8s-д Secret) байна.
export function parseTokens(spec = '') {
  return spec.split(',').map(s => s.trim()).filter(Boolean).map(entry => {
    const [id, role, ...rest] = entry.split(':');
    const token = rest.join(':');
    if (!id || !['user', 'admin'].includes(role) || token.length < 8)
      throw new Error(`Invalid AUTH_TOKENS entry for "${id ?? '?'}"`);
    return { id, role, digest: sha256(token) };
  });
}

const sha256 = value => createHash('sha256').update(value, 'utf8').digest();

// Authorization: Bearer <token> → { id, role } эсвэл null.
// Хоёр талыг SHA-256-аар ижил урттай болгоод timingSafeEqual-аар харьцуулна,
// бүх токентой эрт гаралтгүй тулгана (timing side-channel-ээс сэргийлэх).
export function authenticate(header, users) {
  const match = /^Bearer ([A-Za-z0-9._~+/=-]{1,512})$/.exec(header ?? '');
  if (!match) return null;
  const digest = sha256(match[1]);
  let found = null;
  for (const u of users) if (timingSafeEqual(digest, u.digest)) found = u;
  return found ? { id: found.id, role: found.role } : null;
}
