'use strict';
/* Ngân Sách – thu chi gia đình theo tháng, 1 người ghi cho 2 người (2 nguồn lương, 2 nguồn chi).
 * Đồng bộ với Google Sheet "Chi tiêu". Số liệu tính trên máy giống tab Tổng hợp:
 *   thực tế = cộng tab Giao dịch theo tháng; dự toán = cột D tab Danh mục; cột Người = tiền của ai. */

const VERSION = '1.7.2';
const LS = { cfg: 'ns.cfg', data: 'ns.data', queue: 'ns.queue', lastMethod: 'ns.lastMethod', lastPerson: 'ns.lastPerson', trial: 'ns.trial', trialDB: 'ns.trialDB', avatars: 'ns.avatars' };
const store = {
  get(k, def) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* bỏ qua */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* bỏ qua */ } },
};

const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');            // dữ liệu mẫu có sẵn (chỉ khi chạy trên máy tính)
const TRIAL = !DEMO && !!store.get(LS.trial, false); // dùng thử: sổ trống, tự nhập, lưu trên máy này
const LOCAL = DEMO || TRIAL;
const TODAY_OVERRIDE = params.get('today');

/** Sổ trống cho chế độ dùng thử: danh mục giống tab Danh mục trong sheet, dự toán lấy theo file Excel mẫu. */
const TRIAL_START = {
  spreadsheetUrl: '',
  transactions: [],
  categories: [
    ['Lương', 'Thu nhập', 'Thu', 33000000], ['Thu nhập làm thêm', 'Thu nhập', 'Thu', 3000000], ['Thu khác', 'Thu nhập', 'Thu', 0],
    ['Tiền nhà', 'Thiết yếu', 'Chi', 0], ['Tiền điện', 'Thiết yếu', 'Chi', 0], ['Tiền nước', 'Thiết yếu', 'Chi', 200000],
    ['Internet & điện thoại', 'Thiết yếu', 'Chi', 0], ['Ăn uống', 'Sinh hoạt', 'Chi', 4000000], ['Xăng xe & đi lại', 'Sinh hoạt', 'Chi', 600000],
    ['Mua sắm', 'Sinh hoạt', 'Chi', 1500000], ['Học phí', 'Giáo dục', 'Chi', 3500000], ['Y tế', 'Sức khỏe', 'Chi', 500000],
    ['Giải trí', 'Khác', 'Chi', 700000], ['Hiếu hỉ & quà tặng', 'Khác', 'Chi', 0], ['Chi khác', 'Khác', 'Chi', 0],
  ].map(([name, group, type, budget]) => ({ name, group, type, budget })),
  methods: ['Tiền mặt', 'Chuyển khoản', 'Thẻ', 'Ví điện tử'],
  members: ['Tú', 'Hằng'],
  groups: ['Thiết yếu', 'Sinh hoạt', 'Giáo dục', 'Sức khỏe', 'Khác'],
  goals: [],
  openingSavings: 0,
};

let cfg = LOCAL ? { url: 'demo', token: 'demo' } : store.get(LS.cfg, { url: '', token: '' });
let data = LOCAL ? null : store.get(LS.data, null);
let queue = LOCAL ? [] : store.get(LS.queue, []);
const ui = { tab: 'home', month: null, type: 'all', person: 'all', query: '' };
const sync = { state: 'idle', error: '', lastFetch: 0 };
const GROUP_COLORS = ['#1e293b', '#c8102e', '#d97706', '#16a34a', '#2563eb', '#7c3aed', '#0891b2', '#db2777'];
const SHARED = 'Chung';

/* ================================================================ TIỆN ÍCH */

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const money = (n) => (n < 0 ? '−' : '') + nf.format(Math.round(Math.abs(n))) + ' ₫';
const plain = (n) => nf.format(Math.round(n));
function short(n) {
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  if (a >= 1e6) return s + (a / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + 'tr';
  if (a >= 1e3) return s + (a / 1e3).toLocaleString('vi-VN', { maximumFractionDigits: 0 }) + 'k';
  return s + nf.format(a);
}
const pct = (x) => Math.round(x * 100) + '%';
function isoLocal(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
const today = () => TODAY_OVERRIDE || isoLocal(new Date());
const toDate = (iso) => { const p = iso.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2] || 1); };
const diffDays = (a, b) => Math.round((toDate(a) - toDate(b)) / 86400000);
const dmy = (iso) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
const monthOf = (iso) => iso.slice(0, 7);
const monthLabel = (m) => 'Tháng ' + Number(m.slice(5, 7)) + '/' + m.slice(0, 4);
const shiftMonth = (m, n) => { const d = toDate(m + '-01'); d.setMonth(d.getMonth() + n); return isoLocal(d).slice(0, 7); };
const daysInMonth = (m) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
function dayLabel(iso) {
  const t = today();
  if (iso === t) return 'Hôm nay';
  if (diffDays(t, iso) === 1) return 'Hôm qua';
  const wd = toDate(iso).getDay();
  return (wd === 0 ? 'Chủ nhật' : 'Thứ ' + (wd + 1)) + ', ' + iso.slice(8, 10) + '/' + iso.slice(5, 7);
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const sumBy = (list, pred, val = (t) => t.amount) => list.reduce((s, t) => (pred(t) ? s + val(t) : s), 0);

function catIcon(name) {
  const n = String(name).toLowerCase();
  const map = [['lương', '💼'], ['làm thêm', '💻'], ['thu khác', '💰'], ['nhà', '🏠'], ['điện thoại', '📱'], ['internet', '📶'], ['điện', '💡'],
    ['nước', '🚰'], ['ăn', '🍜'], ['chợ', '🛒'], ['xăng', '⛽'], ['đi lại', '🛵'], ['mua sắm', '🛍️'], ['học', '🎓'], ['y tế', '💊'],
    ['sức khỏe', '💊'], ['giải trí', '🎬'], ['hiếu', '🎁'], ['quà', '🎁'], ['con', '🧸'], ['chi khác', '📦']];
  for (const [k, e] of map) if (n.includes(k)) return e;
  return '•';
}
function catOf(name) { return data.categories.find((c) => c.name === name) || null; }
function toast(msg, ms = 2200) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), ms);
}

/* ---------- Hai người ---------- */
function people() {
  const list = data.members.slice();
  allTx().forEach((t) => { if (t.member && !list.includes(t.member)) list.push(t.member); });
  return list;
}
function personStyle(name) {
  const i = data.members.indexOf(name);
  return i === 0 ? ['var(--p1)', 'var(--p1-soft)'] : i === 1 ? ['var(--p2)', 'var(--p2-soft)'] : ['var(--p0)', 'var(--p0-soft)'];
}
const initial = (name) => (name || '?').trim().split(/\s+/).pop().charAt(0).toUpperCase();
/* Ảnh đại diện: chỉ lưu trên máy này (localStorage), không gửi lên Google Sheet hay GitHub. */
let avatarCache = store.get(LS.avatars, {});
const photoOf = (name) => (name && avatarCache[name]) || '';
function avatar(name, size) {
  const [c] = personStyle(name);
  const img = photoOf(name);
  const dim = size ? ';width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * 0.42) + 'px' : '';
  if (img) return '<span class="avatar photo" style="background:' + c + ' url(' + img + ') center/cover no-repeat' + dim + '"></span>';
  return '<span class="avatar" style="background:' + c + dim + '">' + esc(name === SHARED ? '∗' : initial(name)) + '</span>';
}
function setPhoto(name, dataUrl) {
  if (dataUrl) avatarCache[name] = dataUrl; else delete avatarCache[name];
  store.set(LS.avatars, avatarCache);
}

/* ================================================================ TÍNH TOÁN */

function allTx() {
  const pend = queue.filter((q) => q.action === 'add' && !q.error).map((q) => Object.assign({}, q.tx, { pending: true, qid: q.id }));
  return (data ? data.transactions : []).concat(pend);
}

function monthSummary(m) {
  const T = allTx().filter((t) => monthOf(t.date) === m);
  const thu = sumBy(T, (t) => t.type === 'Thu'), chi = sumBy(T, (t) => t.type === 'Chi');
  const cats = data.categories.map((c) => Object.assign({}, c, { actual: sumBy(T, (t) => t.type === c.type && t.category === c.name) }));
  const known = new Set(data.categories.map((c) => c.name));
  const unknownChi = sumBy(T, (t) => t.type === 'Chi' && !known.has(t.category));
  const chiCats = cats.filter((c) => c.type === 'Chi');
  const names = data.groups.slice();
  chiCats.forEach((c) => { if (!names.includes(c.group)) names.push(c.group); });
  const groups = names.map((g) => {
    const items = chiCats.filter((c) => c.group === g);
    return { name: g, items, budget: items.reduce((s, c) => s + c.budget, 0), actual: items.reduce((s, c) => s + c.actual, 0) + (g === 'Khác' ? unknownChi : 0) };
  }).filter((g) => g.items.length || g.actual);
  const budgetChi = chiCats.reduce((s, c) => s + c.budget, 0);
  const budgetThu = cats.filter((c) => c.type === 'Thu').reduce((s, c) => s + c.budget, 0);
  const ps = people();
  const shared = T.some((t) => !t.member);
  const byPerson = ps.concat(shared ? [SHARED] : []).map((p) => {
    const mine = (t) => (p === SHARED ? !t.member : t.member === p);
    return { name: p, thu: sumBy(T, (t) => t.type === 'Thu' && mine(t)), chi: sumBy(T, (t) => t.type === 'Chi' && mine(t)), today: sumBy(T, (t) => t.type === 'Chi' && t.date === today() && mine(t)) };
  });
  return { m, T, thu, chi, balance: thu - chi, rate: thu ? (thu - chi) / thu : 0, cats, chiCats, incomeCats: cats.filter((c) => c.type === 'Thu'), groups, unknownChi, budgetChi, budgetThu, byPerson };
}

