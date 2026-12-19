import { defineConfig } from 'drizzle-kit';

// `npx drizzle-kit generate` writes the next migration to server/db/migrations. Drizzle does not emit COMMENT ON
// statements: append them to the generated .sql file (server/db/database.test.ts fails while any object lacks one).
export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema/all-tables.module.ts',
  out: './server/db/migrations',
  schemaFilter: ['app', 'history', 'storage'],
  migrations: { schema: 'drizzle', table: '__drizzle_migrations' },
});
