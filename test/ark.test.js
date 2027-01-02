// TITAN ARK with several accounts against a fake socket, through the bot's own command handler: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

process.env.OWNER_NUMBER = '212600574886';
delete process.env.GEMINI_API_KEY;

const { handleCommand } = await import('../commands.js');
const { loadArk, reloadArk, ARK_FILE } = await import('../ark/state.js');
const { resumeArk, stopTimers } = await import('../ark/index.js');
const { tickWar, TURN_MS } = await import('../ark/war.js');

before(async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'ark-')));
  await mkdir('session');
});
after(stopTimers);

const GROUP = 'ark@g.us';
const [A, B, C, D, E] = [1, 2, 3, 4, 5].map(n => `${n}@lid`);
const ADMIN = '9@lid';
const sent = [];
const sock = {
  user: { id: '212700000000:3@s.whatsapp.net', lid: '99@lid' },
  groupMetadata: async () => ({ participants: [...[A, B, C, D, E].map(id => ({ id })), { id: ADMIN, admin: 'admin' }] }),
  sendMessage: async (chat, message) => { sent.push({ chat, ...message }); }
};

async function send(text, from = A, mention, chat = GROUP) {
  sent.length = 0;
  const message = mention ? { extendedTextMessage: { text, contextInfo: { mentionedJid: [mention] } } } : { conversation: text };
  await handleCommand(sock, { key: { remoteJid: chat, participant: from }, pushName: `P${from[0]}`, message });
  const reply = sent.map(m => m.text || '').join('\n');
  assert.doesNotMatch(reply, /undefined|NaN|\[object|وقع مشكل/, text);
  return reply;
}
const world = async () => (await loadArk()).worlds[GROUP];
const player = async jid => (await world()).players[jid];
// Gives resources and clears the waits, so a test need not sit through them
async function rich(jid, level = 1) {
  const p = await player(jid);
  for (const k of Object.keys(p.inv)) p.inv[k] = 5000;
  p.level = Math.max(p.level, level);
  p.energy = 100;
  p.hp = 100 + (p.level - 1) * 10;
  p.wait = {};
  return p;
}

test('a new survivor gets the story, and every solo command answers', async () => {
  assert.match(await send('.ark'), /\.ark explore/);
  assert.match(await send('.ark profile'), /جزيرة غامضة[\s\S]*P1/);
  for (const text of ['.ark help', '.ark inventory', '.ark explore', '.ark missions', '.ark dinos', '.ark build', '.ark craft',
    '.ark base', '.ark resources', '.ark skills', '.ark tame', '.ark feed', '.ark ride', '.ark dino upgrade', '.ark eat',
    '.ark heal', '.ark leaderboard', '.ark ranking', '.ark tribe', '.ark war', '.ark war status', '.ark alliance', '.ark tournament']) {
    assert.ok(await send(text), text);
  }
  assert.match(await send('.ark whatever'), /\.ark help/);
  assert.match(await send('.Ark profile'), /المستوى/);
  assert.match(await send('.ark explore 6'), /المستوى 10/);
  assert.match(await send('.ark name <b>@x*\nY'), /دابا سميتك/);
  assert.doesNotMatch((await player(A)).name, /[@*\n]/);
});

test('exploring gathers, waits and cannot be doubled', async () => {
  await rich(A);
  const before = (await player(A)).stats.explore;
  const replies = await Promise.all([send('.ark explore 1'), send('.ark explore forest')]);
  assert.equal((await player(A)).stats.explore, before + 1);
  assert.match(replies.join('\n'), /تسنى/);
});

test('taming, naming, feeding, riding, upgrading and a gathering job', async () => {
  const p = await rich(A, 10);
  p.encounter = { species: 'trex', level: 2, progress: 0, until: Date.now() + 600_000 };
  for (let i = 0; i < 100 && !p.dinos.length; i++) {
    p.wait = {};
    p.energy = 100;
    p.hp = 500;
    p.encounter ??= { species: 'trex', level: 2, progress: 50, until: Date.now() + 600_000 };
    await send('.ark tame');
  }
  assert.equal(p.dinos.length, 1);
  assert.match(await send('.ark dino name 1 رعد'), /رعد/);
  assert.match(await send('.ark feed 1'), /شبع|شبعان/);
  assert.match(await send('.ark ride 1'), /سرج/);
  assert.match(await send('.ark craft saddle'), /صنعتي/);
  assert.match(await send('.ark ride 1'), /ركبتي/);
  assert.match(await send('.ark dino upgrade 1'), /Lv3/);
  assert.match(await send('.ark dino send 1 forest'), /مشى/);
  assert.match(await send('.ark dino collect'), /ما رجع/);
  p.dinos[0].job.until = 0;
  assert.match(await send('.ark dino collect'), /رجعو/);
});

test('building, storing, crafting, skills and mission rewards paid once', async () => {
  await rich(A, 10);
  for (const text of ['.ark build house', '.ark build medium', '.ark build castle', '.ark build storage', '.ark build walls', '.ark build stable']) {
    assert.match(await send(text), /تبنى/, text);
  }
  assert.match(await send('.ark base'), /قلعة/);
  assert.match(await send('.ark base store wood 100'), /خبيتي 100/);
  assert.match(await send('.ark base take wood 101'), /عندك غير 100/);
  assert.match(await send('.ark base store wood -5'), /هكا/);
  (await player(A)).level = 10;
  assert.match(await send('.ark craft titan'), /المستوى 12/);
  assert.match(await send('.ark craft 1'), /صنعتي/);
  assert.match(await send('.ark craft medkit'), /صنعتي/);
  (await player(A)).hp = 10;
  assert.match(await send('.ark heal'), /داويتي/);
  (await player(A)).points = 1;
  assert.match(await send('.ark skill combat'), /ولات 1/);
  const p = await player(A);
  await send('.ark missions');
  p.missions.daily.progress.explore = 5;
  assert.match(await send('.ark missions claim'), /الجوائز/);
  assert.doesNotMatch(await send('.ark missions claim'), /استكشف 5/);
});

test('tribes: create, invite, request, one tribe each, roles, storage and alliances', async () => {
  for (const [jid, from] of [[B, B], [C, C], [D, D], [E, E]]) { await send('.ark profile', from); await rich(jid); }
  await rich(A);
  assert.match(await send('.ark tribe create الصقور 🦅'), /🦅 الصقور/);
  assert.match(await send('.ark tribe create الذئاب 🐺', C), /🐺 الذئاب/);
  assert.match(await send('.ark tribe create الصقور', D), /مأخودة/);
  assert.match(await send('.ark tribe invite @2', A, B), /معروض/);
  assert.match(await send('.ark tribe join الصقور', B), /دخل/);
  assert.match(await send('.ark tribe join الذئاب', B), /فجوج/);
  assert.match(await send('.ark tribe join الذئاب', D), /طلب انضمام/);
  assert.match(await send('.ark tribe accept @4', B, D), /قائد/);
  assert.match(await send('.ark tribe accept @4', C, D), /دخل/);
  assert.match(await send('.ark tribe deputy @2', A, B), /النائب/);
  assert.match(await send('.ark tribe members', B), /👑 @1[\s\S]*P2/);
  assert.match(await send('.ark tribe donate wood 1000', A), /للقبيلة/);
  assert.match(await send('.ark tribe donate stone 1000', A), /للقبيلة/);
  assert.match(await send('.ark tribe donate iron 100', A), /للقبيلة/);
  assert.match(await send('.ark tribe withdraw wood 1', D), /قائد/);
  assert.match(await send('.ark tribe withdraw wood 1', B), /خرجتي 1/);
  assert.match(await send('.ark tribe upgrade'), /XP للقبيلة/);
  assert.match(await send('.ark tribe walls'), /السور ولا 1/);
  await send('.ark tribe create الأسود 🦁', E);
  assert.match(await send('.ark alliance الأسود'), /طلبات التحالف/);
  assert.match(await send('.ark alliance accept الصقور', E), /تحالف جديد/);
  assert.match(await send('.ark war declare الأسود'), /حليف/);
  // The same name in another group is another tribe, with nothing shared
  assert.match(await send('.ark tribe', A, null, 'other@g.us'), /ما عندكش قبيلة/);
});

// Plays the war to its end, each fighter attacking the first living enemy on their turn
async function fight() {
  for (let i = 0; i < 300; i++) {
    const war = (await world()).war;
    if (!war || war.state !== 'fight') return;
    const jid = war.order[war.turn];
    const side = war.a.fighters.some(f => f.jid === jid) ? war.b : war.a;
    const target = side.fighters.findIndex(f => f.hp > 0) + 1;
    await send(`.ark war ${i % 5 === 4 ? 'defend' : i % 3 ? 'attack' : 'skill'} ${target}`, jid);
    // A skill still resting keeps the turn
    const after = (await world()).war;
    if (after?.state === 'fight' && after.order[after.turn] === jid) await send(`.ark war attack ${target}`, jid);
  }
  assert.fail('the war never ended');
}

test('a whole war: declare, accept, join, ally, turns, rewards and no repeat', async () => {
  assert.match(await send('.ark war attack 1'), /ما كاين حتى حرب/);
  assert.match(await send('.ark war declare الذئاب 10', D), /قائد/);
  assert.match(await send('.ark war declare الذئاب 10'), /إعلان حرب/);
  assert.match(await send('.ark war attack 1'), /ما بداتش/);
  assert.match(await send('.ark war accept', B), /قائد/);
  assert.match(await send('.ark war accept', C), /قبلو/);
  assert.match(await send('.ark war join', B), /دخل مع/);
  assert.match(await send('.ark war join', D), /دخل مع/);
  assert.match(await send('.ark war join', E), /ما عيطو/);
  assert.match(await send('.ark war help'), /المساعدة/);
  assert.match(await send('.ark war join', E), /دخل مع/);
  assert.match(await send('.ark tribe leave', B), /حرب/);
  await send('.ark war start');
  assert.match(await send('.ark war start', C), /بدات المعركة/);
  const war = (await world()).war;
  const waiting = war.order.find(jid => jid !== war.order[war.turn]);
  assert.match(await send('.ark war attack 1', waiting), /ماشي دورك/);
  const stored = { ...(await world()).tribes['1'].storage };
  await fight();
  const w = await world();
  assert.equal(w.war, null);
  assert.equal(w.tribes['1'].wins + w.tribes['2'].wins, 1);
  assert.equal(w.tribes['1'].losses + w.tribes['2'].losses, 1);
  assert.ok(Object.keys(stored).length);
  assert.match(await send('.ark war declare الذئاب'), /تسناو|حماية/);
  assert.match(await send('.ark ranking'), /الصقور|الذئاب/);
});

test('turn timers run out, and a war survives a restart', async () => {
  const w = await world();
  w.pairs = {};
  for (const t of Object.values(w.tribes)) t.shieldUntil = 0;
  await send('.ark war declare الذئاب 10');
  await send('.ark war accept', C);
  await send('.ark war start');
  await send('.ark war start', C);
  await reloadArk();
  const again = await world();
  assert.equal(again.war.state, 'fight');
  await resumeArk(sock);
  stopTimers();
  const out = [];
  let now = Date.now();
  for (let i = 0; again.war && i < 10; i++) tickWar(again, now += TURN_MS + 1, out);
  assert.equal(again.war, null);
  assert.match(out.map(m => m.text).join('\n'), /فات دورو[\s\S]*غاب على دورين[\s\S]*سالات الحرب/);
});

test('a weekly tournament with byes crowns one champion, once', async () => {
  const w = await world();
  w.pairs = {};
  for (const [leader, name] of [[A, 'الصقور'], [C, 'الذئاب'], [E, 'الأسود']]) assert.match(await send('.ark tournament register', leader), /تسجلات/, name);
  assert.match(await send('.ark tournament start'), /لمشرف/);
  assert.match(await send('.ark tournament start', ADMIN), /انطلقت/);
  assert.match(await send('.ark war declare الأسود'), /كاينة حرب/);
  for (let match = 0; match < 2; match++) {
    const war = (await world()).war;
    const leaders = [war.a, war.b].map(s => w.tribes[s.tribe].leader);
    for (const jid of leaders) await send('.ark war join', jid);
    for (const jid of leaders) await send('.ark war start', jid);
    await fight();
  }
  const done = await world();
  assert.equal(done.tournament.state, 'done');
  assert.equal(done.champions.length, 1);
  assert.match(await send('.ark tournament start', ADMIN), /بدات ولا سالات/);
});

test('admin powers, and everything is on disk', async () => {
  assert.match(await send('.ark admin off', B), /لمشرفي/);
  assert.match(await send('.ark admin off', ADMIN), /توقفات/);
  assert.match(await send('.ark explore 1'), /موقفة/);
  await send('.ark admin on', ADMIN);
  assert.match(await send('.ark admin give @1 wood 100', ADMIN, A), /لمالك البوت/);
  assert.match(await send('.ark admin give @1 wood 100', '212600574886@s.whatsapp.net', A), /خدا 100/);
  const name = (await player(A)).name;
  await reloadArk();
  assert.equal((await player(A)).name, name);
  assert.equal((await player(A)).dinos[0].name, 'رعد');
  assert.ok(Object.keys(JSON.parse(await readFile(ARK_FILE, 'utf8')).worlds[GROUP].tribes).length >= 3);
});
