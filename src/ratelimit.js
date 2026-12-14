// A06/A07: нэг хэрэглэгч тодорхой хугацаанд хэдэн удаа үйлдэл хийхийг хязгаарлана.
// Fixed-window: цонх бүрт тоолуур 0-ээс эхэлнэ. Санах ойд, нэг процессын хэмжээнд.
export function createRateLimiter({ limit = 5, windowMs = 60000, now = () => Date.now() } = {}) {
  const hits = new Map(); // userId -> { count, resetAt }
  return {
    check(userId) {
      const t = now();
      let h = hits.get(userId);
      if (!h || t >= h.resetAt) { h = { count: 0, resetAt: t + windowMs }; hits.set(userId, h); }
      h.count += 1;
      const allowed = h.count <= limit;
      return { allowed, retryAfterSeconds: Math.ceil((h.resetAt - t) / 1000) };
    },
  };
}
