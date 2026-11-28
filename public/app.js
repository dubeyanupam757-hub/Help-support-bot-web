const tg = window.Telegram && Telegram.WebApp;
if (tg) { tg.ready(); tg.expand(); }
const BOT = new URLSearchParams(location.search).get('bot') || '';
const POWERED = '<div class="powered">❤️‍🩹 Powered By Bots By Adarshh</div>';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { me: null, tab: 'home', open: null, openName: '', threads: [], msgs: [], users: [] };

async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { 'content-type': 'application/json', 'x-bot': BOT, 'x-init-data': tg ? tg.initData : '' }
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong');
  return j;
}

function bubbles(list, mineOwner) {
  return list.map(m => `<div class="b ${(!!m.from_owner) === mineOwner ? 'me' : 'th'}">${esc(m.text)}</div>`).join('')
    || '<div class="note">No messages yet. Send your first message.</div>';
}
function setNav(items) {
  $('nav').innerHTML = items.map(i => `<button class="${S.tab === i[0] ? 'on' : ''}" data-t="${i[0]}"><i>${i[2]}</i>${esc(i[1])}</button>`).join('');
  [...$('nav').children].forEach(b => b.onclick = async () => { S.tab = b.dataset.t; S.open = null; await load(); render(); });
}
function statsHtml() {
  const e = Object.entries(S.me.stats || {});
  return e.length ? '<div class="grid">' + e.map(([k, v]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('') + '</div>'
    : '<div class="note">Statistics will appear here soon.</div>';
}
function chatBox(title, sub, placeholder, onSend, mineOwner, back) {
  const m = $('main');
  m.style.cssText = 'display:block;height:100%';
  m.innerHTML = `<div class="chat">${back ? '<button class="back" id="bk">‹ Back</button>' : ''}<h1>${esc(title)}</h1><p class="sub">${esc(sub)}</p>
    <div class="msgs" id="ms">${bubbles(S.msgs, mineOwner)}</div>
    <div class="bar"><input id="in" placeholder="${placeholder}" maxlength="2000"><button id="sd">Send</button></div></div>`;
  const ms = $('ms'); ms.scrollTop = ms.scrollHeight;
  if (back) $('bk').onclick = async () => { S.open = null; await load(); render(); };
  const send = async () => { const v = $('in').value.trim(); if (!v) return; $('in').value = ''; try { await onSend(v); await load(); render(); } catch (e) { alert(e.message); } };
  $('sd').onclick = send; $('in').onkeydown = e => { if (e.key === 'Enter') send(); };
}

async function load() {
  if (!S.me) return;
  if (S.me.role === 'user') {
    if (S.tab === 'support') S.msgs = (await api('/messages')).messages;
  } else {
    if (S.tab === 'msgs' && !S.open) S.threads = (await api('/threads')).threads;
    if (S.tab === 'msgs' && S.open) { const r = await api('/threads/' + S.open); S.msgs = r.messages; S.openName = r.user.name; }
    if (S.tab === 'admin') S.users = (await api('/users')).users;
    if (S.tab === 'home') S.threads = (await api('/threads')).threads;
  }
}

function render() {
  const m = $('main'); m.style.cssText = '';
  if (S.me.role === 'user') {
    setNav([['home', 'Home', '⌂'], ['support', '🆘 Help / support', '✉']]);
    if (S.tab === 'home') {
      m.innerHTML = `<div class="home"><h1>Bot Statistics</h1><p class="sub">Live numbers from this bot</p>${statsHtml()}` +
        (S.me.channel ? `<a class="btn" target="_blank" rel="noopener" href="${esc(S.me.channel)}">Join our channel</a>` : '') + POWERED + '</div>';
      return;
    }
    if (S.me.banned) { m.innerHTML = '<h1>🆘 Help / support</h1><div class="note">You have been blocked from support.</div>'; return; }
    chatBox('🆘 Help / support', 'Write your message. The bot owner will reply here.', 'Type a message…', t => api('/messages', 'POST', { text: t }), false, false);
    return;
  }
  const waiting = S.threads.filter(t => t.unread).length;
  setNav([['home', 'Home', '⌂'], ['msgs', 'Messages' + (waiting ? ` (${waiting})` : ''), '✉'], ['admin', 'Admin', '⚙']]);
  if (S.tab === 'home') {
    m.innerHTML = `<div class="home"><h1>Owner Home</h1><p class="sub">Overview of your bot</p>${statsHtml()}<div class="note">${waiting} user(s) waiting for a reply</div>${POWERED}</div>`;
  } else if (S.tab === 'msgs' && !S.open) {
    const rows = S.threads.map(t => `<div class="row" data-u="${esc(t.user_id)}"><div class="av">${esc((t.name || '?')[0])}</div>
      <div class="t"><b>${esc(t.name)}${t.banned ? ' <span class="tag">Banned</span>' : ''}</b><span>${t.last_from_owner ? 'You: ' : ''}${esc(t.last || '')}</span></div>${t.unread ? '<div class="dot"></div>' : ''}</div>`).join('');
    m.innerHTML = `<h1>Messages</h1><p class="sub">Everyone who messages your bot appears here with their name.</p>${rows || '<div class="note">No messages received yet.</div>'}`;
    [...m.querySelectorAll('.row')].forEach(r => r.onclick = async () => { S.open = r.dataset.u; await load(); render(); });
  } else if (S.tab === 'msgs') {
    chatBox(S.openName, 'User ID: ' + S.open, 'Write a reply…', t => api(`/threads/${S.open}/reply`, 'POST', { text: t }), true, true);
  } else {
    m.innerHTML = '<h1>Admin</h1><p class="sub">Ban or unban users of your bot.</p>' + (S.users.map(u =>
      `<div class="row"><div class="av">${esc((u.name || '?')[0])}</div><div class="t"><b>${esc(u.name)}</b><span>${u.banned ? 'Banned' : 'Active'}</span></div>
       <button class="btn sm ${u.banned ? 'ok' : 'bad'}" data-b="${esc(u.user_id)}" data-v="${u.banned ? 0 : 1}">${u.banned ? 'Unban' : 'Ban'}</button></div>`).join('') || '<div class="note">No users yet.</div>') +
      `<label for="ch">Channel link (shown on the user’s Home button)</label><input class="field" id="ch" value="${esc(S.me.channel || '')}"><button class="btn" id="sv">Save link</button>`;
    [...m.querySelectorAll('[data-b]')].forEach(b => b.onclick = async () => { await api(`/users/${b.dataset.b}/ban`, 'POST', { banned: b.dataset.v === '1' }); await load(); render(); });
    $('sv').onclick = async () => {
      try { await api('/settings', 'POST', { channel: $('ch').value }); S.me.channel = $('ch').value.trim(); $('sv').textContent = 'Saved ✓'; }
      catch (e) { $('sv').textContent = e.message; }
    };
  }
}

// Live refresh: update chat bubbles in place, refresh lists only when no input is being typed.
setInterval(async () => {
  if (!S.me || document.hidden) return;
  try {
    const typing = $('in') && $('in').value;
    await load();
    if ($('ms')) { const ms = $('ms'); const atEnd = ms.scrollTop + ms.clientHeight >= ms.scrollHeight - 40; ms.innerHTML = bubbles(S.msgs, S.me.role === 'owner'); if (atEnd) ms.scrollTop = ms.scrollHeight; }
    else if (!typing && !document.activeElement.matches('input')) render();
  } catch (e) {}
}, 8000);

(async () => {
  try { S.me = await api('/me'); await load(); render(); }
  catch (e) { $('main').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
})();
