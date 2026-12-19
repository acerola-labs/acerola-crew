CREATE TABLE "storage"."files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"object_key" text NOT NULL,
	"purpose" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "files_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "files_purpose_valid" CHECK ("storage"."files"."purpose" in ('brand', 'engine-icon')),
	CONSTRAINT "files_size_positive" CHECK ("storage"."files"."size_bytes" > 0)
);
--> statement-breakpoint
ALTER TABLE "app"."engines" ADD CONSTRAINT "engines_icon_file_id_files_id_fk" FOREIGN KEY ("icon_file_id") REFERENCES "storage"."files"("id") ON DELETE set null ON UPDATE no action;

--> statement-breakpoint
-- Documentation: every table and column carries a COMMENT (server/db/database.test.ts fails otherwise).
COMMENT ON TABLE "storage"."files" IS 'Registry of the files kept in the S3-compatible object store. The bytes live in the bucket; this table says what each object is and who it is for.';
--> statement-breakpoint
COMMENT ON COLUMN "storage"."files"."id" IS 'Row identifier (what other tables point to, for example app.engines.icon_file_id).';
--> statement-breakpoint
COMMENT ON COLUMN "storage"."files"."object_key" IS 'Name of the object in the bucket; unique.';
--> statement-breakpoint
COMMENT ON COLUMN "storage"."files"."purpose" IS 'What the file is for: ''brand'' (logo and signage) or ''engine-icon''.';
--> statement-breakpoint
COMMENT ON COLUMN "storage"."files"."content_type" IS 'Media type served with the file, for example image/png.';
--> statement-breakpoint
COMMENT ON COLUMN "storage"."files"."size_bytes" IS 'Size of the object in bytes.';
--> statement-breakpoint
COMMENT ON COLUMN "storage"."files"."sha256" IS 'SHA-256 of the bytes, in hex; it changes when the file does, so a URL can carry it to refresh caches.';
--> statement-breakpoint
COMMENT ON COLUMN "storage"."files"."created_at" IS 'When the file was stored.';
