// A local stand-in for the Amplify Data API: the real migration in an in-process Postgres,
// reached as the public `anon` role through POST /rest/rpc/<function>. For tests only.
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';

const folder = new URL('../../migrations/', import.meta.url);
const db = new PGlite();
await db.exec('create role anon; create role authenticated;');
for (const file of readdirSync(folder).sort()) await db.exec(readFileSync(new URL(file, folder), 'utf8'));
await db.exec('set role anon');

const TYPES = { p_asks: 'jsonb', p_refs: 'text[]', p_yes: 'boolean' };

createServer(async (req, res) => {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  const reply = (status, body) => res.writeHead(status, headers).end(body === undefined ? '' : JSON.stringify(body));
  if (req.method === 'OPTIONS') return reply(204);
  if (req.url === '/health') return reply(200, { ok: true });
  const name = /^\/rest\/rpc\/([a-z_]+)$/.exec(req.url)?.[1];
  if (!name || req.headers.apikey !== 'test-key') return reply(401, { message: 'refused', code: 'x', details: null, hint: null });
  let text = '';
  for await (const chunk of req) text += chunk;
  try {
    const args = Object.entries(JSON.parse(text));
    if (args.some(([k]) => !/^p_[a-z]+$/.test(k))) return reply(400, { message: 'bad argument' });
    const list = args.map(([k], i) => `${k} => $${i + 1}::${TYPES[k] ?? 'text'}`).join(', ');
    const values = args.map(([k, v]) => (TYPES[k] === 'jsonb' ? JSON.stringify(v) : v));
    const { rows } = await db.query(`select public.${name}(${list}) as r`, values);
    reply(200, rows[0].r === '' ? null : rows[0].r);
  } catch (error) {
    reply(400, { message: error.message, code: error.code, details: null, hint: null });
  }
}).listen(Number(process.env.TEST_PORT ?? 4800) + 1, '127.0.0.1');
