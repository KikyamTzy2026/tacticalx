CREATE TABLE "kills" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"match_id" uuid NOT NULL,
	"killer_id" uuid,
	"victim_id" uuid,
	"weapon" text NOT NULL,
	"headshot" boolean DEFAULT false NOT NULL,
	"killer_team" text NOT NULL,
	"victim_team" text NOT NULL,
	"match_time_ms" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"team" text NOT NULL,
	"kills" integer DEFAULT 0 NOT NULL,
	"deaths" integer DEFAULT 0 NOT NULL,
	"headshots" integer DEFAULT 0 NOT NULL,
	"damage_dealt" integer DEFAULT 0 NOT NULL,
	"shots_fired" integer DEFAULT 0 NOT NULL,
	"shots_hit" integer DEFAULT 0 NOT NULL,
	"seconds_played" integer DEFAULT 0 NOT NULL,
	"result" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_teams" (
	"match_id" uuid NOT NULL,
	"team" text NOT NULL,
	"score" integer DEFAULT 0 NOT NULL,
	"player_count" integer DEFAULT 0 NOT NULL,
	"won" boolean DEFAULT false NOT NULL,
	CONSTRAINT "match_teams_match_id_team_pk" PRIMARY KEY("match_id","team")
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_code" text NOT NULL,
	"mode" text DEFAULT 'tdm' NOT NULL,
	"map" text NOT NULL,
	"kill_limit" integer NOT NULL,
	"time_limit" integer NOT NULL,
	"red_score" integer DEFAULT 0 NOT NULL,
	"blue_score" integer DEFAULT 0 NOT NULL,
	"winner_team" text,
	"end_reason" text NOT NULL,
	"host_user_id" uuid,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone NOT NULL,
	"duration_seconds" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"sensitivity" real DEFAULT 1 NOT NULL,
	"ads_multiplier" real DEFAULT 0.8 NOT NULL,
	"fov" integer DEFAULT 75 NOT NULL,
	"master_volume" real DEFAULT 0.7 NOT NULL,
	"invert_y" boolean DEFAULT false NOT NULL,
	"crosshair_color" text DEFAULT '#00ff88' NOT NULL,
	"crosshair_size" integer DEFAULT 8 NOT NULL,
	"shadows" boolean DEFAULT true NOT NULL,
	"show_fps" boolean DEFAULT false NOT NULL,
	"loadout_primary" text DEFAULT 'ak47' NOT NULL,
	"loadout_secondary" text DEFAULT 'deagle' NOT NULL,
	"preferred_team" text DEFAULT 'auto' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_stats" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"kills" integer DEFAULT 0 NOT NULL,
	"deaths" integer DEFAULT 0 NOT NULL,
	"headshots" integer DEFAULT 0 NOT NULL,
	"shots_fired" integer DEFAULT 0 NOT NULL,
	"shots_hit" integer DEFAULT 0 NOT NULL,
	"damage_dealt" integer DEFAULT 0 NOT NULL,
	"matches_played" integer DEFAULT 0 NOT NULL,
	"matches_won" integer DEFAULT 0 NOT NULL,
	"matches_lost" integer DEFAULT 0 NOT NULL,
	"matches_drawn" integer DEFAULT 0 NOT NULL,
	"playtime_seconds" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"username_lower" text NOT NULL,
	"email" text,
	"email_lower" text,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "weapon_stats" (
	"user_id" uuid NOT NULL,
	"weapon" text NOT NULL,
	"kills" integer DEFAULT 0 NOT NULL,
	"headshots" integer DEFAULT 0 NOT NULL,
	"shots_fired" integer DEFAULT 0 NOT NULL,
	"shots_hit" integer DEFAULT 0 NOT NULL,
	"damage_dealt" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "weapon_stats_user_id_weapon_pk" PRIMARY KEY("user_id","weapon")
);
--> statement-breakpoint
ALTER TABLE "kills" ADD CONSTRAINT "kills_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kills" ADD CONSTRAINT "kills_killer_id_users_id_fk" FOREIGN KEY ("killer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kills" ADD CONSTRAINT "kills_victim_id_users_id_fk" FOREIGN KEY ("victim_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_players" ADD CONSTRAINT "match_players_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_players" ADD CONSTRAINT "match_players_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_teams" ADD CONSTRAINT "match_teams_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_host_user_id_users_id_fk" FOREIGN KEY ("host_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_settings" ADD CONSTRAINT "player_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_stats" ADD CONSTRAINT "player_stats_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weapon_stats" ADD CONSTRAINT "weapon_stats_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kills_match_idx" ON "kills" USING btree ("match_id");--> statement-breakpoint
CREATE INDEX "kills_killer_idx" ON "kills" USING btree ("killer_id");--> statement-breakpoint
CREATE INDEX "match_players_user_idx" ON "match_players" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "match_players_match_idx" ON "match_players" USING btree ("match_id");--> statement-breakpoint
CREATE INDEX "matches_ended_at_idx" ON "matches" USING btree ("ended_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_lower_uq" ON "users" USING btree ("username_lower");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_uq" ON "users" USING btree ("email_lower");