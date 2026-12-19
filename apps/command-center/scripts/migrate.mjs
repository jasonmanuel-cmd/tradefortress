// Applies db/migrations/*.sql in filename order, once each.
//   DATABASE_URL=... npm run db:migrate
import pg from 'pg'
import { readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'db', 'migrations')
if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL.')
  process.exit(1)
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()
try {
  await client.query(
    'CREATE TABLE IF NOT EXISTS _schema_migrations (file TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())',
  )
  const done = new Set((await client.query('SELECT file FROM _schema_migrations')).rows.map((r) => r.file))
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(file)) continue
    await client.query('BEGIN')
    try {
      await client.query(readFileSync(join(dir, file), 'utf8'))
      await client.query('INSERT INTO _schema_migrations(file) VALUES ($1)', [file])
      await client.query('COMMIT')
      console.log('applied', file)
    } catch (err) {
      await client.query('ROLLBACK')
      throw new Error(`${file}: ${err.message}`)
    }
  }
  console.log('Database is up to date.')
} finally {
  await client.end()
}
