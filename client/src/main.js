import './style.css';
import { api, setToken, getToken } from './api.js';
import { net } from './net.js';
import * as game from './game.js';
import { sfx } from './audio.js';
import { WEAPONS, PRIMARIES, SECONDARIES } from '../../shared/weapons.js';

const $ = (id) => document.getElementById(id);
const ui = $('ui');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { user: null, settings: null, stats: null, state: null, myId: null, screen: '' };

const DEFAULT_SETTINGS = { sensitivity: 1, adsMultiplier: 0.8, fov: 75, masterVolume: 0.7, invertY: false, crosshairColor: '#00ff88', crosshairSize: 8, shadows: true, showFps: false };

function toast(msg, err = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  $('toasts').appendChild(t);
  setTimeout(() => t.remove(), 3500);
}
function show(html, screen) {
  S.screen = screen;
  ui.classList.remove('hidden');
  ui.innerHTML = html;
}
const q = (sel) => ui.querySelector(sel);
const on = (sel, ev, fn) => q(sel)?.addEventListener(ev, fn);
const header = (sub) => `<h1 class="logo">TACTICAL <span>STRIKE</span></h1><div class="sub">${sub}</div>`;

// ------------------------------------------------------------------ auth
function screenAuth(mode = 'login', error = '') {
  const reg = mode === 'register';
  show(`<div class="panel">${header('Online Tactical FPS')}
    <div class="tabs"><button data-m="login" class="${reg ? '' : 'on'}">Login</button><button data-m="register" class="${reg ? 'on' : ''}">Register</button></div>
    <form id="af" autocomplete="on">
      <label>Username</label><input type="text" name="username" maxlength="16" autocomplete="username" required />
      ${reg ? '<label>Email (optional)</label><input type="email" name="email" maxlength="254" autocomplete="email" />' : ''}
      <label>Password</label><input type="password" name="password" minlength="${reg ? 8 : 1}" maxlength="72" autocomplete="${reg ? 'new-password' : 'current-password'}" required />
      <div class="err" id="aerr">${esc(error)}</div>
      <button class="btn" type="submit">${reg ? 'Create account' : 'Log in'}</button>
    </form></div>`, 'auth');
  ui.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => screenAuth(b.dataset.m)));
  on('#af', 'submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = q('button[type=submit]'); btn.disabled = true;
    try {
      const body = { username: f.username.trim(), password: f.password };
      if (reg && f.email) body.email = f.email.trim();
      const r = await api(reg ? '/auth/register' : '/auth/login', { method: 'POST', body });
      setToken(r.token);
      sfx.unlock();
      await boot();
    } catch (err) {
      btn.disabled = false;
      q('#aerr').textContent = err.message;
    }
  });
}

async function boot() {
  const me = await api('/me');
  S.user = me.user; S.stats = me.stats; S.settings = { ...DEFAULT_SETTINGS, ...me.settings };
  sfx.setVolume(S.settings.masterVolume);
  await net.connect({
    onState: onRoomState, onSnap: game.onSnap, onEvent: game.onEvent,
    onDisconnect: () => { if (!getToken()) return; game.stop(); S.state = null; toast('Disconnected from server', true); if (S.user) screenMenu(); },
    onKicked: (m) => { toast(m, true); setToken(null); S.user = null; game.stop(); location.reload(); },
  });
  screenPlay();
}

function logout() {
  setToken(null); net.disconnect(); game.stop();
  S.user = null; S.state = null;
  location.reload(); // starts a fresh guest session automatically
}

// ------------------------------------------------------------------ menu
function screenMenu() {
  const s = S.stats || {};
  show(`<div class="panel">${header('Team Deathmatch · Dockside')}
    <div class="menu-user">Operator <b>${esc(S.user.username)}</b><br/><span class="muted">${s.kills ?? 0} kills · ${s.deaths ?? 0} deaths · K/D ${s.kd ?? 0}</span></div>
    <button class="btn" id="play">Play</button>
    <button class="btn ghost" id="profile">Profile</button>
    <button class="btn ghost" id="lb">Leaderboard</button>
    <button class="btn ghost" id="settings">Settings</button>
    <button class="btn ghost" id="logout">Log out</button></div>`, 'menu');
  on('#play', 'click', screenPlay);
  on('#profile', 'click', () => screenProfile(S.user.username));
  on('#lb', 'click', () => screenLeaderboard('kills'));
  on('#settings', 'click', screenSettings);
  on('#logout', 'click', logout);
  api('/me').then((m) => { S.stats = m.stats; }).catch(() => {});
}