/** Tháng hiện tại: dự toán còn lại chia cho số ngày còn lại (tính cả hôm nay). */
function daily(s) {
  const t = today();
  const daysLeft = daysInMonth(s.m) - Number(t.slice(8, 10)) + 1;
  const before = sumBy(s.T, (x) => x.type === 'Chi' && x.date < t);
  const todaySpent = sumBy(s.T, (x) => x.type === 'Chi' && x.date === t);
  const perDay = s.budgetChi ? Math.max(0, (s.budgetChi - before) / daysLeft) : 0;
  return { daysLeft, todaySpent, perDay };
}
/* ---------- Mục tiêu tiết kiệm ---------- */
/** Mục tiêu của tháng m; tháng chưa đặt thì dùng mục tiêu của tháng gần nhất trước đó. */
function goalFor(m) {
  const g = (data.goals || []).filter((x) => x.month <= m).sort((a, b) => (a.month < b.month ? 1 : -1))[0];
  return g && g.amount > 0 ? { amount: g.amount, from: g.month, inherited: g.month !== m } : null;
}
/**
 * Được chi cả tháng = thu nhập tháng − mục tiêu tiết kiệm.
 * Thu nhập lấy số lớn hơn giữa thực tế và dự kiến của từng khoản thu (lương có thể chưa về).
 * Mỗi ngày nên chi = (được chi − đã chi trước hôm nay) ÷ số ngày còn lại, tính cả hôm nay.
 */
function savingPlan(s, goalOverride) {
  const g = goalOverride != null ? (goalOverride > 0 ? { amount: goalOverride, inherited: false } : null) : goalFor(s.m);
  if (!g) return null;
  const listedActual = s.incomeCats.reduce((a, c) => a + c.actual, 0);
  const income = s.incomeCats.reduce((a, c) => a + Math.max(c.actual, c.budget), 0) + (s.thu - listedActual);
  const allow = income - g.amount;
  const t = today(), isCur = s.m === monthOf(t);
  const daysLeft = isCur ? daysInMonth(s.m) - Number(t.slice(8, 10)) + 1 : 0;
  const before = isCur ? sumBy(s.T, (x) => x.type === 'Chi' && x.date < t) : s.chi;
  const todaySpent = isCur ? sumBy(s.T, (x) => x.type === 'Chi' && x.date === t) : 0;
  return {
    goal: g.amount, inherited: g.inherited, from: g.from, income, pendingIncome: income - s.thu, allow,
    left: allow - s.chi, perDay: isCur ? Math.max(0, (allow - before) / daysLeft) : 0, before, todaySpent, daysLeft, isCur,
    saved: s.thu - s.chi,
  };
}
/* ---------- Tổng tiết kiệm (cộng dồn thu − chi qua các tháng) ---------- */
function savingsHistory() {
  const T = allTx();
  const cur = monthOf(today());
  const opening = data.openingSavings || 0; // tiết kiệm có sẵn trước khi ghi sổ
  if (!T.length) return { months: [], opening, earned: 0, total: opening, first: cur, goalMonths: 0, goalSum: 0, savedInGoalMonths: 0, hit: 0, byPerson: [] };
  let first = cur, last = cur;
  T.forEach((t) => { const m = monthOf(t.date); if (m < first) first = m; if (m > last) last = m; });
  const months = [];
  let cum = opening, goalMonths = 0, goalSum = 0, savedInGoalMonths = 0, hit = 0;
  for (let m = first; m <= last; m = shiftMonth(m, 1)) {
    const thu = sumBy(T, (t) => t.type === 'Thu' && monthOf(t.date) === m);
    const chi = sumBy(T, (t) => t.type === 'Chi' && monthOf(t.date) === m);
    const saved = thu - chi;
    cum += saved;
    const g = goalFor(m);
    const done = m < cur; // tháng đã kết thúc mới chấm đạt / chưa đạt
    if (g && done) { goalMonths++; goalSum += g.amount; savedInGoalMonths += saved; if (saved >= g.amount) hit++; }
    months.push({ m, thu, chi, saved, cum, goal: g ? g.amount : 0, done });
  }
  const byPerson = people().concat(T.some((t) => !t.member) ? [SHARED] : []).map((p) => {
    const mine = (t) => (p === SHARED ? !t.member : t.member === p);
    return { name: p, saved: sumBy(T, (t) => t.type === 'Thu' && mine(t)) - sumBy(T, (t) => t.type === 'Chi' && mine(t)) };
  });
  return { months, opening, earned: cum - opening, total: cum, first, goalMonths, goalSum, savedInGoalMonths, hit, byPerson };
}

function savingsBlock() {
  const h = savingsHistory();
  if (!h.months.length && !h.opening) {
    return '<div class="block"><div class="block-h"><h2>Tổng tiết kiệm</h2></div><p class="note" style="margin:0">Đã có sẵn tiền tiết kiệm từ trước? Nhập vào để app cộng dồn với số để dành mỗi tháng.</p>' +
      '<button class="btn light" data-opening>＋ Nhập tiền tiết kiệm có sẵn</button></div>';
  }
  const cur = monthOf(today()), year = cur.slice(0, 4);
  const yearSaved = h.months.filter((x) => x.m.slice(0, 4) === year).reduce((a, x) => a + x.saved, 0);
  const thisMonth = (h.months.find((x) => x.m === cur) || { saved: 0 }).saved;
  const spark = h.months.slice(-12);
  const max = Math.max(1, ...spark.map((x) => Math.abs(x.saved)));
  return '<div class="block savings"><div class="block-h"><h2>Tổng tiết kiệm</h2><button class="aside link-btn" id="toYear">Từng tháng ›</button></div>' +
    '<div class="goal-hero"><span>Tổng tiền tiết kiệm hiện có</span><b class="num" style="color:' + (h.total < 0 ? 'var(--red)' : 'var(--green)') + '">' + money(h.total) + '</b>' +
    '<small>' + (h.opening ? short(h.opening) + ' có sẵn + ' : '') + short(h.earned) + ' để dành từ ' + monthLabel(h.first).toLowerCase() + ' (tháng này tạm tính)</small></div>' +
    '<div class="spark">' + spark.map((x) => '<i title="' + monthLabel(x.m) + '" style="height:' + Math.max(4, Math.abs(x.saved) / max * 100).toFixed(0) + '%;background:' + (x.saved < 0 ? 'var(--red)' : x.m === cur ? 'var(--amber)' : 'var(--green)') + '"></i>').join('') + '</div>' +
    '<div class="kv"><span>Có sẵn trước khi ghi sổ <button class="link-btn" data-opening style="font-size:13px;margin-left:4px">' + (h.opening ? 'Sửa' : 'Nhập') + '</button></span><b class="num">' + money(h.opening) + '</b></div>' +
    '<div class="kv"><span>Năm ' + year + '</span><b class="num">' + money(yearSaved) + '</b></div>' +
    '<div class="kv"><span>Tháng này (tạm tính)</span><b class="num">' + money(thisMonth) + '</b></div>' +
    (h.goalMonths ? '<div class="kv"><span>So với mục tiêu (' + h.goalMonths + ' tháng đã qua)</span><b class="num">' + short(h.savedInGoalMonths) + ' / ' + short(h.goalSum) +
      '<div class="sub-num">đạt ' + h.hit + '/' + h.goalMonths + ' tháng</div></b></div>' : '') +
    h.byPerson.filter((p) => p.saved).map((p) => '<div class="kv"><span class="who-row">' + avatar(p.name, 22) + esc(p.name) + '</span><b class="num">' + money(p.saved) + '</b></div>').join('') +
    '</div>';
}

function status(budget, actual) {
  if (!budget) return actual > 0 ? '<span class="status warn">Chưa có dự toán</span>' : '<span class="status none">—</span>';
  return actual <= budget ? '<span class="status ok">Tốt</span>' : '<span class="status bad">Cần kiểm soát</span>';
}

/* ================================================================ ĐỒNG BỘ */

async function api(action, payload) {
  if (LOCAL) return demoApi(action, payload || {});
  const body = JSON.stringify(Object.assign({ token: cfg.token, action }, payload || {}));
  let res;
  try { res = await fetch(cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, redirect: 'follow' }); }
  catch (e) { const err = new Error('Không có mạng hoặc không kết nối được Google.'); err.network = true; throw err; }
  let j;
  try { j = await res.json(); } catch (e) { throw new Error('Google trả về dữ liệu lạ. Kiểm tra lại link Apps Script (phải là link /exec).'); }
  if (!j.ok) throw new Error(j.error || 'Có lỗi xảy ra.');
  return j;
}
function setData(d) { data = d; sync.lastFetch = Date.now(); if (!LOCAL) store.set(LS.data, d); }
function saveQueue() { if (!LOCAL) store.set(LS.queue, queue); }
function setSync(state, error) { sync.state = state; sync.error = error || ''; const el = $('#syncBtn'); if (el) el.outerHTML = syncBtn(); bindSync(); }

let flushing = null;
async function flushQueue() {
  if (flushing) return flushing;
  flushing = (async () => {
    for (const item of queue.slice()) {
      if (item.error) continue;
      setSync('busy');
      try { const j = await api('add', { id: item.id, tx: item.tx }); queue = queue.filter((q) => q.id !== item.id); saveQueue(); setData(j.data); }
      catch (e) {
        if (e.network) { setSync('offline', e.message); render(); return false; }
        item.error = e.message; saveQueue(); toast('Không lưu được 1 khoản: ' + e.message, 4000);
      }
    }
    const bad = queue.some((q) => q.error);
    setSync(bad ? 'error' : 'idle', bad ? 'Có khoản chưa lưu được' : '');
    render();
    return true;
  })();
  try { return await flushing; } finally { flushing = null; }
}
async function refresh(silent) {
  if (!cfg.url) return;
  if (queue.some((q) => !q.error)) { const ok = await flushQueue(); if (!ok) return; }
  setSync('busy');
  if (!data) render();
  try {
    const j = await api('data'); setData(j.data);
    setSync(queue.some((q) => q.error) ? 'error' : 'idle'); render();
    if (!silent) toast('Đã cập nhật từ Google Sheet');
  } catch (e) {
    setSync(e.network ? 'offline' : 'error', e.message);
    if (!silent || !data) toast(e.message, 3500);
    render();
  }
}
async function writeNow(action, payload, okMsg) {
  if (queue.some((q) => !q.error)) { const ok = await flushQueue(); if (!ok) { toast('Đang không có mạng. Thử lại khi có mạng nhé.'); return false; } }
  setSync('busy');
  try { const j = await api(action, Object.assign({ id: uid() }, payload)); setData(j.data); setSync('idle'); render(); if (okMsg) toast(okMsg); return true; }
  catch (e) { setSync(e.network ? 'offline' : 'error', e.message); toast(e.message, 4000); return false; }
}
function addTx(tx) { queue.push({ id: uid(), action: 'add', tx }); saveQueue(); render(); flushQueue(); }

