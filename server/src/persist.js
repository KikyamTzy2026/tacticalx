import { sql } from 'drizzle-orm';
import { db } from './db/index.js';
import { matches, matchTeams, matchPlayers, kills, playerStats, weaponStats } from './db/schema.js';
import { MAP_NAME } from '../../shared/map.js';

/** Writes a finished match and updates every participant's lifetime statistics in one transaction. */
export async function persistMatch(m) {
  await db.transaction(async (tx) => {
    const [row] = await tx.insert(matches).values({
      roomCode: m.roomCode,
      mode: 'tdm',
      map: MAP_NAME,
      killLimit: m.killLimit,
      timeLimit: m.timeLimit,
      redScore: m.score.red,
      blueScore: m.score.blue,
      winnerTeam: m.winner,
      endReason: m.reason,
      hostUserId: m.hostUserId,
      startedAt: new Date(m.startedAt),
      endedAt: new Date(m.endedAt),
      durationSeconds: Math.max(0, Math.round((m.endedAt - m.startedAt) / 1000)),
    }).returning({ id: matches.id });
    const matchId = row.id;

    await tx.insert(matchTeams).values(['red', 'blue'].map((team) => ({
      matchId, team, score: m.score[team],
      playerCount: m.participants.filter((p) => p.team === team).length,
      won: m.winner === team,
    })));

    for (const p of m.participants) {
      const result = !m.winner ? 'draw' : p.team === m.winner ? 'win' : 'loss';
      await tx.insert(matchPlayers).values({
        matchId, userId: p.userId, team: p.team, kills: p.kills, deaths: p.deaths, headshots: p.headshots,
        damageDealt: Math.round(p.damage), shotsFired: p.shots, shotsHit: p.hits,
        secondsPlayed: Math.round(p.seconds), result,
      });
      await tx.update(playerStats).set({
        kills: sql`${playerStats.kills} + ${p.kills}`,
        deaths: sql`${playerStats.deaths} + ${p.deaths}`,
        headshots: sql`${playerStats.headshots} + ${p.headshots}`,
        shotsFired: sql`${playerStats.shotsFired} + ${p.shots}`,
        shotsHit: sql`${playerStats.shotsHit} + ${p.hits}`,
        damageDealt: sql`${playerStats.damageDealt} + ${Math.round(p.damage)}`,
        matchesPlayed: sql`${playerStats.matchesPlayed} + 1`,
        matchesWon: sql`${playerStats.matchesWon} + ${result === 'win' ? 1 : 0}`,
        matchesLost: sql`${playerStats.matchesLost} + ${result === 'loss' ? 1 : 0}`,
        matchesDrawn: sql`${playerStats.matchesDrawn} + ${result === 'draw' ? 1 : 0}`,
        playtimeSeconds: sql`${playerStats.playtimeSeconds} + ${Math.round(p.seconds)}`,
        updatedAt: new Date(),
      }).where(sql`${playerStats.userId} = ${p.userId}`);

      for (const [weapon, w] of Object.entries(p.weapons)) {
        await tx.insert(weaponStats).values({
          userId: p.userId, weapon, kills: w.kills, headshots: w.headshots,
          shotsFired: w.shots, shotsHit: w.hits, damageDealt: Math.round(w.damage),
        }).onConflictDoUpdate({
          target: [weaponStats.userId, weaponStats.weapon],
          set: {
            kills: sql`${weaponStats.kills} + excluded.kills`,
            headshots: sql`${weaponStats.headshots} + excluded.headshots`,
            shotsFired: sql`${weaponStats.shotsFired} + excluded.shots_fired`,
            shotsHit: sql`${weaponStats.shotsHit} + excluded.shots_hit`,
            damageDealt: sql`${weaponStats.damageDealt} + excluded.damage_dealt`,
          },
        });
      }
    }

    for (let i = 0; i < m.killLog.length; i += 200) {
      await tx.insert(kills).values(m.killLog.slice(i, i + 200).map((k) => ({
        matchId, killerId: k.killer, victimId: k.victim, weapon: k.weapon, headshot: k.hs,
        killerTeam: k.kt, victimTeam: k.vt, matchTimeMs: Math.max(0, Math.round(k.t)),
      })));
    }
  });
}
