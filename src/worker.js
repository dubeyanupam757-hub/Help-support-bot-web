// Multi-bot support backend for Cloudflare Workers + D1.
const enc = new TextEncoder();
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', typeof key === 'string' ? enc.encode(key) : key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}
const tg = (token, method, body) => fetch(`https://api.telegram.org/bot${token}/${method}`,
  { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
const openBtn = (origin, bot) => ({ inline_keyboard: [[{ text: '🆘 Open Help / support', web_app: { url: `${origin}/?bot=${bot.id}` } }]] });

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), p = url.pathname;
    try {
      if (p.startsWith('/admin/')) return await admin(req, env, url);
      if (p.startsWith('/api/')) return await api(req, env, ctx, url);
    } catch (e) { return J({ error: 'Server error' }, 500); }
    return env.ASSETS.fetch(req);
  }
};

async function admin(req, env, url) {
  if (!env.ADMIN_KEY || req.headers.get('x-admin-key') !== env.ADMIN_KEY) return J({ error: 'Wrong admin key' }, 401);
  const b = await req.json().catch(() => ({}));
  if (url.pathname === '/admin/bots') {
    if (!b.token || !b.owner_id) return J({ error: 'Token and owner ID are required' }, 400);
    const id = String(b.token).split(':')[0];
    await env.DB.prepare(`INSERT INTO bots(id,token,owner_id,channel) VALUES(?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET token=excluded.token, owner_id=excluded.owner_id, channel=CASE WHEN excluded.channel<>'' THEN excluded.channel ELSE bots.channel END`)
      .bind(id, b.token, String(b.owner_id), b.channel || '').run();
    const link = `${url.origin}/?bot=${id}`;
    return J({ bot_id: id, webapp_url: link, keyboard_button: { text: '🆘 Help / support', web_app: { url: link } } });
  }
  if (url.pathname === '/admin/stats') {
    if (!b.bot_id || typeof b.stats !== 'object') return J({ error: 'bot_id and stats required' }, 400);
    await env.DB.prepare('UPDATE bots SET stats=? WHERE id=?').bind(JSON.stringify(b.stats), String(b.bot_id)).run();
    return J({ ok: true });
  }
  return J({ error: 'Not found' }, 404);
}

async function auth(req, env) {
  const bot = await env.DB.prepare('SELECT * FROM bots WHERE id=?').bind(req.headers.get('x-bot') || '').first();
  if (!bot) return { err: J({ error: 'This bot is not registered for support.' }, 404) };
  const p = new URLSearchParams(req.headers.get('x-init-data') || '');
  const hash = p.get('hash'); p.delete('hash');
  const str = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const calc = hex(await hmac(await hmac('WebAppData', bot.token), str));
  if (!hash || hash !== calc || Date.now() / 1000 - Number(p.get('auth_date')) > 86400)
    return { err: J({ error: 'Please open this from the bot in Telegram.' }, 401) };
  const u = JSON.parse(p.get('user') || '{}');
  const uid = String(u.id);
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || 'User';
  const row = await env.DB.prepare('SELECT name,banned FROM users WHERE bot_id=? AND user_id=?').bind(bot.id, uid).first();
  if (!row) await env.DB.prepare('INSERT INTO users(bot_id,user_id,name) VALUES(?,?,?)').bind(bot.id, uid, name).run();
  else if (row.name !== name) await env.DB.prepare('UPDATE users SET name=? WHERE bot_id=? AND user_id=?').bind(name, bot.id, uid).run();
  return { bot, uid, name, banned: row ? !!row.banned : false, owner: uid === bot.owner_id };
}