let demoDB = null;
async function demoApi(action, p) {
  if (!demoDB) {
    if (TRIAL) demoDB = store.get(LS.trialDB, null) || JSON.parse(JSON.stringify(TRIAL_START));
    else { const r = await fetch('../dev/demo-data.json', { cache: 'no-store' }); demoDB = await r.json(); }
  }
  await new Promise((r) => setTimeout(r, TRIAL ? 60 : 200));
  if (TRIAL) setTimeout(() => store.set(LS.trialDB, demoDB), 0); // lưu lại sổ dùng thử sau mỗi thao tác
  demoDB.fetchedAt = new Date().toISOString();
  const T = demoDB.transactions;
  const same = (t, e) => t && e && t.date === e.date && t.type === e.type && t.category === e.category && t.amount === Number(e.amount);
  if (action === 'add') T.push(Object.assign({ row: T.reduce((m, t) => Math.max(m, t.row), 1) + 1 }, p.tx));
  else if (action === 'update') { const t = T.find((x) => x.row === p.row); if (!same(t, p.expect)) throw new Error('Dòng này đã thay đổi.'); Object.assign(t, p.tx); }
  else if (action === 'delete') { const i = T.findIndex((x) => x.row === p.row); if (i < 0 || !same(T[i], p.expect)) throw new Error('Dòng này đã thay đổi.'); T.splice(i, 1); T.forEach((x) => { if (x.row > p.row) x.row -= 1; }); }
  else if (action === 'setGoal') {
    demoDB.goals = demoDB.goals || [];
    const g = demoDB.goals.find((x) => x.month === p.month);
    if (g) g.amount = Number(p.amount); else demoDB.goals.push({ month: p.month, amount: Number(p.amount) });
  }
  else if (action === 'setOpening') demoDB.openingSavings = Number(p.amount);
  return { ok: true, data: JSON.parse(JSON.stringify(demoDB)) };
}

/* ================================================================ KHUNG CHUNG */

function syncBtn() {
  const pending = queue.filter((q) => !q.error).length, failed = queue.filter((q) => q.error).length;
  let cls = '', text = DEMO ? 'Mẫu' : TRIAL ? 'Dùng thử' : 'Đã lưu';
  if (sync.state === 'busy') { cls = 'busy'; text = 'Đang gửi'; }
  else if (failed) { cls = 'err'; text = failed + ' lỗi'; }
  else if (pending) { cls = 'warn'; text = pending + ' chờ'; }
  else if (sync.state === 'offline') { cls = 'warn'; text = 'Ngoại tuyến'; }
  else if (sync.state === 'error') { cls = 'err'; text = 'Lỗi'; }
  return '<button class="pill-btn ' + cls + '" id="syncBtn"><span class="dot"></span>' + esc(text) + '</button>';
}
function bindSync() { const b = $('#syncBtn'); if (b) b.onclick = () => refresh(); }

function masthead(inner, tall) {
  const cur = monthOf(today());
  return '<header class="masthead' + (tall ? ' tall' : '') + '"><div class="wrap">' +
    '<div class="mast-top"><div class="month-nav"><button id="prevM" aria-label="Tháng trước">‹</button><span>' + monthLabel(ui.month) + '</span>' +
    '<button id="nextM" aria-label="Tháng sau" ' + (ui.month >= cur ? 'disabled' : '') + '>›</button></div>' +
    '<div class="mast-actions">' + syncBtn() + '<button class="round-btn" id="setBtn" aria-label="Cài đặt"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Zm7.43-2.53c.04-.32.07-.64.07-.97s-.03-.66-.07-.98l2.11-1.65a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.3 7.3 0 0 0-1.69-.98l-.38-2.65A.49.49 0 0 0 14 2h-4a.49.49 0 0 0-.49.42l-.38 2.65c-.61.25-1.17.58-1.69.98l-2.49-1a.5.5 0 0 0-.61.22l-2 3.46a.49.49 0 0 0 .12.64l2.11 1.65c-.04.32-.07.65-.07.98s.03.65.07.97l-2.11 1.65a.5.5 0 0 0-.12.64l2 3.46c.12.22.39.3.61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.58 1.69-.98l2.49 1c.23.09.49 0 .61-.22l2-3.46a.5.5 0 0 0-.12-.64l-2.11-1.65Z"/></svg></button></div></div>' +
    inner + '</div></header>';
}
function bindMast() {
  $('#prevM').onclick = () => { ui.month = shiftMonth(ui.month, -1); render(); };
  $('#nextM').onclick = () => { ui.month = shiftMonth(ui.month, 1); render(); };
  $('#setBtn').onclick = openSettings;
  bindSync();
}

function entryRow(t) {
  const isIn = t.type === 'Thu';
  const meta = [];
  if (t.member) meta.push(t.member);
  if (t.method) meta.push(t.method);
  if (t.note) meta.push(t.note);
  const tags = [];
  if (t.pending) tags.push('<span class="tag pending">Chờ gửi</span>');
  if (t.error) tags.push('<span class="tag warn">Lỗi</span>');
  const c = catOf(t.category);
  if (c && c.type !== t.type) tags.push('<span class="tag warn">Kiểm tra loại</span>');
  const [pc] = personStyle(t.member);
  const key = t.qid ? 'q:' + t.qid : 'r:' + t.row;
  return '<button class="entry" data-tx="' + esc(key) + '"><span class="ic">' + catIcon(t.category) +
    (photoOf(t.member)
      ? '<span class="pd" style="background:' + pc + ' url(' + photoOf(t.member) + ') center/cover"></span></span>'
      : '<span class="pd" style="background:' + (t.member ? pc : 'var(--p0)') + '">' + esc(t.member ? initial(t.member) : '∗') + '</span></span>') +
    '<span class="mid"><span class="t1" style="display:block">' + esc(t.category) + tags.join('') + '</span>' + (meta.length ? '<span class="t2" style="display:block">' + esc(meta.join(' · ')) + '</span>' : '') + '</span>' +
    '<span class="amt num ' + (isIn ? 'in' : '') + '">' + (isIn ? '+' : '−') + plain(t.amount) + '</span></button>';
}
function sortTx(list) { return list.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.pending ? 1e9 : b.row) - (a.pending ? 1e9 : a.row))); }
function findTx(key) {
  if (key.startsWith('q:')) { const q = queue.find((x) => x.id === key.slice(2)); return q ? Object.assign({}, q.tx, { pending: !q.error, error: q.error, qid: q.id }) : null; }
  return data.transactions.find((t) => t.row === Number(key.slice(2))) || null;
}
function bindEntries(root) { root.querySelectorAll('[data-tx]').forEach((el) => el.addEventListener('click', () => { const t = findTx(el.dataset.tx); if (t) openEntry({ edit: t }); })); }
function groupByDay(list) {
  const g = [];
  list.forEach((t) => { const last = g[g.length - 1]; if (last && last.date === t.date) last.items.push(t); else g.push({ date: t.date, items: [t] }); });
  return g;
}
function ledgerHTML(list) {
  return groupByDay(list).map((g) => {
    const out = sumBy(g.items, (t) => t.type === 'Chi');
    return '<div class="ledger-day"><span>' + esc(dayLabel(g.date)) + '</span><span class="num">' + (out ? '−' + money(out) : '') + '</span></div><div class="ledger">' + g.items.map(entryRow).join('') + '</div>';
  }).join('');
}

function render() {
  const view = $('#view'), ready = !!data;
  $('#dock').hidden = !ready;
  document.querySelectorAll('#dock .nav').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
  if (!cfg.url) {
    view.innerHTML = '<div class="wrap welcome"><img src="icons/icon-192.png" alt=""><h2>Ngân Sách</h2><p>Thu chi gia đình theo tháng: lương và chi tiêu của từng người, so với dự toán.</p>' +
      '<button class="btn" id="connectBtn">Kết nối Google Sheet</button><p class="note">Cần link Apps Script (đuôi <b>/exec</b>) và mã bí mật đặt trong script.</p>' +
      '<button class="btn light" id="trialBtn">Dùng thử, tự nhập dữ liệu</button><p class="note">Không cần Google Sheet. Bắt đầu với sổ trống, dữ liệu chỉ lưu trên máy này.</p></div>';
    $('#connectBtn').onclick = openSettings;
    $('#trialBtn').onclick = () => { store.set(LS.trial, true); location.reload(); };
    return;
  }
  if (!ready) {
    view.innerHTML = '<div class="wrap welcome"><img src="icons/icon-192.png" alt=""><p style="margin-top:16px">' + (sync.state === 'busy' ? 'Đang tải dữ liệu từ Google Sheet…' : esc(sync.error || 'Chưa có dữ liệu.')) + '</p>' +
      (sync.state === 'busy' ? '' : '<button class="btn" id="retryBtn">Thử lại</button><button class="btn light" id="cfgBtn">Cài đặt kết nối</button>') + '</div>';
    const rb = $('#retryBtn'); if (rb) { rb.onclick = () => refresh(); $('#cfgBtn').onclick = openSettings; }
    return;
  }
  if (!ui.month) ui.month = monthOf(today());
  ({ home: renderHome, budget: renderBudget, ledger: renderLedger, year: renderYear })[ui.tab](view);
}

/* ================================================================ TỔNG QUAN */

