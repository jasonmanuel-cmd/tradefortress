// Creates (or resets) the Trade Fortress admin login in the database.
//
//   DATABASE_URL=... ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a long password' \
//     npm run admin:create
//
// Never put the password in this file: the repository is public.
import pg from 'pg'
import { randomUUID } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'

const { DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env
const ADMIN_NAME = process.env.ADMIN_NAME || 'Trade Fortress Admin'

if (!DATABASE_URL || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error('Set DATABASE_URL, ADMIN_EMAIL and ADMIN_PASSWORD.')
  process.exit(1)
}
if (ADMIN_PASSWORD.length < 12) {
  console.error('ADMIN_PASSWORD must be at least 12 characters.')
  process.exit(1)
}

const email = ADMIN_EMAIL.trim().toLowerCase()
const client = new pg.Client({ connectionString: DATABASE_URL })
await client.connect()

try {
  await client.query('BEGIN')
  const hash = await hashPassword(ADMIN_PASSWORD)
  const existing = await client.query('SELECT id FROM "user" WHERE email = $1', [email])
  let userId = existing.rows[0]?.id

  if (userId) {
    const updated = await client.query(
      `UPDATE "account" SET password = $1, "updatedAt" = now() WHERE "userId" = $2 AND "providerId" = 'credential'`,
      [hash, userId],
    )
    if (updated.rowCount === 0) {
      await client.query(
        `INSERT INTO "account" (id, "accountId", "providerId", "userId", password) VALUES ($1, $2, 'credential', $2, $3)`,
        [randomUUID(), userId, hash],
      )
    }
    await client.query('DELETE FROM "session" WHERE "userId" = $1', [userId])
    console.log('Admin login existed: password replaced, old sessions signed out.')
  } else {
    userId = randomUUID()
    await client.query(
      `INSERT INTO "user" (id, name, email, "emailVerified") VALUES ($1, $2, $3, true)`,
      [userId, ADMIN_NAME, email],
    )
    await client.query(
      `INSERT INTO "account" (id, "accountId", "providerId", "userId", password) VALUES ($1, $2, 'credential', $2, $3)`,
      [randomUUID(), userId, hash],
    )
    console.log('Admin login created.')
  }

  await client.query(
    `INSERT INTO clients (id, email, business_name, role, status)
     VALUES ($1, $2, $3, 'admin', 'active')
     ON CONFLICT (id) DO UPDATE SET role = 'admin'`,
    [userId, email, ADMIN_NAME],
  )
  await client.query('COMMIT')
  console.log(`Done. Sign in at /signon with ${email}.`)
} catch (err) {
  await client.query('ROLLBACK').catch(() => {})
  console.error('Admin setup failed:', err.message)
  process.exitCode = 1
} finally {
  await client.end()
}