// ------------------------------------------------------------------ rooms
async function screenPlay() {
  show(`<div class="panel wide">${header('Multiplayer')}
    <div class="grid2"><div>
      <h2>Create room</h2>
      <label>Room name</label><input type="text" id="rname" maxlength="24" placeholder="My room" />
      <div class="row"><div><label>Kill limit</label><select id="rkl"><option>25</option><option selected>50</option><option>75</option><option>100</option></select></div>
      <div><label>Time</label><select id="rtl"><option value="300">5 min</option><option value="600" selected>10 min</option><option value="900">15 min</option></select></div>
      <div><label>Players</label><select id="rmax"><option>4</option><option>6</option><option>8</option><option selected>10</option><option>12</option><option>16</option></select></div></div>
      <button class="btn" id="create">Create room</button>
    </div><div>
      <h2>Join room</h2>
      <label>Room code</label><input type="text" id="rcode" maxlength="5" placeholder="ABCDE" style="text-transform:uppercase;letter-spacing:6px;font-size:22px;text-align:center" />
      <button class="btn blue" id="join">Join</button>
      <h3 style="margin-top:22px">Open rooms <button class="btn small ghost" id="refresh" style="float:right">Refresh</button></h3>
      <div id="rooms" class="muted">Loading…</div>
    </div></div>
    <button class="btn ghost" id="back">Back</button></div>`, 'play');
  on('#back', 'click', screenMenu);
  on('#create', 'click', async () => {
    const r = await net.request('room:create', {
      name: q('#rname').value, killLimit: +q('#rkl').value, timeLimit: +q('#rtl').value, maxPlayers: +q('#rmax').value,
    });
    enterRoom(r);
  });
  const doJoin = async (code) => enterRoom(await net.request('room:join', { code }));
  on('#join', 'click', () => doJoin(q('#rcode').value));
  on('#rcode', 'keydown', (e) => { if (e.key === 'Enter') doJoin(q('#rcode').value); });
  const refresh = async () => {
    const list = await new Promise((res) => net.socket?.emit('rooms:list', res));
    const el = q('#rooms'); if (!el) return;
    el.innerHTML = list?.length ? list.map((r) => `<div class="roomrow"><span><b>${esc(r.name)}</b> <span class="muted">${esc(r.code)} · ${r.players}/${r.max} · ${r.status}</span></span><button class="btn small" data-code="${esc(r.code)}">Join</button></div>`).join('') : 'No open rooms - create one!';
    el.querySelectorAll('button[data-code]').forEach((b) => b.addEventListener('click', () => doJoin(b.dataset.code)));
  };
  on('#refresh', 'click', refresh);
  refresh();
}

function enterRoom(r) {
  if (!r?.ok) return toast(r?.error || 'Could not join room', true);
  S.myId = r.id;
  onRoomState(r.state);
}

function myPlayer() { return S.state?.players.find((p) => p.id === S.myId); }

function onRoomState(st) {
  S.state = st;
  if (st.status === 'playing' && !game.isRunning()) return startGame();
  if (st.status === 'lobby' && game.isRunning()) { game.stop(); return screenLobby(); }
  if (game.isRunning()) return game.onRoster();
  if (S.screen === 'lobby' || S.screen === 'play') {
    // Ping-only updates arrive every 2s; don't rebuild the lobby (it would close open dropdowns).
    const sig = JSON.stringify([st.status, st.host, st.players.map((p) => [p.id, p.team, p.host, p.name])]);
    if (S.screen === 'lobby' && sig === S.lobbySig) return;
    S.lobbySig = sig;
    screenLobby();
  }
}

function startGame() {
  ui.classList.add('hidden');
  game.start({ me: { id: S.myId }, settings: S.settings, getState: () => S.state, myTeam: () => myPlayer()?.team, onLeave: leaveRoom });
}

async function leaveRoom() {
  await net.request('room:leave');
  game.stop();
  S.state = null;
  screenPlay();
}
$('leaveBtn').addEventListener('click', (e) => { e.stopPropagation(); leaveRoom(); });