function renderHome(view) {
  const s = monthSummary(ui.month), isCur = ui.month === monthOf(today()), d = daily(s), plan = savingPlan(s);
  const ratio = plan ? (plan.allow > 0 ? s.chi / plan.allow : 2) : s.budgetChi ? s.chi / s.budgetChi : 0;
  const remaining = plan ? plan.left : s.budgetChi - s.chi;
  const hasLimit = !!plan || s.budgetChi > 0;
  // Tháng hiện tại: đưa "hôm nay còn được chi" lên đầu (theo mục tiêu tiết kiệm nếu có, không thì theo dự toán)
  const day = !isCur || !hasLimit ? null
    : plan ? { perDay: plan.perDay, spent: plan.todaySpent, src: 'theo mục tiêu tiết kiệm' }
      : { perDay: d.perDay, spent: d.todaySpent, src: 'theo dự toán' };
  const mast = day
    ? (() => {
      const left = day.perDay - day.spent, r = day.perDay > 0 ? day.spent / day.perDay : (day.spent > 0 ? 2 : 0);
      return '<div class="mast-title">' + (left >= 0 ? 'Hôm nay còn được chi' : 'Hôm nay đã chi quá') + '</div>' +
        '<div class="mast-big num ' + (left < 0 ? 'neg' : '') + '">' + money(Math.abs(left)) + '</div>' +
        '<div class="mast-sub">Mức mỗi ngày ' + money(day.perDay) + ' · đã chi ' + money(day.spent) + '</div>' +
        '<div class="mast-bar ' + (r > 1 ? 'over' : r > 0.85 ? 'near' : '') + '"><i style="width:' + Math.min(100, r * 100).toFixed(1) + '%"></i></div>' +
        '<div class="mast-sub" style="font-size:12px;margin-top:6px;opacity:.75">' + day.src + ' · còn ' + d.daysLeft + ' ngày trong tháng</div>' +
        '<div class="mast-stats"><div><small>Thu nhập</small><b class="num">' + short(s.thu) + '</b></div><div><small>Đã chi tháng</small><b class="num">' + short(s.chi) + '</b></div>' +
        '<div><small>Số dư tháng</small><b class="num">' + short(s.balance) + '</b></div></div>';
    })()
    : '<div class="mast-title">Số dư tháng</div><div class="mast-big num ' + (s.balance < 0 ? 'neg' : '') + '">' + money(s.balance) + '</div>' +
    '<div class="mast-sub">' + (s.thu ? 'Để dành được ' + pct(s.rate) + ' thu nhập' : 'Chưa ghi khoản thu nào') + (isCur ? ' · còn ' + d.daysLeft + ' ngày' : '') + '</div>' +
    '<div class="mast-stats"><div><small>Thu nhập</small><b class="num">' + short(s.thu) + '</b></div><div><small>Đã chi</small><b class="num">' + short(s.chi) + '</b></div>' +
    '<div><small>' + (hasLimit ? 'Còn được chi' : 'Dự toán chi') + '</small><b class="num">' + (hasLimit ? short(remaining) : 'chưa đặt') + '</b></div></div>' +
    (hasLimit ? '<div class="mast-bar ' + (ratio > 1 ? 'over' : ratio > 0.85 ? 'near' : '') + '"><i style="width:' + Math.min(100, ratio * 100).toFixed(1) + '%"></i></div>' : '');

  const persons = s.byPerson.filter((p) => p.name !== SHARED || p.chi || p.thu);
  const cards = '<div class="people">' + persons.map((p) => {
    const [c] = personStyle(p.name);
    const left = p.thu - p.chi;
    return '<div class="person" style="--pc:' + c + '"><div class="who">' + avatar(p.name) + '<span>' + esc(p.name) + '</span></div>' +
      '<div class="line"><span>Thu</span><b class="num" style="color:var(--green)">+' + short(p.thu) + '</b></div>' +
      '<div class="line"><span>Chi</span><b class="num">−' + short(p.chi) + '</b></div>' +
      '<div class="line left"><span>Còn</span><b class="num" style="color:' + (left < 0 ? 'var(--red)' : 'inherit') + '">' + short(left) + '</b></div>' +
      (isCur ? '<div class="today">Hôm nay chi<b class="num">' + money(p.today) + '</b></div>' : '') + '</div>';
  }).join('') + '</div>';

  const alerts = s.chiCats.filter((c) => c.budget > 0 && (c.actual > c.budget || (c.actual / c.budget >= 0.85 && c.actual < c.budget))).sort((a, b) => b.actual / b.budget - a.actual / a.budget);
  const recent = sortTx(s.T).slice(0, isCur ? 8 : 6);
  view.innerHTML = masthead(mast, true) + '<div class="wrap">' + cards + goalBlock(s, plan) + (isCur ? savingsBlock() : '') +
    (!s.budgetChi && !plan ? '<div class="block"><div class="note" style="margin:0">Chưa có dự toán. Điền cột <b>Dự toán / tháng</b> ở tab Danh mục trong Google Sheet để app tính số còn được chi và cảnh báo vượt mức.</div></div>' : '') +
    (alerts.length ? '<div class="block"><div class="block-h"><h2>Cần chú ý</h2></div><table class="btable"><tbody>' + alerts.slice(0, 5).map((c) => {
      const r = c.actual / c.budget;
      return '<tr><td><span class="nm">' + catIcon(c.name) + ' ' + esc(c.name) + '</span><div class="mini ' + (r > 1 ? 'over' : 'near') + '"><i style="width:' + Math.min(100, r * 100) + '%"></i></div></td>' +
        '<td class="num" style="width:110px">' + short(c.actual) + ' / ' + short(c.budget) + '</td><td style="width:92px">' + (r > 1 ? '<span class="status bad">vượt ' + short(c.actual - c.budget) + '</span>' : '<span class="status warn">' + pct(r) + '</span>') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '') +
    '<div class="block-h" style="margin:20px 2px 0"><h2>' + (isCur ? 'Ghi gần đây' : 'Khoản cuối tháng') + '</h2><button class="aside" id="seeAll" style="color:var(--red)">Xem sổ ghi ›</button></div>' +
    (recent.length ? ledgerHTML(recent) : '<div class="block empty">Chưa có khoản nào trong tháng. Bấm <b>＋</b> để ghi.</div>') + '</div>';
  bindMast(); bindEntries(view);
  $('#seeAll').onclick = () => { ui.tab = 'ledger'; render(); window.scrollTo(0, 0); };
  view.querySelectorAll('[data-goal]').forEach((b) => b.addEventListener('click', () => openGoal(ui.month)));
  view.querySelectorAll('[data-opening]').forEach((b) => b.addEventListener('click', openOpening));
  const ty = $('#toYear'); if (ty) ty.onclick = () => { ui.tab = 'year'; render(); setTimeout(() => { const el = $('#savingsTable'); if (el) el.scrollIntoView({ behavior: 'smooth' }); }, 50); };
}

function goalBlock(s, p) {
  if (!p) {
    return '<div class="block goal-empty"><div class="block-h"><h2>Mục tiêu tiết kiệm</h2></div>' +
      '<p class="note" style="margin:0 0 4px">Nhập số tiền muốn để dành trong ' + monthLabel(s.m).toLowerCase() + ', app sẽ tính mỗi ngày được chi bao nhiêu.</p>' +
      '<button class="btn" data-goal>🎯 Đặt mục tiêu tiết kiệm</button></div>';
  }
  const src = p.inherited ? ' <span class="aside">(theo ' + monthLabel(p.from).toLowerCase() + ')</span>' : '';
  if (!p.isCur) {
    const ok = p.saved >= p.goal;
    return '<div class="block"><div class="block-h"><h2>Mục tiêu tiết kiệm</h2><button class="aside link-btn" data-goal>Sửa</button></div>' +
      '<div class="kv"><span>Muốn để dành' + src + '</span><b class="num">' + money(p.goal) + '</b></div>' +
      '<div class="kv"><span>Thực tế để dành</span><b class="num" style="color:' + (ok ? 'var(--green)' : 'var(--red)') + '">' + money(p.saved) + '</b></div>' +
      '<div class="kv"><span>Kết quả</span>' + (ok ? '<span class="status ok">Đạt mục tiêu</span>' : '<span class="status bad">Thiếu ' + short(p.goal - p.saved) + '</span>') + '</div></div>';
  }
  const ratio = p.allow > 0 ? (p.allow - p.left) / p.allow : 1;
  const todayOver = p.todaySpent - p.perDay;
  let msg = '';
  if (p.left < 0) msg = '<p class="note" style="color:var(--red)">Đã chi quá ' + money(-p.left) + ' so với mức để đạt mục tiêu. Muốn đạt thì cần thêm thu nhập hoặc giảm mục tiêu.</p>';
  else if (p.allow <= 0) msg = '<p class="note" style="color:var(--red)">Mục tiêu lớn hơn thu nhập dự tính của tháng.</p>';
  else if (todayOver > 0) msg = '<p class="note" style="color:var(--amber)">Hôm nay đã chi quá ' + money(todayOver) + '. Mức chi các ngày sau sẽ tự giảm để bù lại.</p>';
  else msg = '<p class="note">Hôm nay còn được chi <b>' + money(-todayOver) + '</b>. Chi ít hơn thì các ngày sau được chi nhiều hơn.</p>';
  return '<div class="block goal"><div class="block-h"><h2>Mục tiêu tiết kiệm</h2><button class="aside link-btn" data-goal>Sửa</button></div>' +
    '<div class="goal-hero"><span>Còn được chi đến cuối tháng</span><b class="num" style="color:' + (p.left < 0 ? 'var(--red)' : 'var(--ink)') + '">' + money(p.left) + '</b><small>mỗi ngày tối đa ' + money(p.perDay) + ' · còn ' + p.daysLeft + ' ngày</small></div>' +
    '<div class="mini ' + (ratio > 1 ? 'over' : ratio > 0.85 ? 'near' : '') + '" style="height:6px;margin:12px 0 6px"><i style="width:' + Math.min(100, Math.max(0, ratio) * 100).toFixed(1) + '%"></i></div>' +
    '<div class="kv"><span>Muốn để dành' + src + '</span><b class="num">' + money(p.goal) + '</b></div>' +
    '<div class="kv"><span>Thu nhập tháng (dự tính)</span><b class="num">' + money(p.income) + (p.pendingIncome > 0 ? '<div class="sub-num">còn chờ về ' + short(p.pendingIncome) + '</div>' : '') + '</b></div>' +
    '<div class="kv"><span>Được chi cả tháng</span><b class="num">' + money(p.allow) + '</b></div>' +
    '<div class="kv"><span>Đã chi</span><b class="num">' + money(p.allow - p.left) + '</b></div>' +
    '<div class="kv"><span>Hôm nay đã chi</span><b class="num" style="color:' + (todayOver > 0 ? 'var(--red)' : 'var(--green)') + '">' + money(p.todaySpent) + '</b></div>' + msg + '</div>';
}

function openGoal(m) {
  const s = monthSummary(m);
  const cur = goalFor(m);
  const own = (data.goals || []).find((g) => g.month === m && g.amount > 0);
  let amount = cur ? String(cur.amount) : '';
  const base = savingPlan(s, 1) || { income: s.thu };
  const scr = openScreen({
    title: 'Mục tiêu tiết kiệm', right: own ? 'Bỏ' : '',
    onRight: own ? async () => {
      if (!confirm('Bỏ mục tiêu tiết kiệm của ' + monthLabel(m).toLowerCase() + '?')) return;
      if (await writeNow('setGoal', { month: m, amount: 0 }, 'Đã bỏ mục tiêu')) scr.close();
    } : null,
    body: '<p class="note" style="text-align:center;margin-top:0">' + monthLabel(m) + ' · muốn để dành</p>' +
      '<div class="amount"><div class="v num" id="gAmt"></div><div class="hint" id="gHint"></div></div>' +
      (base.income > 0 ? '<div class="mchips" style="justify-content:center">' + [10, 20, 30, 40, 50].map((p) => '<button data-pct="' + p + '">' + p + '% thu nhập</button>').join('') + '</div>' : '') +
      '<div class="block" id="gPrev"></div>' +
      '<p class="note">Thu nhập dự tính = lấy số lớn hơn giữa thực tế và dự kiến (cột D tab Danh mục) của từng khoản thu. Mục tiêu lưu ở tab Danh mục, cột L–M; tháng sau chưa đặt thì dùng lại mục tiêu này.</p>',
    foot: '<div class="pad">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'].map((k) => '<button class="' + (k === '⌫' || k === '000' ? 'fn' : '') + '" data-key="' + k + '">' + k + '</button>').join('') + '<button class="save" id="gSave">Lưu mục tiêu</button></div>',
  });
  const el = scr.el;
  const draw = () => {
    const n = Number(amount || 0);
    $('#gAmt', el).textContent = n ? plain(n) + ' ₫' : '0 ₫';
    $('#gAmt', el).classList.toggle('zero', !n);
    const p = n ? savingPlan(s, n) : null;
    $('#gHint', el).textContent = p && p.income > 0 ? '= ' + pct(n / p.income) + ' thu nhập dự tính' : '';
    $('#gPrev', el).innerHTML = p
      ? '<div class="kv"><span>Thu nhập dự tính</span><b class="num">' + money(p.income) + '</b></div>' +
        '<div class="kv"><span>Được chi cả tháng</span><b class="num" style="color:' + (p.allow < 0 ? 'var(--red)' : 'inherit') + '">' + money(p.allow) + '</b></div>' +
        (p.isCur ? '<div class="kv"><span>Đã chi trước hôm nay</span><b class="num">' + money(p.before) + '</b></div>' +
          '<div class="kv" style="font-size:16px"><span><b style="color:var(--ink)">Mỗi ngày nên chi tối đa</b></span><b class="num" style="color:' + (p.perDay <= 0 ? 'var(--red)' : 'var(--green)') + '">' + money(p.perDay) + '</b></div>' : '')
      : '<div class="empty" style="padding:6px">Nhập số tiền muốn để dành để xem mỗi ngày được chi bao nhiêu.</div>';
    $('#gSave', el).disabled = !n;
  };
  el.querySelectorAll('[data-pct]').forEach((b) => b.addEventListener('click', () => { amount = String(Math.round(base.income * Number(b.dataset.pct) / 100 / 10000) * 10000); draw(); }));
  el.querySelectorAll('[data-key]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.key;
    if (k === '⌫') amount = amount.slice(0, -1);
    else if (!(amount === '' && (k === '0' || k === '000'))) amount = (amount + k).slice(0, 12);
    draw();
  }));
  $('#gSave', el).onclick = async () => {
    $('#gSave', el).disabled = true; $('#gSave', el).textContent = 'Đang lưu…';
    if (await writeNow('setGoal', { month: m, amount: Number(amount) }, 'Đã đặt mục tiêu ' + money(Number(amount)))) scr.close();
    else { $('#gSave', el).textContent = 'Lưu mục tiêu'; draw(); }
  };
  draw();
}

