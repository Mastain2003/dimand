export const cors = () => async (c, next) => {
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (c.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
  const r = await next(); if (r) for (const [k, v] of Object.entries(H)) r.headers.set(k, v); return r;
};
