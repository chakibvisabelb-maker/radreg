import pg from "pg";

// Return DATE columns as plain YYYY-MM-DD strings (no timezone shifts) and NUMERIC as JS numbers.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
}

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

export type Db = pg.PoolClient | pg.Pool;

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

export async function nextRef(db: Db, prefix: string, withYear = false): Promise<string> {
  const { rows } = await db.query("select next_ref($1, $2) as ref", [prefix, withYear]);
  return rows[0].ref;
}