/* ================================================================ NGÂN SÁCH (kiểu bảng Excel) */

function renderBudget(view) {
  const s = monthSummary(ui.month);
  const ratio = s.budgetChi ? s.chi / s.budgetChi : 0;
  const mast = '<div class="mast-title">Chi tiêu so với dự toán</div><div class="mast-big num">' + short(s.chi) + ' <span style="font-size:20px;opacity:.6">/ ' + (s.budgetChi ? short(s.budgetChi) : 'chưa đặt') + '</span></div>' +
    '<div class="mast-sub">' + (s.budgetChi ? (s.chi <= s.budgetChi ? 'Còn ' + money(s.budgetChi - s.chi) + ' · đã dùng ' + pct(ratio) : 'Vượt dự toán ' + money(s.chi - s.budgetChi)) : 'Điền dự toán ở tab Danh mục trong sheet') + '</div>' +
    (s.budgetChi ? '<div class="mast-bar ' + (ratio > 1 ? 'over' : ratio > 0.85 ? 'near' : '') + '"><i style="width:' + Math.min(100, ratio * 100).toFixed(1) + '%"></i></div>' : '');
  const rows = (c) => {
    const r = c.budget ? c.actual / c.budget : 0, diff = c.budget - c.actual;
    return '<tr><td><span class="nm">' + catIcon(c.name) + ' ' + esc(c.name) + '</span>' + (c.budget ? '<div class="mini ' + (r > 1 ? 'over' : r > 0.85 ? 'near' : '') + '"><i style="width:' + Math.min(100, r * 100) + '%"></i></div>' : '') + '</td>' +
      '<td class="num">' + (c.budget ? short(c.budget) : '—') + '</td><td class="num">' + short(c.actual) + (c.budget ? '<div style="font-size:11.5px" class="' + (diff < 0 ? 'neg' : '') + '">' + (diff < 0 ? '' : '+') + short(diff) + '</div>' : '') + '</td><td>' + status(c.budget, c.actual) + '</td></tr>';
  };
  const income = s.incomeCats.filter((c) => c.budget || c.actual);
  const ps = s.byPerson.filter((p) => p.thu);
  view.innerHTML = masthead(mast) + '<div class="wrap">' +
    '<div class="block"><div class="block-h"><h2>Chi tiêu</h2><span class="aside">Dự toán · Thực tế · Trạng thái</span></div><table class="btable"><thead><tr><th>Hạng mục</th><th>Dự toán</th><th>Thực tế</th><th style="width:96px"></th></tr></thead><tbody>' +
    s.groups.map((g) => '<tr class="grp"><td>' + esc(g.name) + '</td><td class="num">' + (g.budget ? short(g.budget) : '—') + '</td><td class="num">' + short(g.actual) + '</td><td>' + status(g.budget, g.actual) + '</td></tr>' +
      g.items.filter((c) => c.budget || c.actual).map(rows).join('')).join('') +
    '<tr class="grp"><td>Tổng chi</td><td class="num">' + short(s.budgetChi) + '</td><td class="num">' + short(s.chi) + '</td><td>' + status(s.budgetChi, s.chi) + '</td></tr></tbody></table>' +
    (s.unknownChi ? '<div class="note">' + money(s.unknownChi) + ' ghi vào hạng mục không còn trong tab Danh mục (tính vào nhóm Khác).</div>' : '') + '</div>' +
    '<div class="block"><div class="block-h"><h2>Thu nhập</h2><span class="aside num">' + short(s.thu) + (s.budgetThu ? ' / dự kiến ' + short(s.budgetThu) : '') + '</span></div>' +
      (income.length ? '<table class="btable"><thead><tr><th>Hạng mục</th><th>Dự kiến</th><th>Thực tế</th><th style="width:96px"></th></tr></thead><tbody>' + income.map((c) =>
        '<tr><td><span class="nm">' + catIcon(c.name) + ' ' + esc(c.name) + '</span></td><td class="num">' + (c.budget ? short(c.budget) : '—') + '</td><td class="num">' + short(c.actual) + '</td><td>' +
        (c.budget ? (c.actual >= c.budget ? '<span class="status ok">Đạt</span>' : '<span class="status warn">Chưa đủ</span>') : '<span class="status none">—</span>') + '</td></tr>').join('') + '</tbody></table>' : '<div class="empty">Chưa có khoản thu nào.</div>') +
      (ps.length ? '<div class="split">' + ps.map((p) => '<i style="width:' + (p.thu / s.thu * 100) + '%;background:' + personStyle(p.name)[0] + '"></i>').join('') + '</div><div class="key">' +
        ps.map((p) => '<span><i style="background:' + personStyle(p.name)[0] + '"></i>' + esc(p.name) + ' ' + short(p.thu) + ' (' + pct(p.thu / s.thu) + ')</span>').join('') + '</div>' : '') + '</div>' +
    '<p class="note">Dự toán sửa ở tab <b>Danh mục</b> (cột D) trong Google Sheet, dùng cho mọi tháng.</p></div>';
  bindMast();
}

/* ================================================================ SỔ GHI */