function screenLobby() {
  const st = S.state;
  if (!st) return screenPlay();
  const me = myPlayer();
  const isHost = st.host === S.myId;
  const team = (t) => `<div class="team ${t}"><h3 style="color:var(--${t})">${t.toUpperCase()} TEAM (${st.players.filter((p) => p.team === t).length})</h3><ul>${
    st.players.filter((p) => p.team === t).map((p) => `<li>${esc(p.name)}${p.host ? ' <span class="muted">★ host</span>' : ''}${p.id === S.myId ? ' <span class="muted">(you)</span>' : ''}</li>`).join('')}</ul>
    ${me?.team !== t ? `<button class="btn small ${t}" data-team="${t}" style="margin-top:10px">Join ${t}</button>` : ''}</div>`;
  const opts = (list, cur) => list.map((id) => `<option value="${id}" ${id === cur ? 'selected' : ''}>${WEAPONS[id].name}</option>`).join('');
  show(`<div class="panel wide">${header(esc(st.settings.name))}
    <div class="codebox" id="code" title="Click to copy">${esc(st.code)}</div>
    <p class="sub" style="margin:0 0 16px">Share this code · ${st.settings.killLimit} kills or ${Math.round(st.settings.timeLimit / 60)} min · up to ${st.settings.maxPlayers} players</p>
    ${st.status === 'ended' ? '<p class="sub">Previous match finished - returning to lobby…</p>' : ''}
    <div class="grid2">${team('red')}${team('blue')}</div>
    <div class="row" style="margin-top:6px"><div><label>Primary weapon</label><select id="lp">${opts(PRIMARIES, me?.lo[0])}</select></div>
    <div><label>Secondary weapon</label><select id="ls">${opts(SECONDARIES, me?.lo[1])}</select></div></div>
    ${isHost ? '<button class="btn" id="start">Start match</button>' : '<p class="sub" style="margin:18px 0 0">Waiting for the host to start…</p>'}
    <button class="btn ghost" id="leave">Leave room</button></div>`, 'lobby');
  ui.querySelectorAll('button[data-team]').forEach((b) => b.addEventListener('click', async () => {
    const r = await net.request('room:team', b.dataset.team);
    if (!r?.ok) toast('That team is full', true);
  }));
  const sendLoadout = () => net.emit('room:loadout', { primary: q('#lp').value, secondary: q('#ls').value });
  on('#lp', 'change', sendLoadout); on('#ls', 'change', sendLoadout);
  on('#code', 'click', () => { navigator.clipboard?.writeText(st.code).then(() => toast('Room code copied')); });
  on('#start', 'click', async () => {
    sfx.unlock();
    const r = await net.request('room:start');
    if (!r?.ok) toast(r?.error || 'Could not start', true);
  });
  on('#leave', 'click', leaveRoom);
}

// ------------------------------------------------------------------ settings
function screenSettings() {
  const s = S.settings;
  const slider = (id, label, min, max, step, val) => `<label>${label}: <b id="${id}v">${val}</b></label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}" />`;
  show(`<div class="panel">${header('Settings')}
    ${slider('sens', 'Mouse sensitivity', 0.1, 4, 0.05, s.sensitivity)}
    ${slider('ads', 'Aim-down-sights multiplier', 0.2, 1.5, 0.05, s.adsMultiplier)}
    ${slider('fov', 'Field of view', 60, 100, 1, s.fov)}
    ${slider('vol', 'Master volume', 0, 1, 0.05, s.masterVolume)}
    <div class="row"><div><label>Crosshair colour</label><input type="color" id="cc" value="${esc(s.crosshairColor)}" style="width:100%;height:40px;border:0;background:none" /></div>
    <div>${slider('cs', 'Crosshair size', 2, 20, 1, s.crosshairSize)}</div></div>
    <label><input type="checkbox" id="inv" ${s.invertY ? 'checked' : ''} style="width:auto"> Invert Y axis</label>
    <label><input type="checkbox" id="sh" ${s.shadows ? 'checked' : ''} style="width:auto"> Shadows (reload page to apply)</label>
    <label><input type="checkbox" id="fps" ${s.showFps ? 'checked' : ''} style="width:auto"> Show FPS</label>
    <button class="btn" id="save">Save</button><button class="btn ghost" id="back">Back</button></div>`, 'settings');
  for (const [id, key] of [['sens', 'sens'], ['ads', 'ads'], ['fov', 'fov'], ['vol', 'vol'], ['cs', 'cs']]) on('#' + key, 'input', (e) => { q('#' + id + 'v').textContent = e.target.value; });
  on('#back', 'click', screenMenu);
  on('#save', 'click', async () => {
    const body = {
      sensitivity: +q('#sens').value, adsMultiplier: +q('#ads').value, fov: +q('#fov').value, masterVolume: +q('#vol').value,
      crosshairColor: q('#cc').value, crosshairSize: +q('#cs').value, invertY: q('#inv').checked, shadows: q('#sh').checked, showFps: q('#fps').checked,
    };
    try {
      const r = await api('/settings', { method: 'PUT', body });
      S.settings = { ...DEFAULT_SETTINGS, ...r.settings };
      sfx.setVolume(S.settings.masterVolume);
      toast('Settings saved');
      screenMenu();
    } catch (e) { toast(e.message, true); }
  });
}

