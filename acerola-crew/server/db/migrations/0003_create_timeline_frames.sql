CREATE TABLE "history"."timeline_frames" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "history"."timeline_frames_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"day" date NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"kind" text NOT NULL,
	"bytes" integer NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "timeline_frames_kind_valid" CHECK ("history"."timeline_frames"."kind" in ('k', 'd', 'end')),
	CONSTRAINT "timeline_frames_bytes_positive" CHECK ("history"."timeline_frames"."bytes" > 0)
);
--> statement-breakpoint
CREATE INDEX "timeline_frames_day_idx" ON "history"."timeline_frames" USING btree ("day","id");

--> statement-breakpoint
-- Documentation: every table and column carries a COMMENT (server/db/database.test.ts fails otherwise).
COMMENT ON TABLE "history"."timeline_frames" IS 'Records of the office timeline the timelapse plays, in the order they were recorded: a keyframe (the whole office) every few minutes and a delta (what changed) in between. Only the activity summaries the snapshot already exposes; never a transcript.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."timeline_frames"."id" IS 'Row identifier; the order of the records inside a day.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."timeline_frames"."day" IS 'The day the record belongs to, in the local time zone of the server (the timelapse plays one day).';
--> statement-breakpoint
COMMENT ON COLUMN "history"."timeline_frames"."at" IS 'When the record was taken (a copy of payload.at, for range queries).';
--> statement-breakpoint
COMMENT ON COLUMN "history"."timeline_frames"."kind" IS 'Type of record: ''k'' keyframe, ''d'' delta, ''end'' marks where recording stopped (shutdown or the size limit).';
--> statement-breakpoint
COMMENT ON COLUMN "history"."timeline_frames"."bytes" IS 'Size of the record as a JSON line (with the newline); the sum per day drives the size limits.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."timeline_frames"."payload" IS 'The record itself as JSON; its shape is described in shared/timeline.ts and versioned by the v field of keyframes.';