function renderLedger(view) {
  const s = monthSummary(ui.month);
  const errs = queue.filter((x) => x.error && monthOf(x.tx.date) === ui.month).map((x) => Object.assign({}, x.tx, { error: x.error, qid: x.id }));
  let list = sortTx(s.T).concat(errs);
  if (ui.type !== 'all') list = list.filter((t) => t.type === ui.type);
  if (ui.person !== 'all') list = list.filter((t) => (ui.person === SHARED ? !t.member : t.member === ui.person));
  const q = ui.query.trim().toLowerCase();
  if (q) list = list.filter((t) => (t.category + ' ' + t.note + ' ' + t.method + ' ' + t.member + ' ' + t.amount).toLowerCase().includes(q));
  const persons = s.byPerson.map((p) => p.name);
  const mast = '<div class="mast-title">Sổ ghi</div><div class="mast-big num">' + list.length + ' <span style="font-size:20px;opacity:.6">khoản</span></div>' +
    '<div class="mast-sub num">Thu +' + money(sumBy(list, (t) => t.type === 'Thu')) + ' · Chi −' + money(sumBy(list, (t) => t.type === 'Chi')) + '</div><div style="height:24px"></div>';
  view.innerHTML = masthead(mast) + '<div class="wrap"><input class="search" id="q" type="search" placeholder="Tìm trong tháng: hạng mục, ghi chú, số tiền…" value="' + esc(ui.query) + '">' +
    '<div class="filters">' + [['all', 'Tất cả'], ['Chi', 'Chi'], ['Thu', 'Thu']].map(([v, l]) => '<button data-type="' + v + '" class="' + (ui.type === v ? 'on' : '') + '">' + l + '</button>').join('') +
    persons.map((p) => '<button data-person="' + esc(p) + '" class="' + (ui.person === p ? 'on' : '') + '">' + esc(p) + '</button>').join('') + '</div>' +
    (list.length ? ledgerHTML(list) : '<div class="block empty">Không có khoản nào phù hợp.</div>') + '</div>';
  bindMast(); bindEntries(view);
  const input = $('#q');
  input.addEventListener('input', () => {
    ui.query = input.value;
    clearTimeout(renderLedger._t);
    renderLedger._t = setTimeout(() => { const pos = input.selectionStart; render(); const el = $('#q'); el.focus(); el.setSelectionRange(pos, pos); }, 250);
  });
  view.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => { ui.type = b.dataset.type; render(); }));
  view.querySelectorAll('[data-person]').forEach((b) => b.addEventListener('click', () => { ui.person = ui.person === b.dataset.person ? 'all' : b.dataset.person; render(); }));
}

/* ================================================================ CẢ NĂM */

function renderYear(view) {
  const year = ui.month.slice(0, 4);
  const T = allTx().filter((t) => t.date.slice(0, 4) === year);
  const months = Array.from({ length: 12 }, (_, i) => year + '-' + String(i + 1).padStart(2, '0'));
  const rows = months.map((m) => ({ m, thu: sumBy(T, (t) => t.type === 'Thu' && monthOf(t.date) === m), chi: sumBy(T, (t) => t.type === 'Chi' && monthOf(t.date) === m) }));
  const max = Math.max(1, ...rows.map((r) => Math.max(r.thu, r.chi)));
  const yThu = sumBy(T, (t) => t.type === 'Thu'), yChi = sumBy(T, (t) => t.type === 'Chi');
  const ps = people().concat(T.some((t) => !t.member) ? [SHARED] : []);
  const mine = (p) => (t) => (p === SHARED ? !t.member : t.member === p);
  const groups = {};
  T.filter((t) => t.type === 'Chi').forEach((t) => { const c = catOf(t.category); const g = c ? c.group : 'Khác'; groups[g] = (groups[g] || 0) + t.amount; });
  const gItems = Object.keys(groups).map((k) => ({ name: k, v: groups[k] })).sort((a, b) => b.v - a.v);
  const mast = '<div class="mast-title">Năm ' + year + ' · số dư</div><div class="mast-big num ' + (yThu - yChi < 0 ? 'neg' : '') + '">' + money(yThu - yChi) + '</div>' +
    '<div class="mast-stats"><div><small>Thu cả năm</small><b class="num">' + short(yThu) + '</b></div><div><small>Chi cả năm</small><b class="num">' + short(yChi) + '</b></div><div><small>Để dành</small><b class="num">' + (yThu ? pct((yThu - yChi) / yThu) : '—') + '</b></div></div>';
  view.innerHTML = masthead(mast) + '<div class="wrap">' +
    '<div class="block"><div class="block-h"><h2>Thu và chi từng tháng</h2></div><div class="cols">' + rows.map((r) =>
      '<div class="g ' + (r.m === ui.month ? 'cur' : '') + '"><div class="bars"><i style="height:' + (r.thu / max * 100).toFixed(1) + '%;background:var(--green)"></i><i style="height:' + (r.chi / max * 100).toFixed(1) + '%;background:var(--red)"></i></div><div class="x">T' + Number(r.m.slice(5)) + '</div></div>').join('') + '</div>' +
      '<div class="key"><span><i style="background:var(--green)"></i>Thu</span><span><i style="background:var(--red)"></i>Chi</span></div></div>' +
    '<div class="block"><div class="block-h"><h2>Theo người</h2></div>' + ps.map((p) => {
      const th = sumBy(T, (t) => t.type === 'Thu' && mine(p)(t)), ch = sumBy(T, (t) => t.type === 'Chi' && mine(p)(t));
      return '<div style="display:flex;align-items:center;gap:10px;padding:8px 0">' + avatar(p) + '<div style="flex:1;min-width:0"><b>' + esc(p) + '</b>' +
        '<div class="split" style="margin:6px 0 0;height:8px"><i style="width:' + (yChi ? ch / yChi * 100 : 0) + '%;background:' + personStyle(p)[0] + '"></i></div></div>' +
        '<div class="num" style="text-align:right;font-size:13px"><span style="color:var(--green)">+' + short(th) + '</span><br>−' + short(ch) + '</div></div>';
    }).join('') + '<div class="note">Thanh màu là phần chi của mỗi người trên tổng chi cả năm.</div></div>' +
    savingsTable(year) +
    '<div class="block"><div class="block-h"><h2>Chi theo nhóm</h2><span class="aside num">' + short(yChi) + '</span></div>' + (gItems.length ? donut(gItems) : '<div class="empty">Chưa có khoản chi.</div>') + '</div></div>';
  bindMast();
}
function savingsTable(year) {
  const h = savingsHistory();
  const rows = h.months.filter((x) => x.m.slice(0, 4) === year);
  if (!rows.length) return '';
  const cur = monthOf(today());
  return '<div class="block" id="savingsTable"><div class="block-h"><h2>Tiết kiệm từng tháng</h2><span class="aside num">tổng ' + short(h.total) + '</span></div>' +
    '<table class="btable"><thead><tr><th>Tháng</th><th>Để dành</th><th>Mục tiêu</th><th>Lũy kế</th></tr></thead><tbody>' +
    rows.slice().reverse().map((x) => {
      const st = !x.goal ? '' : !x.done ? '<div style="font-size:11px;color:var(--ink-3)">đang chạy</div>'
        : x.saved >= x.goal ? '<div style="font-size:11px;color:var(--green);font-weight:700">Đạt</div>' : '<div style="font-size:11px;color:var(--red);font-weight:700">thiếu ' + short(x.goal - x.saved) + '</div>';
      return '<tr><td><span class="nm">T' + Number(x.m.slice(5)) + '</span>' + (x.m === cur ? ' <span class="status none">tạm tính</span>' : '') + '</td>' +
        '<td class="num ' + (x.saved < 0 ? 'neg' : '') + '">' + short(x.saved) + '</td><td class="num">' + (x.goal ? short(x.goal) : '—') + st + '</td>' +
        '<td class="num" style="font-weight:720">' + short(x.cum) + '</td></tr>';
    }).join('') +
    (h.opening && rows[0].m === h.first ? '<tr><td><span class="nm">Có sẵn</span></td><td class="num">' + short(h.opening) + '</td><td></td><td class="num" style="font-weight:720">' + short(h.opening) + '</td></tr>' : '') +
    '</tbody></table>' +
    '<p class="note">Để dành = thu trừ chi trong tháng. Lũy kế = tiết kiệm có sẵn (' + money(h.opening) + ') cộng dồn số để dành từng tháng.</p></div>';
}

/** Căn ảnh đại diện vào khung tròn: kéo để dời, thanh trượt để phóng to. Lưu ảnh vuông 200×200. */
function openCrop(name, img, done) {
  const S = 560; // kích thước khung vẽ (px thật), hiển thị co lại theo màn hình
  const base = Math.max(S / img.naturalWidth, S / img.naturalHeight);
  let zoom = 1, x = 0, y = 0;
  const scr = openScreen({
    title: 'Ảnh của ' + name, right: 'Lưu',
    onRight: () => {
      const out = document.createElement('canvas');
      out.width = out.height = 200;
      out.getContext('2d').drawImage(cv, 0, 0, 200, 200);
      setPhoto(name, out.toDataURL('image/jpeg', 0.86));
      scr.close(); toast('Đã đặt ảnh cho ' + name); done();
    },
    body: '<div class="crop"><canvas id="cv" width="' + S + '" height="' + S + '"></canvas></div>' +
      '<div class="zoom-row"><span>−</span><input type="range" id="zoom" min="1" max="5" step="0.01" value="1"><span>+</span></div>' +
      '<p class="note" style="text-align:center">Kéo ảnh để đưa khuôn mặt vào giữa vòng tròn, kéo thanh trượt để phóng to.</p>',
  });
  const el = scr.el, cv = $('#cv', el), ctx = cv.getContext('2d');
  const clamp = () => {
    const w = img.naturalWidth * base * zoom, h = img.naturalHeight * base * zoom;
    x = Math.min(0, Math.max(S - w, x)); y = Math.min(0, Math.max(S - h, y));
  };
  const draw = () => {
    clamp();
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, S, S);
    ctx.drawImage(img, x, y, img.naturalWidth * base * zoom, img.naturalHeight * base * zoom);
  };
  // bắt đầu ở giữa ảnh
  x = (S - img.naturalWidth * base) / 2; y = (S - img.naturalHeight * base) / 2;
  const zoomTo = (z) => {
    const cx = S / 2, cy = S / 2, k = z / zoom; // phóng quanh tâm khung
    x = cx - (cx - x) * k; y = cy - (cy - y) * k; zoom = z; draw();
  };
  $('#zoom', el).addEventListener('input', (e) => zoomTo(Number(e.target.value)));
  let drag = null;
  cv.addEventListener('pointerdown', (e) => { drag = { px: e.clientX, py: e.clientY, x, y }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const k = S / cv.getBoundingClientRect().width; // đổi px màn hình sang px khung vẽ
    x = drag.x + (e.clientX - drag.px) * k; y = drag.y + (e.clientY - drag.py) * k; draw();
  });
  const end = () => { drag = null; };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const z = Math.min(5, Math.max(1, zoom * (e.deltaY < 0 ? 1.08 : 0.93))); $('#zoom', el).value = z; zoomTo(z); }, { passive: false });
  draw();
}