// ------------------------------------------------------------------ profile / leaderboard
async function screenProfile(name) {
  show(`<div class="panel wide">${header('Player profile')}<p class="muted" style="text-align:center">Loading…</p></div>`, 'profile');
  try {
    const p = await api(`/profile/${encodeURIComponent(name)}`);
    const s = p.stats;
    const card = (v, l) => `<div class="card"><b>${v}</b><span>${l}</span></div>`;
    show(`<div class="panel wide">${header('Player profile')}
      <h2 style="text-align:center;color:var(--acc)">${esc(p.user.username)}</h2>
      <div class="grid4">${card(s.kills, 'Kills')}${card(s.deaths, 'Deaths')}${card(s.kd, 'K/D')}${card(s.headshotRate + '%', 'Headshots')}
        ${card(s.accuracy + '%', 'Accuracy')}${card(s.matchesPlayed, 'Matches')}${card(s.winRate + '%', 'Win rate')}${card(Math.round(s.playtimeSeconds / 60) + 'm', 'Playtime')}</div>
      <div class="grid2" style="margin-top:18px"><div><h3>Weapon stats</h3><table><tr><th>Weapon</th><th class="num">Kills</th><th class="num">HS</th><th class="num">Acc</th></tr>${
        p.weapons.map((w) => `<tr><td>${esc(WEAPONS[w.weapon]?.name || w.weapon)}</td><td class="num">${w.kills}</td><td class="num">${w.headshots}</td><td class="num">${w.shotsFired ? Math.round((w.shotsHit / w.shotsFired) * 100) : 0}%</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No matches yet</td></tr>'}</table></div>
      <div><h3>Match history</h3><table><tr><th>Result</th><th>Score</th><th class="num">K/D</th></tr>${
        p.history.map((m) => `<tr><td class="${m.result}">${m.result.toUpperCase()}</td><td>${m.redScore}-${m.blueScore} <span class="muted">${esc(m.team)}</span></td><td class="num">${m.kills}/${m.deaths}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No matches yet</td></tr>'}</table></div></div>
      <button class="btn ghost" id="back">Back</button></div>`, 'profile');
    on('#back', 'click', screenMenu);
  } catch (e) { toast(e.message, true); screenMenu(); }
}

async function screenLeaderboard(sort) {
  try {
    const r = await api(`/leaderboard?sort=${sort}&limit=25`);
    const tabs = [['kills', 'Kills'], ['kd', 'K/D'], ['wins', 'Wins'], ['headshots', 'Headshots']];
    show(`<div class="panel wide">${header('Leaderboard')}
      <div class="tabs">${tabs.map(([k, l]) => `<button data-s="${k}" class="${k === sort ? 'on' : ''}">${l}</button>`).join('')}</div>
      <table><tr><th>#</th><th>Player</th><th class="num">Kills</th><th class="num">Deaths</th><th class="num">K/D</th><th class="num">Wins</th><th class="num">HS</th><th class="num">Matches</th></tr>${
        r.rows.map((x) => `<tr><td>${x.rank}</td><td><a href="#" data-u="${esc(x.username)}" style="color:var(--acc);text-decoration:none">${esc(x.username)}</a></td><td class="num">${x.kills}</td><td class="num">${x.deaths}</td><td class="num">${x.kd}</td><td class="num">${x.matchesWon}</td><td class="num">${x.headshots}</td><td class="num">${x.matchesPlayed}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No ranked players yet - finish a match!</td></tr>'}</table>
      <button class="btn ghost" id="back">Back</button></div>`, 'leaderboard');
    ui.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => screenLeaderboard(b.dataset.s)));
    ui.querySelectorAll('a[data-u]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); screenProfile(a.dataset.u); }));
    on('#back', 'click', screenMenu);
  } catch (e) { toast(e.message, true); screenMenu(); }
}

// ------------------------------------------------------------------ start
(async () => {
  try {
    // Reuse this device's guest session, or create one through the server.
    if (!getToken()) {
      const guest = await api('/auth/guest', { method: 'POST' });
      setToken(guest.token);
    }
    await boot();
  } catch (e) {
    if (e.status === 401) {
      setToken(null);
      show(`<div class="panel">${header('Session expired')}<p class="sub">Refresh the page to create a new guest session.</p></div>`, 'error');
    } else {
      show(`<div class="panel">${header('Server unavailable')}<p class="err">${esc(e.message)}</p><button class="btn" id="retry">Retry</button></div>`, 'error');
      on('#retry', 'click', () => location.reload());
    }
  }
})();
