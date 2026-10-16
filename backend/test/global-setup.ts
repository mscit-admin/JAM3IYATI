import pg from 'pg';

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgres://jam3iyati:devpass@localhost:5432/jam3iyati_test';
  if (!/_test\b/.test(url)) throw new Error('Refusing to reset a database whose name does not end with _test');
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  await c.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await c.end();
  process.env.DATABASE_URL = url;
  process.env.NODE_ENV = 'test';
  const { migrate } = await import('../src/db/migrate.js');
  await migrate(() => {});
  const { pool } = await import('../src/lib/db.js');
  await pool.end();
}
