CREATE SCHEMA "app";
--> statement-breakpoint
CREATE SCHEMA "history";
--> statement-breakpoint
CREATE SCHEMA "storage";

--> statement-breakpoint
-- Documentation: every database object carries a COMMENT (server/db/database.test.ts fails otherwise).
DO $$
BEGIN
  EXECUTE format(
    'COMMENT ON DATABASE %I IS %L',
    current_database(),
    'Acerola Crew: the virtual office of coding agents. Holds everything the app owns; the sessions of the agents themselves stay in the agents'' own files.'
  );
END
$$;
--> statement-breakpoint
COMMENT ON SCHEMA "app" IS 'Core data the app owns: engines, accounts, rooms, characters and saved character styles.';
--> statement-breakpoint
COMMENT ON SCHEMA "history" IS 'Time-based records: daily statistics and the office timeline used by the timelapse.';
--> statement-breakpoint
COMMENT ON SCHEMA "storage" IS 'Metadata of the files kept in the S3-compatible object store (the bytes live in the bucket, not here).';
--> statement-breakpoint
COMMENT ON SCHEMA "drizzle" IS 'Bookkeeping of the Drizzle migrator. Managed by the library; never edit by hand.';
--> statement-breakpoint
COMMENT ON TABLE "drizzle"."__drizzle_migrations" IS 'One row per applied migration, so a migration never runs twice.';
--> statement-breakpoint
COMMENT ON COLUMN "drizzle"."__drizzle_migrations"."id" IS 'Sequential row number.';
--> statement-breakpoint
COMMENT ON COLUMN "drizzle"."__drizzle_migrations"."hash" IS 'SHA-256 of the migration SQL file, used to detect a migration edited after it was applied.';
--> statement-breakpoint
COMMENT ON COLUMN "drizzle"."__drizzle_migrations"."created_at" IS 'Migration timestamp from the journal (milliseconds since the Unix epoch).';
