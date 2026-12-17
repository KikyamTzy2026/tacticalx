import {
  pgTable, uuid, text, timestamp, integer, real, boolean, bigserial, primaryKey, index, uniqueIndex,
} from 'drizzle-orm/pg-core';

const ts = (name) => timestamp(name, { withTimezone: true });

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  username: text('username').notNull(),
  usernameLower: text('username_lower').notNull(),
  email: text('email'),
  emailLower: text('email_lower'),
  passwordHash: text('password_hash').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  lastLoginAt: ts('last_login_at'),
}, (t) => [
  uniqueIndex('users_username_lower_uq').on(t.usernameLower),
  uniqueIndex('users_email_lower_uq').on(t.emailLower),
]);

export const playerStats = pgTable('player_stats', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  kills: integer('kills').notNull().default(0),
  deaths: integer('deaths').notNull().default(0),
  headshots: integer('headshots').notNull().default(0),
  shotsFired: integer('shots_fired').notNull().default(0),
  shotsHit: integer('shots_hit').notNull().default(0),
  damageDealt: integer('damage_dealt').notNull().default(0),
  matchesPlayed: integer('matches_played').notNull().default(0),
  matchesWon: integer('matches_won').notNull().default(0),
  matchesLost: integer('matches_lost').notNull().default(0),
  matchesDrawn: integer('matches_drawn').notNull().default(0),
  playtimeSeconds: integer('playtime_seconds').notNull().default(0),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const playerSettings = pgTable('player_settings', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  sensitivity: real('sensitivity').notNull().default(1),
  adsMultiplier: real('ads_multiplier').notNull().default(0.8),
  fov: integer('fov').notNull().default(75),
  masterVolume: real('master_volume').notNull().default(0.7),
  invertY: boolean('invert_y').notNull().default(false),
  crosshairColor: text('crosshair_color').notNull().default('#00ff88'),
  crosshairSize: integer('crosshair_size').notNull().default(8),
  shadows: boolean('shadows').notNull().default(true),
  showFps: boolean('show_fps').notNull().default(false),
  loadoutPrimary: text('loadout_primary').notNull().default('ak47'),
  loadoutSecondary: text('loadout_secondary').notNull().default('deagle'),
  preferredTeam: text('preferred_team').notNull().default('auto'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const weaponStats = pgTable('weapon_stats', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  weapon: text('weapon').notNull(),
  kills: integer('kills').notNull().default(0),
  headshots: integer('headshots').notNull().default(0),
  shotsFired: integer('shots_fired').notNull().default(0),
  shotsHit: integer('shots_hit').notNull().default(0),
  damageDealt: integer('damage_dealt').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.userId, t.weapon] })]);

export const matches = pgTable('matches', {
  id: uuid('id').primaryKey().defaultRandom(),
  roomCode: text('room_code').notNull(),
  mode: text('mode').notNull().default('tdm'),
  map: text('map').notNull(),
  killLimit: integer('kill_limit').notNull(),
  timeLimit: integer('time_limit').notNull(),
  redScore: integer('red_score').notNull().default(0),
  blueScore: integer('blue_score').notNull().default(0),
  winnerTeam: text('winner_team'),
  endReason: text('end_reason').notNull(),
  hostUserId: uuid('host_user_id').references(() => users.id, { onDelete: 'set null' }),
  startedAt: ts('started_at').notNull(),
  endedAt: ts('ended_at').notNull(),
  durationSeconds: integer('duration_seconds').notNull().default(0),
}, (t) => [index('matches_ended_at_idx').on(t.endedAt)]);

export const matchTeams = pgTable('match_teams', {
  matchId: uuid('match_id').notNull().references(() => matches.id, { onDelete: 'cascade' }),
  team: text('team').notNull(),
  score: integer('score').notNull().default(0),
  playerCount: integer('player_count').notNull().default(0),
  won: boolean('won').notNull().default(false),
}, (t) => [primaryKey({ columns: [t.matchId, t.team] })]);

export const matchPlayers = pgTable('match_players', {
  id: uuid('id').primaryKey().defaultRandom(),
  matchId: uuid('match_id').notNull().references(() => matches.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  team: text('team').notNull(),
  kills: integer('kills').notNull().default(0),
  deaths: integer('deaths').notNull().default(0),
  headshots: integer('headshots').notNull().default(0),
  damageDealt: integer('damage_dealt').notNull().default(0),
  shotsFired: integer('shots_fired').notNull().default(0),
  shotsHit: integer('shots_hit').notNull().default(0),
  secondsPlayed: integer('seconds_played').notNull().default(0),
  result: text('result').notNull(),
}, (t) => [
  index('match_players_user_idx').on(t.userId),
  index('match_players_match_idx').on(t.matchId),
]);

export const kills = pgTable('kills', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  matchId: uuid('match_id').notNull().references(() => matches.id, { onDelete: 'cascade' }),
  killerId: uuid('killer_id').references(() => users.id, { onDelete: 'set null' }),
  victimId: uuid('victim_id').references(() => users.id, { onDelete: 'set null' }),
  weapon: text('weapon').notNull(),
  headshot: boolean('headshot').notNull().default(false),
  killerTeam: text('killer_team').notNull(),
  victimTeam: text('victim_team').notNull(),
  matchTimeMs: integer('match_time_ms').notNull().default(0),
}, (t) => [
  index('kills_match_idx').on(t.matchId),
  index('kills_killer_idx').on(t.killerId),
]);
