CREATE TABLE "crashes" (
	"message" text PRIMARY KEY NOT NULL,
	"times" integer DEFAULT 1 NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_votes" (
	"match_id" text NOT NULL,
	"cycle" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"player" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "player_votes_match_id_cycle_user_id_pk" PRIMARY KEY("match_id","cycle","user_id")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "shirt" text;--> statement-breakpoint
ALTER TABLE "player_votes" ADD CONSTRAINT "player_votes_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_votes" ADD CONSTRAINT "player_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;