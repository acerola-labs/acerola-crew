CREATE TABLE "history"."day_stats" (
	"day" date PRIMARY KEY NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "history"."day_stats_hours" (
	"day" date NOT NULL,
	"hour_start" timestamp with time zone NOT NULL,
	"wait_wall_ms" double precision DEFAULT 0 NOT NULL,
	"ms_waiting" double precision DEFAULT 0 NOT NULL,
	"ms_working" double precision DEFAULT 0 NOT NULL,
	"ms_idle" double precision DEFAULT 0 NOT NULL,
	"ms_shell" double precision DEFAULT 0 NOT NULL,
	"prompts" double precision DEFAULT 0 NOT NULL,
	"tool_calls" double precision DEFAULT 0 NOT NULL,
	"tasks_done" double precision DEFAULT 0 NOT NULL,
	"tokens_in" double precision DEFAULT 0 NOT NULL,
	"tokens_out" double precision DEFAULT 0 NOT NULL,
	"cost_usd" double precision DEFAULT 0 NOT NULL,
	CONSTRAINT "day_stats_hours_pkey" PRIMARY KEY("day","hour_start")
);
--> statement-breakpoint
CREATE TABLE "history"."day_stats_labels" (
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"item_key" text NOT NULL,
	"name" text NOT NULL,
	"short" text,
	"color" text,
	CONSTRAINT "day_stats_labels_pkey" PRIMARY KEY("day","kind","item_key"),
	CONSTRAINT "day_stats_labels_kind_valid" CHECK ("history"."day_stats_labels"."kind" in ('room', 'account'))
);
--> statement-breakpoint
CREATE TABLE "history"."day_stats_parts" (
	"day" date NOT NULL,
	"hour_start" timestamp with time zone NOT NULL,
	"kind" text NOT NULL,
	"item_key" text NOT NULL,
	"ms_waiting" double precision DEFAULT 0 NOT NULL,
	"ms_working" double precision DEFAULT 0 NOT NULL,
	"ms_idle" double precision DEFAULT 0 NOT NULL,
	"ms_shell" double precision DEFAULT 0 NOT NULL,
	"prompts" double precision DEFAULT 0 NOT NULL,
	"tool_calls" double precision DEFAULT 0 NOT NULL,
	"tasks_done" double precision DEFAULT 0 NOT NULL,
	"tokens_in" double precision DEFAULT 0 NOT NULL,
	"tokens_out" double precision DEFAULT 0 NOT NULL,
	"cost_usd" double precision DEFAULT 0 NOT NULL,
	CONSTRAINT "day_stats_parts_pkey" PRIMARY KEY("day","hour_start","kind","item_key"),
	CONSTRAINT "day_stats_parts_kind_valid" CHECK ("history"."day_stats_parts"."kind" in ('room', 'account'))
);
--> statement-breakpoint
CREATE TABLE "history"."day_stats_presence" (
	"day" date NOT NULL,
	"hour_start" timestamp with time zone NOT NULL,
	"agent_key" text NOT NULL,
	"room_key" text NOT NULL,
	"account_key" text NOT NULL,
	CONSTRAINT "day_stats_presence_pkey" PRIMARY KEY("day","hour_start","agent_key")
);
--> statement-breakpoint
CREATE TABLE "history"."day_stats_waits" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "history"."day_stats_waits_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"day" date NOT NULL,
	"agent_key" text NOT NULL,
	"agent_name" text NOT NULL,
	"room_key" text NOT NULL,
	"account_key" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone NOT NULL,
	"reason" text,
	"is_open" boolean DEFAULT false NOT NULL,
	CONSTRAINT "day_stats_waits_range" CHECK ("history"."day_stats_waits"."ended_at" >= "history"."day_stats_waits"."started_at")
);
--> statement-breakpoint
ALTER TABLE "history"."day_stats_hours" ADD CONSTRAINT "day_stats_hours_day_day_stats_day_fk" FOREIGN KEY ("day") REFERENCES "history"."day_stats"("day") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "history"."day_stats_labels" ADD CONSTRAINT "day_stats_labels_day_day_stats_day_fk" FOREIGN KEY ("day") REFERENCES "history"."day_stats"("day") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "history"."day_stats_parts" ADD CONSTRAINT "day_stats_parts_hour_fk" FOREIGN KEY ("day","hour_start") REFERENCES "history"."day_stats_hours"("day","hour_start") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "history"."day_stats_presence" ADD CONSTRAINT "day_stats_presence_hour_fk" FOREIGN KEY ("day","hour_start") REFERENCES "history"."day_stats_hours"("day","hour_start") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "history"."day_stats_waits" ADD CONSTRAINT "day_stats_waits_day_day_stats_day_fk" FOREIGN KEY ("day") REFERENCES "history"."day_stats"("day") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "day_stats_waits_day_idx" ON "history"."day_stats_waits" USING btree ("day");