function openOpening() {
  let amount = data.openingSavings ? String(data.openingSavings) : '';
  const scr = openScreen({
    title: 'Tiết kiệm có sẵn',
    body: '<p class="note" style="text-align:center;margin-top:0">Số tiền đã để dành trước khi bắt đầu ghi sổ<br>(ngân hàng, sổ tiết kiệm, tiền mặt cất riêng…)</p>' +
      '<div class="amount"><div class="v num" id="oAmt"></div></div>' +
      '<p class="note">Tổng tiết kiệm = số này + thu trừ chi của mọi tháng đã ghi. Số này lưu ở tab Danh mục, ô O3. Nhập 0 nếu không có.</p>',
    foot: '<div class="pad">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'].map((k) => '<button class="' + (k === '⌫' || k === '000' ? 'fn' : '') + '" data-key="' + k + '">' + k + '</button>').join('') + '<button class="save" id="oSave">Lưu</button></div>',
  });
  const el = scr.el;
  const draw = () => { const n = Number(amount || 0); $('#oAmt', el).textContent = plain(n) + ' ₫'; $('#oAmt', el).classList.toggle('zero', !n); };
  el.querySelectorAll('[data-key]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.key;
    if (k === '⌫') amount = amount.slice(0, -1);
    else if (!(amount === '' && (k === '0' || k === '000'))) amount = (amount + k).slice(0, 13);
    draw();
  }));
  $('#oSave', el).onclick = async () => {
    $('#oSave', el).disabled = true; $('#oSave', el).textContent = 'Đang lưu…';
    if (await writeNow('setOpening', { amount: Number(amount || 0) }, 'Đã lưu tiết kiệm có sẵn')) scr.close();
    else { $('#oSave', el).disabled = false; $('#oSave', el).textContent = 'Lưu'; }
  };
  draw();
}
function donut(items) {
  const total = items.reduce((s, x) => s + x.v, 0), r = 42, C = 2 * Math.PI * r;
  let off = 0;
  const segs = items.map((x, i) => {
    const len = (x.v / total) * C;
    const s = '<circle r="' + r + '" cx="60" cy="60" fill="none" stroke="' + GROUP_COLORS[i % GROUP_COLORS.length] + '" stroke-width="16" stroke-dasharray="' + Math.max(0, len - 1.5).toFixed(2) + ' ' + C.toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '"/>';
    off += len; return s;
  }).join('');
  return '<div class="donut-row"><svg width="120" height="120" viewBox="0 0 120 120" style="flex:none"><g transform="rotate(-90 60 60)">' + segs + '</g>' +
    '<text x="60" y="65" text-anchor="middle" font-size="15" font-weight="800" fill="var(--ink)">' + short(total) + '</text></svg>' +
    '<div class="legend">' + items.map((x, i) => '<div><i style="background:' + GROUP_COLORS[i % GROUP_COLORS.length] + '"></i><span>' + esc(x.name) + '</span><b class="num">' + Math.round(x.v / total * 100) + '%</b></div>').join('') + '</div></div>';
}

/* ================================================================ MÀN HÌNH TOÀN TRANG */

function openScreen({ title, left = 'Hủy', right = '', onRight, body, foot }) {
  const root = $('#screenRoot');
  const el = document.createElement('div');
  el.className = 'screen'; el.setAttribute('role', 'dialog');
  el.innerHTML = '<div class="screen-h"><button data-a="l">' + esc(left) + '</button><h2>' + esc(title) + '</h2><button data-a="r">' + esc(right) + '</button></div>' +
    '<div class="screen-b">' + body + '</div>' + (foot || '');
  root.append(el);
  document.body.style.overflow = 'hidden';
  let closed = false;
  const close = () => { if (closed) return; closed = true; el.classList.add('closing'); setTimeout(() => { el.remove(); if (!root.children.length) document.body.style.overflow = ''; }, 200); };
  $('[data-a="l"]', el).onclick = close;
  if (onRight) $('[data-a="r"]', el).onclick = onRight;
  return { el, close };
}

function openEntry(opts) {
  const edit = opts.edit || null;
  const ps = people();
  const st = edit
    ? { type: edit.type, amount: String(edit.amount), category: edit.category, date: edit.date, note: edit.note || '', method: edit.method || '', member: edit.member || '' }
    : { type: 'Chi', amount: '', category: '', date: today(), note: '', method: store.get(LS.lastMethod, '') || '', member: store.get(LS.lastPerson, '') || ps[0] || '' };
  if (st.member && !ps.includes(st.member)) ps.push(st.member);
  const catsFor = (type) => data.categories.filter((c) => c.type === type);
  const freq = (type) => {
    const n = {}; allTx().slice(-150).forEach((t) => { if (t.type === type && catOf(t.category)) n[t.category] = (n[t.category] || 0) + 1; });
    return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || (catsFor(type)[0] || {}).name || '';
  };
  if (!st.category) st.category = freq(st.type);

  const scr = openScreen({
    title: edit ? 'Sửa khoản' : 'Ghi khoản mới', right: edit ? 'Xóa' : '',
    onRight: edit ? () => removeTx(edit, scr) : null,
    body:
      '<div class="who-pick" id="who">' + ps.map((p) => { const [c, cs] = personStyle(p); return '<button data-p="' + esc(p) + '" style="--pc:' + c + ';--pcs:' + cs + '">' + avatar(p, 28) + esc(p) + '</button>'; }).join('') +
        '<button data-p="" style="--pc:var(--p0);--pcs:var(--p0-soft)">' + avatar(SHARED, 28) + 'Chung</button></div>' +
      '<div class="kind" id="kind"><button data-k="Chi">Chi tiêu</button><button data-k="Thu" class="in">Thu nhập</button></div>' +
      '<div class="amount"><div class="v num" id="amt"></div><div class="hint" id="hint"></div></div>' +
      '<div id="cats"></div>' +
      '<div class="form"><div class="f"><label>Ngày</label><input type="date" id="fDate"></div>' +
        (data.methods.length ? '<div class="f"><label>Hình thức</label><div class="mchips" id="fMethod">' + data.methods.map((x) => '<button data-v="' + esc(x) + '">' + esc(x) + '</button>').join('') + '</div></div>' : '') +
        '<div class="f"><label>Ghi chú</label><input type="text" id="fNote" placeholder="Không bắt buộc" enterkeyhint="done"></div></div>' +
      (edit && edit.error ? '<p class="note" style="color:var(--red)">Chưa lưu được: ' + esc(edit.error) + '</p>' : ''),
    foot: '<div class="pad">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'].map((k) => '<button class="' + (k === '⌫' || k === '000' ? 'fn' : '') + '" data-key="' + k + '">' + k + '</button>').join('') + '<button class="save" id="save">Lưu</button></div>',
  });
  const el = scr.el;

  const draw = () => {
    el.querySelectorAll('#who button').forEach((b) => b.classList.toggle('on', b.dataset.p === st.member));
    el.querySelectorAll('#kind button').forEach((b) => b.classList.toggle('on', b.dataset.k === st.type));
    el.querySelectorAll('#fMethod button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.method));
    const n = Number(st.amount || 0);
    $('#amt', el).textContent = n ? plain(n) + ' ₫' : '0 ₫';
    $('#amt', el).classList.toggle('zero', !n);
    // Hạng mục: Chi chia theo nhóm như file Excel, Thu để một hàng
    const cats = catsFor(st.type);
    const groups = st.type === 'Chi' ? Array.from(new Set(cats.map((c) => c.group))) : ['Thu nhập'];
    $('#cats', el).innerHTML = groups.map((g) => '<div class="cat-group"><h3>' + esc(g) + '</h3><div class="chips">' +
      cats.filter((c) => st.type !== 'Chi' || c.group === g).map((c) => '<button data-c="' + esc(c.name) + '" class="' + (c.name === st.category ? 'on' : '') + '">' + catIcon(c.name) + ' ' + esc(c.name) + '</button>').join('') + '</div></div>').join('');
    el.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => { st.category = b.dataset.c; draw(); }));
    // Gợi ý
    const s = monthSummary(monthOf(st.date || today()));
    const c = s.cats.find((x) => x.name === st.category && x.type === 'Chi');
    let hint = '', bad = false;
    if (st.type === 'Chi' && c && c.budget > 0 && n) {
      const before = edit && edit.type === 'Chi' && edit.category === c.name && monthOf(edit.date) === s.m ? edit.amount : 0;
      const left = c.budget - (c.actual - before) - n;
      bad = left < 0;
      hint = left >= 0 ? c.name + ' còn ' + money(left) + ' trong tháng' : c.name + ' sẽ vượt dự toán ' + money(-left);
    } else if (st.type === 'Chi' && st.member && st.date === today()) {
      const p = s.byPerson.find((x) => x.name === st.member);
      if (p) hint = st.member + ' hôm nay đã chi ' + money(p.today);
    }
    $('#hint', el).textContent = hint;
    $('#hint', el).style.color = bad ? 'var(--red)' : '';
    const ok = n > 0 && st.category && st.date;
    $('#save', el).disabled = !ok;
    $('#save', el).textContent = ok ? (edit ? 'Lưu thay đổi' : 'Lưu ' + money(n) + (st.member ? ' · ' + st.member : '')) : 'Nhập số tiền';
  };

  $('#fDate', el).value = st.date;
  $('#fNote', el).value = st.note;
  $('#fDate', el).onchange = (e) => { st.date = e.target.value; draw(); };
  $('#fNote', el).oninput = (e) => { st.note = e.target.value; };
  $('#fNote', el).onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
  el.querySelectorAll('#who button').forEach((b) => b.addEventListener('click', () => { st.member = b.dataset.p; draw(); }));
  el.querySelectorAll('#kind button').forEach((b) => b.addEventListener('click', () => { if (st.type === b.dataset.k) return; st.type = b.dataset.k; st.category = freq(st.type); draw(); }));
  el.querySelectorAll('#fMethod button').forEach((b) => b.addEventListener('click', () => { st.method = st.method === b.dataset.v ? '' : b.dataset.v; draw(); }));
  el.querySelectorAll('[data-key]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.key;
    if (k === '⌫') st.amount = st.amount.slice(0, -1);
    else if (!(st.amount === '' && (k === '0' || k === '000'))) st.amount = (st.amount + k).slice(0, 12);
    draw();
  }));
  $('#save', el).onclick = async () => {
    const tx = { date: st.date, type: st.type, category: st.category, amount: Number(st.amount), method: st.method, member: st.member, note: st.note.trim() };
    store.set(LS.lastMethod, st.method); store.set(LS.lastPerson, st.member);
    if (!edit) { scr.close(); addTx(tx); toast('Đã ghi ' + money(tx.amount) + ' · ' + tx.category + (tx.member ? ' · ' + tx.member : '')); return; }
    if (edit.qid) { const q = queue.find((x) => x.id === edit.qid); if (q) { q.tx = tx; delete q.error; saveQueue(); } scr.close(); render(); flushQueue(); return; }
    $('#save', el).disabled = true; $('#save', el).textContent = 'Đang lưu…';
    if (await writeNow('update', { row: edit.row, expect: expectOf(edit), tx }, 'Đã lưu thay đổi')) scr.close(); else draw();
  };
  draw();
}
function expectOf(t) { return { date: t.date, type: t.type, category: t.category, amount: t.amount }; }
async function removeTx(t, scr) {
  if (!confirm('Xóa khoản ' + money(t.amount) + ' · ' + t.category + ' (' + dmy(t.date) + ')?' + (t.qid ? '' : '\nDòng này sẽ bị xóa khỏi Google Sheet.'))) return;
  if (t.qid) { queue = queue.filter((q) => q.id !== t.qid); saveQueue(); scr.close(); render(); toast('Đã xóa'); return; }
  if (await writeNow('delete', { row: t.row, expect: expectOf(t) }, 'Đã xóa khỏi Google Sheet')) scr.close();
}

