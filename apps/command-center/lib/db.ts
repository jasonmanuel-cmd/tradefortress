import { Pool } from 'pg'

// One connection pool per server instance. DATABASE_URL is the Neon pooled
// connection string (or any Postgres URL).
const globalForPool = globalThis as unknown as { __tfPool?: Pool }

export function databaseConfigured() {
  return Boolean(process.env.DATABASE_URL)
}

export function getPool(): Pool | null {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) return null
  if (!globalForPool.__tfPool) {
    globalForPool.__tfPool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    })
  }
  return globalForPool.__tfPool
}