--> statement-breakpoint
-- Documentation: every table and column carries a COMMENT (server/db/database.test.ts fails otherwise).
COMMENT ON TABLE "history"."day_stats" IS 'One row per stored day (the day in the server time zone). Parent of every other day_stats table; deleting it deletes the whole day.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats"."day" IS 'The day, YYYY-MM-DD in the time zone of the server that recorded it.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats"."updated_at" IS 'When the day was last saved.';
--> statement-breakpoint
COMMENT ON TABLE "history"."day_stats_hours" IS 'Totals of one hour (aligned to UTC) of a day: time per state and counts, across every agent.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."day" IS 'The day this hour belongs to (history.day_stats).';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."hour_start" IS 'Start of the hour (aligned to UTC).';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."wait_wall_ms" IS 'Wall-clock time with at least one agent waiting for the user, in milliseconds (agents are not added up).';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."ms_waiting" IS 'Agent time spent waiting for the user, in milliseconds (two agents waiting 1 h = 2 h).';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."ms_working" IS 'Agent time spent working, in milliseconds.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."ms_idle" IS 'Agent time spent idle, in milliseconds.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."ms_shell" IS 'Agent time spent running a shell command, in milliseconds.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."prompts" IS 'Prompts the user sent.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."tool_calls" IS 'Tool calls the agents made.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."tasks_done" IS 'Tasks the agents finished.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."tokens_in" IS 'Input tokens used.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."tokens_out" IS 'Output tokens used.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_hours"."cost_usd" IS 'Cost in US dollars, as reported by the agent tool.';
--> statement-breakpoint
COMMENT ON TABLE "history"."day_stats_parts" IS 'The same measures of an hour split by room or by account. One row per hour and per room or account.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."day" IS 'The day this row belongs to.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."hour_start" IS 'Start of the hour; with day it points to history.day_stats_hours.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."kind" IS 'What item_key identifies: ''room'' or ''account''.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."item_key" IS 'Room id (the project folder) when kind is room; account id when kind is account.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."ms_waiting" IS 'Agent time spent waiting for the user, in milliseconds (two agents waiting 1 h = 2 h).';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."ms_working" IS 'Agent time spent working, in milliseconds.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."ms_idle" IS 'Agent time spent idle, in milliseconds.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."ms_shell" IS 'Agent time spent running a shell command, in milliseconds.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."prompts" IS 'Prompts the user sent.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."tool_calls" IS 'Tool calls the agents made.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."tasks_done" IS 'Tasks the agents finished.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."tokens_in" IS 'Input tokens used.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."tokens_out" IS 'Output tokens used.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_parts"."cost_usd" IS 'Cost in US dollars, as reported by the agent tool.';
--> statement-breakpoint
COMMENT ON TABLE "history"."day_stats_presence" IS 'Who was present in an hour: one row per session or subagent, with the room and account it was in. Counts sessions and subagents.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_presence"."day" IS 'The day this row belongs to.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_presence"."hour_start" IS 'Start of the hour; with day it points to history.day_stats_hours.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_presence"."agent_key" IS 'Presence key: ''m:<sessionId>'' for a session or ''s:<id>'' for a subagent.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_presence"."room_key" IS 'Room the agent was in (the project folder).';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_presence"."account_key" IS 'Account the agent used.';
--> statement-breakpoint
COMMENT ON TABLE "history"."day_stats_labels" IS 'Display names of the rooms and accounts that appear in a day, as they were that day (the names may change later).';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_labels"."day" IS 'The day this row belongs to.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_labels"."kind" IS 'What item_key identifies: ''room'' or ''account''.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_labels"."item_key" IS 'Room id or account id, like in history.day_stats_parts.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_labels"."name" IS 'Name shown for the room or account.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_labels"."short" IS 'Very short label of an account (1 to 3 characters). Null for rooms.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_labels"."color" IS 'Identification color of an account as #rrggbb. Null for rooms.';
--> statement-breakpoint
COMMENT ON TABLE "history"."day_stats_waits" IS 'Each time an agent waited for the user (continuous waiting status), for the ranking of the longest waits.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_waits"."id" IS 'Row identifier.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_waits"."day" IS 'The day this wait belongs to.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_waits"."agent_key" IS 'Id of the agent that waited.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_waits"."agent_name" IS 'Name of the agent when it waited.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_waits"."room_key" IS 'Room the agent was in.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_waits"."account_key" IS 'Account the agent used.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_waits"."started_at" IS 'When the wait began.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_waits"."ended_at" IS 'When the wait ended (or the last sample, while it is open).';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_waits"."reason" IS 'Why the agent waited (for example "approve a permission"), when known.';
--> statement-breakpoint
COMMENT ON COLUMN "history"."day_stats_waits"."is_open" IS 'True while the agent was still waiting at the last sample; kept when the server stopped during the wait.';