async function api(req, env, ctx, url) {
  const a = await auth(req, env);
  if (a.err) return a.err;
  const { bot, uid } = a, DB = env.DB, m = req.method;
  const seg = url.pathname.split('/').slice(2);           // after /api
  const body = m === 'POST' ? await req.json().catch(() => ({})) : {};
  const text = String(body.text || '').trim().slice(0, 2000);
  const msgsOf = async (u) => (await DB.prepare('SELECT id,from_owner,text,ts FROM messages WHERE bot_id=? AND user_id=? ORDER BY id').bind(bot.id, u).all()).results;

  if (seg[0] === 'me') return J({ role: a.owner ? 'owner' : 'user', name: a.name, banned: a.banned, channel: bot.channel, stats: JSON.parse(bot.stats || '{}') });

  if (seg[0] === 'messages') {
    if (m === 'GET') return J({ messages: await msgsOf(uid) });
    if (a.banned) return J({ error: 'You have been blocked from support.' }, 403);
    if (!text || a.owner) return J({ error: 'Empty message' }, 400);
    await DB.prepare('INSERT INTO messages(bot_id,user_id,from_owner,text,ts) VALUES(?,?,0,?,?)').bind(bot.id, uid, text, Date.now()).run();
    ctx.waitUntil(tg(bot.token, 'sendMessage', { chat_id: bot.owner_id, text: `🆘 New support message\nFrom: ${a.name}\n\n${text}`, reply_markup: openBtn(url.origin, bot) }));
    return J({ ok: true });
  }

  if (!a.owner) return J({ error: 'Owner only' }, 403);

  if (seg[0] === 'threads' && !seg[1]) {
    const r = await DB.prepare(`SELECT u.user_id, u.name, u.banned,
      (SELECT text FROM messages x WHERE x.bot_id=u.bot_id AND x.user_id=u.user_id ORDER BY id DESC LIMIT 1) AS last,
      (SELECT from_owner FROM messages x WHERE x.bot_id=u.bot_id AND x.user_id=u.user_id ORDER BY id DESC LIMIT 1) AS last_from_owner,
      (SELECT COUNT(*) FROM messages x WHERE x.bot_id=u.bot_id AND x.user_id=u.user_id AND x.from_owner=0 AND x.read_owner=0) AS unread,
      (SELECT MAX(id) FROM messages x WHERE x.bot_id=u.bot_id AND x.user_id=u.user_id) AS lastid
      FROM users u WHERE u.bot_id=? AND lastid IS NOT NULL ORDER BY lastid DESC`).bind(bot.id).all();
    return J({ threads: r.results });
  }
  if (seg[0] === 'threads' && seg[1] && !seg[2]) {
    await DB.prepare('UPDATE messages SET read_owner=1 WHERE bot_id=? AND user_id=? AND from_owner=0 AND read_owner=0').bind(bot.id, seg[1]).run();
    const u = await DB.prepare('SELECT name,banned FROM users WHERE bot_id=? AND user_id=?').bind(bot.id, seg[1]).first();
    return J({ user: u || { name: 'User', banned: 0 }, messages: await msgsOf(seg[1]) });
  }
  if (seg[0] === 'threads' && seg[2] === 'reply') {
    if (!text) return J({ error: 'Empty reply' }, 400);
    await DB.prepare('INSERT INTO messages(bot_id,user_id,from_owner,text,ts,read_owner) VALUES(?,?,1,?,?,1)').bind(bot.id, seg[1], text, Date.now()).run();
    ctx.waitUntil(tg(bot.token, 'sendMessage', { chat_id: seg[1], text: `💬 Support reply:\n\n${text}`, reply_markup: openBtn(url.origin, bot) }));
    return J({ ok: true });
  }
  if (seg[0] === 'users' && !seg[1]) {
    const r = await DB.prepare('SELECT user_id,name,banned FROM users WHERE bot_id=? AND user_id<>? ORDER BY name').bind(bot.id, bot.owner_id).all();
    return J({ users: r.results });
  }
  if (seg[0] === 'users' && seg[2] === 'ban') {
    await DB.prepare('UPDATE users SET banned=? WHERE bot_id=? AND user_id=?').bind(body.banned ? 1 : 0, bot.id, seg[1]).run();
    return J({ ok: true });
  }
  if (seg[0] === 'settings') {
    const ch = String(body.channel || '').trim();
    if (ch && !/^https:\/\//.test(ch)) return J({ error: 'Link must start with https://' }, 400);
    await DB.prepare('UPDATE bots SET channel=? WHERE id=?').bind(ch, bot.id).run();
    return J({ ok: true });
  }
  return J({ error: 'Not found' }, 404);
                            }
  
