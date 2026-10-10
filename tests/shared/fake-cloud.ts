import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

// A stand-in for the Supabase project, for tests only.
//
// The real migration files run unchanged on an in-process Postgres 17. What
// Supabase itself provides is stubbed: the anon and authenticated roles, the
// auth schema, and the way its API passes request headers to the database.
// The migrations run as a role that can bypass row level security but is not
// a superuser, which is how Supabase's `postgres` role is set up.
//
// call() does what the API does for POST /rest/v1/rpc/<function>: become the
// anon role, expose the request headers, run the function, return JSON.

const MIGRATIONS = join(process.cwd(), 'supabase', 'migrations');
const SCHEMA = 'quran_mastery';

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role project_owner nologin bypassrls;
  grant create on database postgres to project_owner;

  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, project_owner;
  grant references on auth.users to project_owner;
`;

export class CloudCallError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CloudCallError';
  }
}

export interface FakeCloud {
  db: PGlite;
  /** Call a function the way the API would, with the given sync code in the request header. */
  call(fn: string, args: Record<string, unknown>, syncKey: string | null): Promise<unknown>;
  /** Run SQL as the anon role with the given sync code, for checks on direct table access. */
  asAnon<T = Record<string, unknown>>(syncKey: string | null, sql: string, params?: unknown[]): Promise<T[]>;
  /** Run SQL as the project owner would from the dashboard. */
  admin<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

interface FunctionInfo {
  returnsSet: boolean;
  returnsRows: boolean;
  args: { name: string; type: string }[];
}

export async function createFakeCloud(): Promise<FakeCloud> {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const files = readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort();
  if (files.length === 0) throw new Error('No migration files found.');
  await db.exec('set role project_owner');
  for (const file of files) await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  await db.exec('reset role');

  const functions = new Map<string, FunctionInfo>();
  const described = await db.query<{ name: string; returns_set: boolean; return_type: string; arg_names: string[] | null; arg_types: string[] }>(
    `select p.proname as name, p.proretset as returns_set, p.prorettype::regtype::text as return_type,
            p.proargnames as arg_names,
            array(select t::regtype::text from unnest(p.proargtypes) t) as arg_types
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = $1`,
    [SCHEMA],
  );
  for (const f of described.rows) {
    functions.set(f.name, {
      returnsSet: f.returns_set,
      returnsRows: f.return_type === 'record',
      args: f.arg_types.map((type, i) => ({ name: (f.arg_names ?? [])[i], type })),
    });
  }

  const withRole = async <T>(syncKey: string | null, run: (tx: { query: PGlite['query'] }) => Promise<T>): Promise<T> =>
    db.transaction(async (tx) => {
      const headers = syncKey === null ? {} : { 'x-qcm-key': syncKey };
      await tx.query(`select set_config('request.headers', $1, true)`, [JSON.stringify(headers)]);
      await tx.exec('set local role anon');
      return run(tx as unknown as { query: PGlite['query'] });
    }) as Promise<T>;

  const rethrow = (error: unknown): never => {
    const e = error as { code?: string; message?: string };
    throw new CloudCallError(e.code ?? 'XX000', e.message ?? String(error));
  };

  return {
    db,
    async call(fn, args, syncKey) {
      const info = functions.get(fn);
      if (!info) throw new CloudCallError('PGRST202', `Could not find the function ${SCHEMA}.${fn}`);
      const unknown = Object.keys(args).filter((name) => !info.args.some((a) => a.name === name));
      if (unknown.length > 0 || Object.keys(args).length !== info.args.length) throw new CloudCallError('PGRST202', `Could not find the function ${SCHEMA}.${fn} with those arguments`);
      const values = info.args.map((a) => (a.type === 'jsonb' || a.type === 'json' ? JSON.stringify(args[a.name]) : args[a.name]));
      const list = info.args.map((a, i) => `${a.name} => $${i + 1}::${a.type}`).join(', ');
      try {
        return await withRole(syncKey, async (tx) => {
          if (info.returnsRows) return (await tx.query(`select * from ${SCHEMA}.${fn}(${list})`, values)).rows;
          const { rows } = await tx.query<{ v: unknown }>(`select ${SCHEMA}.${fn}(${list}) as v`, values);
          return info.returnsSet ? rows.map((r) => r.v) : rows[0].v;
        });
      } catch (error) {
        return rethrow(error);
      }
    },
    async asAnon<T>(syncKey: string | null, sql: string, params: unknown[] = []) {
      try {
        return await withRole(syncKey, async (tx) => (await tx.query<T>(sql, params)).rows);
      } catch (error) {
        return rethrow(error);
      }
    },
    async admin<T>(sql: string, params: unknown[] = []) {
      await db.exec('set role project_owner');
      try {
        return (await db.query<T>(sql, params)).rows;
      } finally {
        await db.exec('reset role');
      }
    },
    close: () => db.close(),
  };
}