function openSettings() {
  const scr = openScreen({
    title: 'Cài đặt', left: 'Đóng',
    body:
      (TRIAL ? '<div class="sec" style="margin-top:6px">Đang dùng thử</div>' +
        '<p class="note">Dữ liệu chỉ lưu trên máy này, không gửi lên Google Sheet. Danh mục và dự toán lấy theo file Excel mẫu.</p>' +
        '<div class="sec">Tên hai người</div>' +
        '<input class="field-t" id="tName1" value="' + esc((data && data.members[0]) || '') + '" placeholder="Người thứ nhất">' +
        '<input class="field-t" id="tName2" value="' + esc((data && data.members[1]) || '') + '" placeholder="Người thứ hai">' +
        '<button class="btn" id="tNames">Lưu tên</button>' +
        '<div class="sec">Kết thúc dùng thử</div>' +
        '<button class="btn light" id="tReset">Xóa hết dữ liệu thử, làm lại từ đầu</button>' +
        '<button class="btn light" id="tExit">Thoát dùng thử để kết nối Google Sheet</button>' :
      '<div class="sec" style="margin-top:6px">Kết nối Google Sheet</div>') +
      (TRIAL ? '' : DEMO ? '<p class="note">Đang dùng thử với dữ liệu mẫu. Tải lại trang là mất mọi thay đổi.</p>' :
        '<input class="field-t" id="sUrl" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(cfg.url) + '" autocapitalize="off" autocorrect="off" spellcheck="false">' +
        '<input class="field-t" id="sTok" type="password" placeholder="Mã bí mật" value="' + esc(cfg.token) + '" autocapitalize="off" autocorrect="off" spellcheck="false">' +
        '<button class="btn" id="sSave">Lưu và kiểm tra kết nối</button><p class="note">Link và mã chỉ lưu trên điện thoại này.</p>') +
      (data && !TRIAL ? '<div class="sec">Dữ liệu</div><div class="group-box">' +
        '<button class="list-btn" id="sRefresh">🔄<span>Tải lại từ Google Sheet<small>Lần cuối: ' + (data.fetchedAt ? new Date(data.fetchedAt).toLocaleString('vi-VN') : '—') + '</small></span></button>' +
        (data.spreadsheetUrl ? '<a class="list-btn" href="' + esc(data.spreadsheetUrl) + '" target="_blank" rel="noopener">📊<span>Mở Google Sheet<small>Sửa hạng mục, dự toán, tên hai người</small></span></a>' : '') +
        (queue.some((q) => q.error) ? '<button class="list-btn" id="sRetry">⚠️<span>Gửi lại các khoản bị lỗi</span></button>' : '') + '</div>' +
        '<p class="note">Hai người: <b>' + esc(data.members.join(', ') || 'chưa đặt') + '</b>. Đổi tên ở cột Thành viên, tab Danh mục.</p>' : '') +
      (LOCAL ? '' : '<button class="danger-link" id="sReset">Xóa dữ liệu trên máy này</button>') +
      (data ? '<div class="sec">Ảnh đại diện</div><div class="group-box">' + people().map((p) =>
        '<div class="list-btn" style="justify-content:space-between">' + '<span style="display:flex;align-items:center;gap:10px">' + avatar(p, 40) + esc(p) + '</span>' +
        '<span style="display:flex;gap:6px"><label class="mini-btn">' + (photoOf(p) ? 'Đổi ảnh' : 'Chọn ảnh') +
        '<input type="file" accept="image/*" data-photo="' + esc(p) + '" hidden></label>' +
        (photoOf(p) ? '<button class="mini-btn ghost" data-nophoto="' + esc(p) + '">Bỏ</button>' : '') + '</span></div>').join('') + '</div>' +
        '<p class="note">Ảnh chỉ lưu trên máy này, không gửi lên Google Sheet hay GitHub. Máy khác muốn có ảnh thì chọn lại trên máy đó.</p>' : '') +
      '<p class="note" style="text-align:center">Ngân Sách · phiên bản ' + VERSION + '</p>',
  });
  const el = scr.el;
  el.querySelectorAll('[data-photo]').forEach((inp) => inp.addEventListener('change', () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    const name = inp.dataset.photo;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => { openCrop(name, img, () => { URL.revokeObjectURL(url); scr.close(); render(); openSettings(); }); };
    img.onerror = () => { URL.revokeObjectURL(url); toast('Không đọc được ảnh này'); };
    img.src = url;
  }));
  el.querySelectorAll('[data-nophoto]').forEach((b) => b.addEventListener('click', () => {
    setPhoto(b.dataset.nophoto, ''); scr.close(); render(); openSettings();
  }));
  if (TRIAL) {
    $('#tNames', el).onclick = () => {
      const a = $('#tName1', el).value.trim(), b = $('#tName2', el).value.trim();
      if (!a || !b) { toast('Nhập đủ tên hai người'); return; }
      // Đổi tên ở danh sách và ở các khoản đã ghi
      const old = demoDB.members.slice();
      demoDB.members = [a, b];
      demoDB.transactions.forEach((t) => { const i = old.indexOf(t.member); if (i >= 0) t.member = [a, b][i]; });
      const photos = old.map(photoOf); old.forEach((n) => setPhoto(n, '')); photos.forEach((ph, i) => { if (ph) setPhoto([a, b][i], ph); });
      store.set(LS.trialDB, demoDB);
      const lp = store.get(LS.lastPerson, ''); if (old.indexOf(lp) >= 0) store.set(LS.lastPerson, [a, b][old.indexOf(lp)]);
      setData(JSON.parse(JSON.stringify(demoDB))); scr.close(); render(); toast('Đã đổi tên');
    };
    $('#tReset', el).onclick = () => {
      if (!confirm('Xóa hết các khoản đã nhập thử và mục tiêu tiết kiệm?')) return;
      store.del(LS.trialDB); location.reload();
    };
    $('#tExit', el).onclick = () => {
      if (!confirm('Thoát dùng thử? Dữ liệu thử vẫn giữ trên máy, bật lại "Dùng thử" là thấy.')) return;
      store.del(LS.trial); location.reload();
    };
  }
  const save = $('#sSave', el);
  if (save) save.onclick = async () => {
    const url = $('#sUrl', el).value.trim(), token = $('#sTok', el).value.trim();
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) { toast('Link phải dạng https://script.google.com/…/exec', 3500); return; }
    if (!token) { toast('Nhập mã bí mật'); return; }
    const prev = cfg; cfg = { url, token };
    save.disabled = true; save.textContent = 'Đang kiểm tra…';
    try {
      const j = await api('data'); store.set(LS.cfg, cfg); setData(j.data); setSync('idle');
      scr.close(); render(); toast('Kết nối thành công · ' + j.data.transactions.length + ' giao dịch'); flushQueue();
    } catch (e) { cfg = prev; save.disabled = false; save.textContent = 'Lưu và kiểm tra kết nối'; toast(e.message, 4000); }
  };
  const rf = $('#sRefresh', el); if (rf) rf.onclick = () => { scr.close(); refresh(); };
  const rt = $('#sRetry', el); if (rt) rt.onclick = () => { queue.forEach((q) => delete q.error); saveQueue(); scr.close(); flushQueue(); };
  const rs = $('#sReset', el); if (rs) rs.onclick = () => {
    if (!confirm('Xóa link, mã bí mật và dữ liệu đã lưu trên máy này?' + (queue.length ? '\nCó ' + queue.length + ' khoản CHƯA gửi lên sheet sẽ bị mất.' : ''))) return;
    [LS.cfg, LS.data, LS.queue].forEach(store.del);
    cfg = { url: '', token: '' }; data = null; queue = []; scr.close(); render();
  };
}

/* ================================================================ KHỞI ĐỘNG */

document.querySelectorAll('#dock .nav').forEach((b) => b.addEventListener('click', () => {
  if (ui.tab === b.dataset.tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  ui.tab = b.dataset.tab; window.scrollTo(0, 0); render();
}));
$('#addBtn').addEventListener('click', () => openEntry({}));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (cfg.url && Date.now() - sync.lastFetch > 60000) refresh(true); else if (data) render();
});
window.addEventListener('online', () => { if (cfg.url) flushQueue().then(() => refresh(true)); });
if ('serviceWorker' in navigator && location.protocol === 'https:' && !DEMO)/* dùng thử vẫn cần chạy offline */ navigator.serviceWorker.register('sw.js').catch(() => {});

render();
if (cfg.url) refresh(true);
