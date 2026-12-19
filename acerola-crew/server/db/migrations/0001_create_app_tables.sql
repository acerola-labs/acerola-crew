CREATE TABLE "app"."accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engine_id" text NOT NULL,
	"external_key" text NOT NULL,
	"name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_engine_key_unique" UNIQUE("engine_id","external_key")
);
--> statement-breakpoint
CREATE TABLE "app"."agent_names" (
	"session_key" text NOT NULL,
	"name" text NOT NULL,
	"look" text NOT NULL,
	"seed" bigint,
	"parts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"parts_version" smallint DEFAULT 1 NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_names_pkey" PRIMARY KEY("session_key"),
	CONSTRAINT "agent_names_look_valid" CHECK ("app"."agent_names"."look" in ('f', 'm'))
);
--> statement-breakpoint
CREATE TABLE "app"."character_styles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"look" text NOT NULL,
	"seed" bigint NOT NULL,
	"parts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"parts_version" smallint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "character_styles_look_valid" CHECK ("app"."character_styles"."look" in ('f', 'm'))
);
--> statement-breakpoint
CREATE TABLE "app"."characters" (
	"room_id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"look" text NOT NULL,
	"seed" bigint NOT NULL,
	"parts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"parts_version" smallint DEFAULT 1 NOT NULL,
	"owner_session" text,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "characters_look_valid" CHECK ("app"."characters"."look" in ('f', 'm'))
);
--> statement-breakpoint
CREATE TABLE "app"."engines" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"icon_file_id" uuid,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"path_key" text NOT NULL,
	"path" text NOT NULL,
	"name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rooms_path_key_unique" UNIQUE("path_key"),
	CONSTRAINT "rooms_name_length" CHECK ("app"."rooms"."name" is null or char_length("app"."rooms"."name") between 1 and 40)
);
--> statement-breakpoint
ALTER TABLE "app"."accounts" ADD CONSTRAINT "accounts_engine_id_engines_id_fk" FOREIGN KEY ("engine_id") REFERENCES "app"."engines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."characters" ADD CONSTRAINT "characters_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "app"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- Starting engines: the user can rename them, recolor them and (once the object store exists) give them an icon.
INSERT INTO "app"."engines" ("id", "name", "color", "position") VALUES
	('claude', 'Claude Code', '#e07a5f', 1),
	('codex', 'Codex', '#4f8fe0', 2),
	('opencode', 'OpenCode', '#8a7fd8', 3);
--> statement-breakpoint
-- Documentation: every table and column carries a COMMENT (server/db/database.test.ts fails otherwise).
COMMENT ON TABLE "app"."engines" IS 'Coding-agent tools the office shows (Claude Code, Codex, OpenCode). The display name, color and icon are editable.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."engines"."id" IS 'Stable identifier the code uses (claude, codex, opencode). Never shown to the user.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."engines"."name" IS 'Display name chosen by the user, for example "Claude Code".';
--> statement-breakpoint
COMMENT ON COLUMN "app"."engines"."color" IS 'Identification color as #rrggbb.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."engines"."icon_file_id" IS 'Icon in the object store (storage.files). Null: the built-in icon of the engine is used.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."engines"."position" IS 'Order in which engines are listed, ascending.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."engines"."created_at" IS 'When the row was created.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."engines"."updated_at" IS 'When the row was last changed.';
--> statement-breakpoint
COMMENT ON TABLE "app"."accounts" IS 'Accounts of the engines found on this machine (one per config dir, such as ~/.claude or ~/.codex).';
--> statement-breakpoint
COMMENT ON COLUMN "app"."accounts"."id" IS 'Row identifier.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."accounts"."engine_id" IS 'Engine the account belongs to (app.engines).';
--> statement-breakpoint
COMMENT ON COLUMN "app"."accounts"."external_key" IS 'Id the app derives from the config dir (for example ".claude"); unique among the accounts of all engines.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."accounts"."name" IS 'Name chosen by the user. Null: the name detected from the account is used.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."accounts"."created_at" IS 'When the row was created.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."accounts"."updated_at" IS 'When the row was last changed.';
--> statement-breakpoint
COMMENT ON TABLE "app"."rooms" IS 'Rooms of the office: one per project folder. Holds the name the user gave the room.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."rooms"."id" IS 'Row identifier.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."rooms"."path_key" IS 'Normalized project folder (lowercase, forward slashes, no trailing slash); unique.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."rooms"."name" IS 'Name chosen by the user, 1 to 40 characters. Null: the folder name is shown.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."rooms"."created_at" IS 'When the row was created.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."rooms"."updated_at" IS 'When the row was last changed.';
--> statement-breakpoint
COMMENT ON TABLE "app"."characters" IS 'Character the user picked in the editor for a room. At most one per room.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."characters"."room_id" IS 'Room the character belongs to (app.rooms); deleting the room deletes the character.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."characters"."name" IS 'Character name, at most 24 characters after normalization.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."characters"."look" IS 'Body of the sprite: f or m.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."characters"."seed" IS 'Seed (0 to 4294967295) that draws the random look; the parts are applied on top of it.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."characters"."parts" IS 'Pieces chosen in the editor (skin, hair, clothes...), as JSON. Its shape depends on parts_version.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."characters"."parts_version" IS 'Version of the JSON shape in parts, so old rows can be upgraded when the editor changes.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."characters"."owner_session" IS 'Session using the character right now, so a restart does not hand it to another open session.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."characters"."last_used_at" IS 'Last use; rows unused for 60 days are removed by the cleanup routine.';
--> statement-breakpoint
COMMENT ON TABLE "app"."agent_names" IS 'Name and look given to each agent session, so it keeps them across restarts.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."agent_names"."session_key" IS 'Key of the session or subagent the name belongs to.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."agent_names"."name" IS 'Name drawn for the agent or chosen by the user.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."agent_names"."look" IS 'Body of the sprite: f or m.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."agent_names"."seed" IS 'Seed that draws the look. Null for names saved before looks were stored.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."agent_names"."parts" IS 'Pieces chosen in the editor, as JSON. Its shape depends on parts_version.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."agent_names"."parts_version" IS 'Version of the JSON shape in parts.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."agent_names"."last_used_at" IS 'Last use; the cleanup routine removes rows unused for 60 days and keeps at most 4000.';
--> statement-breakpoint
COMMENT ON TABLE "app"."character_styles" IS 'Character looks the user saved to reuse.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."character_styles"."id" IS 'Row identifier.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."character_styles"."name" IS 'Name the user gave the style.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."character_styles"."look" IS 'Body of the sprite: f or m.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."character_styles"."seed" IS 'Seed that draws the random look.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."character_styles"."parts" IS 'Pieces of the style, as JSON. Its shape depends on parts_version.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."character_styles"."parts_version" IS 'Version of the JSON shape in parts.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."character_styles"."created_at" IS 'When the style was saved.';
--> statement-breakpoint
COMMENT ON COLUMN "app"."rooms"."path" IS 'Project folder as the office identifies the room (native separators, original case).';
