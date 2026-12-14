// Нэг төвлөрсөн authorization policy. Deny by default: жагсаалтад байхгүй үйлдэл → татгалзана.
const policies = {
  'reservation:create': user => !!user,
  'reservation:read':   (user, r) => !!user && (user.role === 'admin' || r?.userId === user.id),
  'reservation:cancel': (user, r) => !!user && (user.role === 'admin' || r?.userId === user.id),
  'notification:list':  user => user?.role === 'admin',
};

export function authorize(user, action, resource) {
  const policy = policies[action];
  return policy ? policy(user, resource) === true : false;
}

// A09: татгалзсан оролдлогыг бүтэцтэй лог болгон бичнэ (токен, хувийн мэдээлэл бичихгүй).
export function logDenied(user, action, resource, reason = 'forbidden') {
  console.warn(JSON.stringify({ event: 'access_denied', reason, user: user?.id ?? null, role: user?.role ?? null,
    action, resource: resource?.id ?? null, at: new Date().toISOString() }));
}
