import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

// Runs the real migrations, in order, in an in-process Postgres, then acts as the public `anon` role.
const folder = new URL('../migrations/', import.meta.url);
const files = readdirSync(folder).sort();
let db: PGlite;
const call = async (sql: string, args: unknown[] = []) => (await db.query<{ r: any }>(`select ${sql} as r`, args)).rows[0].r;
const ASKS = [
  { ref: 'a', first_name: 'Ana', to_label: 'Saturday early', from_label: 'Saturday late' },
  { ref: 'b', first_name: 'Ben', to_label: 'Saturday late' },
];
const create = (asks: unknown = ASKS) => call('public.create_request($1, $2::jsonb)', ['Larkfield', JSON.stringify(asks)]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec('create role anon; create role authenticated;');
  for (const file of files) await db.exec(readFileSync(new URL(file, folder), 'utf8'));
  await db.exec('set role anon');
}, 40_000);

it('leaves the migration that AWS has already applied exactly as it was', () => {
  // Amplify stores this checksum and refuses to deploy if the file changes. Put new changes in a new file.
  expect(createHash('sha256').update(readFileSync(new URL(files[0], folder))).digest('hex'))
    .toBe('fcad26ebcbd4ef7942843fd805a59b8098efecc6ad0fc1fac81556e96b3c7442');
});

describe('reply links, as an anonymous visitor', () => {
  it('cannot read or write the tables, or reach the private helpers', async () => {
    await create();
    for (const sql of [
      'select * from public.asks', 'select * from public.requests', "update public.asks set answer = 'yes'",
      'delete from public.requests', "select private.hash_token('x')",
    ]) await expect(db.query(sql), sql).rejects.toThrow(/permission denied/);
  });

  it('shows a person only their own ask', async () => {
    const { links } = await create();
    expect(await call('public.view_ask($1)', [links[0].token])).toEqual({
      first_name: 'Ana', place: 'Larkfield', to_label: 'Saturday early', from_label: 'Saturday late', answer: null, state: 'open',
    });
    expect(await call('public.view_ask($1)', ['guess'])).toBeNull();
  });

  it('reports answers to the manager without names', async () => {
    const { manage_token, links } = await create();
    await call('public.answer_ask($1, true)', [links[0].token]);
    expect(await call('public.request_status($1)', [manage_token])).toEqual({ outcome: 'open', expired: false, answers: { a: 'yes' } });
    expect(await call('public.request_status($1)', [links[0].token])).toBeNull();
  });

  it('lets a yes be taken back until it is confirmed, and lets a no stand', async () => {
    const { manage_token, links } = await create();
    const answer = async (i: number, yes: boolean) => (await call('public.answer_ask($1, $2)', [links[i].token, yes])).answer;
    expect([await answer(0, true), await answer(0, false), await answer(0, true)]).toEqual(['yes', 'no', 'no']);
    expect(await call('public.confirm_request($1, $2)', [manage_token, ['a']])).toBe(false);
    expect((await call('public.request_status($1)', [manage_token])).outcome).toBe('open');
    expect(await answer(1, true)).toBe('yes');
    expect(await call('public.confirm_request($1, $2)', [manage_token, ['b']])).toBe(true);
    expect(await answer(1, false)).toBe('yes');
  });

  it('tells the truth to someone who agreed in person and never tapped the link', async () => {
    const { manage_token, links } = await create();
    await call('public.answer_ask($1, true)', [links[1].token]);
    await call('public.confirm_request($1, $2)', [manage_token, ['a']]);
    expect(await call('public.view_ask($1)', [links[0].token])).toMatchObject({ answer: 'yes', state: 'confirmed' });
    // Ben said yes, but the confirmed plan went ahead without him.
    expect(await call('public.view_ask($1)', [links[1].token])).toMatchObject({ state: 'stood_down' });
  });

  it('tells people when they are no longer needed', async () => {
    const { manage_token, links } = await create();
    await call('public.stand_down_request($1)', [manage_token]);
    expect(await call('public.answer_ask($1, true)', [links[0].token])).toMatchObject({ answer: null, state: 'stood_down' });
  });

  it('refuses answers once an ask is withdrawn or the request is closed', async () => {
    const { manage_token, links } = await create();
    await call('public.withdraw_asks($1, $2)', [manage_token, ['a']]);
    expect(await call('public.answer_ask($1, true)', [links[0].token])).toMatchObject({ answer: null, state: 'stood_down' });
    expect(await call('public.confirm_request($1, $2)', [manage_token, []])).toBe(true);
    expect(await call('public.answer_ask($1, true)', [links[1].token])).toMatchObject({ answer: null, state: 'stood_down' });
    await expect(call('public.add_asks($1, $2, $3::jsonb)', [manage_token, 'L', JSON.stringify([{ ...ASKS[0], ref: 'c' }])])).rejects.toThrow(/closed/);
  });

  it('can still tell people they are not needed after a confirmed change is undone', async () => {
    const { manage_token, links } = await create();
    await call('public.confirm_request($1, $2)', [manage_token, ['a']]);
    await call('public.withdraw_asks($1, $2)', [manage_token, ['a', 'b']]);
    for (const { token } of links) expect(await call('public.view_ask($1)', [token])).toMatchObject({ state: 'stood_down' });
  });

  it('adds an ask after a no', async () => {
    const { manage_token } = await create();
    const more = await call('public.add_asks($1, $2, $3::jsonb)', [manage_token, 'L', JSON.stringify([{ ...ASKS[0], ref: 'c' }])]);
    expect((await call('public.view_ask($1)', [more[0].token])).first_name).toBe('Ana');
  });

  it('rejects oversized and malformed input', async () => {
    await expect(create([])).rejects.toThrow(/between 1 and 6/);
    await expect(create({})).rejects.toThrow(/between 1 and 6/);
    await expect(create([{ ...ASKS[0], first_name: 'x'.repeat(41) }])).rejects.toThrow(/check constraint/);
    await expect(create([{ ref: 'a' }])).rejects.toThrow(/null value/);
  });

  it('stores hashes, never working tokens, and expires links', async () => {
    const { links, manage_token } = await create();
    await db.exec('reset role');
    const dump = JSON.stringify([(await db.query('select * from public.asks')).rows, (await db.query('select * from public.requests')).rows]);
    expect(dump).not.toContain(links[0].token);
    expect(dump).not.toContain(manage_token);
    await db.exec("update public.requests set expires_at = now() - interval '1 minute'; set role anon");
    expect((await call('public.answer_ask($1, true)', [links[0].token]))).toMatchObject({ answer: null, state: 'expired' });
    await create();
    expect(await call('public.view_ask($1)', [links[0].token])).toBeNull();
  });

  it('stops at the hourly ceiling', async () => {
    await db.exec("reset role; insert into public.requests (manage_hash) select 'x' || g from generate_series(1, 300) g; set role anon");
    await expect(create()).rejects.toThrow(/busy/);
  });
});
