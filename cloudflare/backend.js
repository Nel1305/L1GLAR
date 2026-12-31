// Backend N Market sur Cloudflare (D1). Comptes, droits d'accès, fonctions, fichiers.
// Règle générale : tout est refusé sauf ce qui est autorisé ici.
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
import { sendMail, notifySellers, mailReady } from './mail.js';
const nowIso = (ms = 0) => new Date(Date.now() + ms).toISOString();
class Fail extends Error { constructor(m, status = 400) { super(m); this.status = status; } }
const need = (cond, msg, status) => { if (!cond) throw new Fail(msg, status); };
const str = v => String(v == null ? '' : v).trim();
const digits = v => str(v).replace(/\D/g, '');

const q = (db, sql, ...p) => db.prepare(sql).bind(...p);
const all = async (db, sql, ...p) => (await q(db, sql, ...p).all()).results;
const one = (db, sql, ...p) => q(db, sql, ...p).first();
const run = (db, sql, ...p) => q(db, sql, ...p).run();

/* ── Outils de sécurité ── */
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function hashPassword(pass, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256));
}
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
async function limit(db, key, max, minutes) {
  const since = nowIso(-minutes * 60000);
  await run(db, 'DELETE FROM rate_limits WHERE at<?', nowIso(-864e5));
  const { n } = await one(db, 'SELECT count(*) n FROM rate_limits WHERE key=? AND at>?', key, since);
  need(n < max, 'Trop de tentatives. Réessaie dans quelques minutes.', 429);
  await run(db, 'INSERT INTO rate_limits (key) VALUES (?)', key);
}

/* Vendeur non vérifié dont le délai est dépassé */
const EXPIRED = a => `(${a}.verified=0 AND ${a}.verif_deadline IS NOT NULL AND ${a}.verif_deadline < ${NOW} AND NOT (${a}.verification_status='pending' AND ${a}.verif_submitted_at IS NOT NULL AND ${a}.verif_submitted_at <= ${a}.verif_deadline))`;
const sellerExpired = async (db, id) => !!(await one(db, `SELECT 1 x FROM users u WHERE u.id=? AND ${EXPIRED('u')}`, id));
async function setting(db, key, def, min, max) {
  const r = await one(db, 'SELECT value FROM settings WHERE key=?', key);
  const n = parseInt(r && r.value, 10);
  return Math.max(min, Math.min(max, Number.isFinite(n) ? n : def));
}
const notify = (db, type, rid, kind, title, body, related) =>
  q(db, 'INSERT INTO notifications (recipient_type,recipient_id,type,title,body,related_id) VALUES (?,?,?,?,?,?)', type, rid, kind, title, body, related);

/* ── Qui appelle ? ── */
async function context(db, token) {
  const ctx = { db, account: null, me: null, admin: null, activeId: null, token: null };
  if (!token) return ctx;
  const acc = await one(db, 'SELECT a.id,a.email FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>? AND a.banned=0', await sha256(token), nowIso());
  if (!acc) return ctx;
  ctx.account = acc; ctx.token = token;
  ctx.admin = await one(db, 'SELECT * FROM admins WHERE auth_id=?', acc.id);
  ctx.me = await one(db, 'SELECT * FROM users WHERE auth_id=?', acc.id);
  if (ctx.me && !ctx.me.is_blocked && !(await sellerExpired(db, ctx.me.id))) ctx.activeId = ctx.me.id;
  return ctx;
}

/* ── Tables accessibles ──
   read/update/remove : renvoie [condition SQL, paramètres] ou null (refusé). cols : colonnes visibles. */
const EVERY = () => ['1', []];
const ADMIN = c => c.admin ? ['1', []] : null;
const OWN_OR_ADMIN = (col = 'seller_id') => c => c.admin ? ['1', []] : c.me ? [`${col}=?`, [c.me.id]] : null;
const list = s => s.split(' ');
const ADMIN_TABLE = (cols, readFilter) => ({ cols: list(cols), read: c => c.admin ? ['1', []] : [readFilter, []], insert: ADMIN, update: ADMIN, remove: ADMIN });
const T = {
  categories: ADMIN_TABLE('id slug label emoji color sort_order created_at', '1'),
  filieres: ADMIN_TABLE('id slug label sort_order created_at', '1'),
  settings: ADMIN_TABLE('key value', "key IN ('commission_rate','report_threshold','verif_trial_days','verif_max_products')"),
  promo_plans: ADMIN_TABLE('id label duration_days price sort_order active created_at', 'active=1'),
  ad_banners: ADMIN_TABLE('id title subtitle image_url link_url bg_color active sort_order created_at', 'active=1'),
  public_sellers: { from: '(SELECT * FROM users WHERE is_blocked=0)', cols: list('id name bio shop_open filiere verified shop_style shop_logo shop_banner ticket_style'), read: EVERY },
  users: {
    cols: list('id auth_id first_name last_name name email phone bio shop_open is_blocked blocked_reason billing_period filiere created_at verified verified_at verification_status verif_deadline verif_submitted_at wa_notifications wa_templates shop_style shop_logo shop_banner ticket_style'),
    read: c => c.admin ? ['1', []] : c.me ? ['id=?', [c.me.id]] : null,
    update: c => c.me ? ['id=?', [c.me.id]] : null, editable: list('first_name last_name name phone bio shop_open filiere')
  },
  admins: { cols: list('id auth_id name email created_at'), read: c => c.account ? ['auth_id=?', [c.account.id]] : null },
  products: {
    cols: list('id seller_id seller_name name description category price emoji photo_url rating votes available track_stock stock show_stock options created_at'),
    read: c => {
      if (c.admin) return ['1', []];
      const pub = `(available=1 AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id=products.seller_id AND ${EXPIRED('u')}))`;
      return c.me ? [`(${pub} OR seller_id=?)`, [c.me.id]] : [pub, []];
    },
    insert: c => c.activeId ? ['1', []] : null,
    update: c => c.admin ? ['1', []] : c.activeId ? ['seller_id=?', [c.activeId]] : null,
    remove: OWN_OR_ADMIN(),
    editable: list('name description category price emoji photo_url available track_stock stock show_stock options')
  },
  orders: {
    cols: list('id seller_id seller_name product_id product_name buyer_name buyer_email buyer_phone qty total notes item_note item_options unit_price status delivery_date delivery_time delivery_type delivery_address delivery_lat delivery_lng delivery_place_name buyer_classe buyer_filiere order_group receipt_code wa_opt_in created_at'),
    read: OWN_OR_ADMIN(), update: OWN_OR_ADMIN(), editable: ['status']
  },
  reviews: { cols: list('id seller_id product_id product_name seller_name reviewer_name rating text created_at'), read: EVERY },
  returns: {
    cols: list('id order_id seller_id buyer_name buyer_phone product_name reason status seller_response created_at responded_at'),
    read: OWN_OR_ADMIN(), update: c => c.me ? ['seller_id=?', [c.me.id]] : null, editable: list('status seller_response responded_at')
  },
  commissions: {
    cols: list('id seller_id seller_name period_type period_label period_start period_end due_date revenue rate amount_due amount_paid status note paid_at wa_sent_at bill_token created_at'),
    read: OWN_OR_ADMIN(), insert: ADMIN, update: ADMIN, remove: ADMIN
  },
  promotions: {
    cols: list('id product_id seller_id seller_name product_name plan_id plan_label duration_days price status starts_at ends_at admin_note created_at'),
    read: OWN_OR_ADMIN(), update: ADMIN, editable: list('status starts_at ends_at admin_note')
  },
  seller_reports: { cols: list('id seller_id seller_name reporter_name reporter_phone reason status created_at'), read: ADMIN, update: ADMIN, editable: ['status'] },
  messages: {
    cols: list('id sender_id sender_name sender_role receiver_id receiver_role content is_general is_plain read_by created_at'),
    read: c => c.admin ? ['1', []] : c.me ? ["(is_general=1 OR (sender_role='seller' AND sender_id=?) OR (receiver_role='seller' AND receiver_id=?))", [c.me.id, c.me.id]] : null,
    insert: c => (c.admin || c.activeId) ? ['1', []] : null
  },
  seller_connections: { cols: list('id seller_a_id seller_a_name seller_b_id seller_b_name message_count last_contact'), read: c => c.admin ? ['1', []] : c.me ? ['(seller_a_id=? OR seller_b_id=?)', [c.me.id, c.me.id]] : null },
  notifications: {
    cols: list('id recipient_type recipient_id type title body related_id is_read created_at'),
    read: c => ownNotif(c), update: c => ownNotif(c), editable: ['is_read']
  },
  seller_verifications: { cols: list('id user_id id_type id_doc_path selfie_path status admin_note submitted_at reviewed_at'), read: OWN_OR_ADMIN('user_id') },
  wa_messages: { cols: list('id seller_id order_id buyer_phone buyer_name peer direction kind template body wa_id status error created_at'), read: OWN_OR_ADMIN() }
};
function ownNotif(c) {
  const parts = [], p = [];
  if (c.me) { parts.push("(recipient_type='seller' AND recipient_id=?)"); p.push(c.me.id); }
  if (c.admin) parts.push("recipient_type='admin'");
  return parts.length ? [`(${parts.join(' OR ')})`, p] : null;
}
const BOOL = new Set(list('shop_open is_blocked verified wa_notifications available track_stock show_stock wa_opt_in active is_general is_plain is_read'));
const JSONC = new Set(list('options item_options read_by wa_templates shop_style ticket_style'));
const toDb = (k, v) => v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : (v !== null && typeof v === 'object') || (JSONC.has(k) && v !== null) ? JSON.stringify(v) : v;
function fromDb(row) {
  for (const k in row) {
    if (BOOL.has(k) && row[k] !== null) row[k] = !!row[k];
    if (JSONC.has(k) && row[k] !== null) { try { row[k] = JSON.parse(row[k]); } catch (e) { row[k] = null; } }
  }
  return row;
}

/* ── Filtres ── */
const OPS = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
function cond(t, col, op, val, p) {
  need(t.cols.includes(col), 'Filtre non autorisé.');
  if (op === 'in') {
    need(Array.isArray(val) && val.length <= 500, 'Liste invalide.');
    if (!val.length) return '0';
    p.push(JSON.stringify(val.map(v => toDb(col, v))));
    return `${col} IN (SELECT value FROM json_each(?))`;
  }
  if (val === null) return `${col} IS ${op === 'neq' ? 'NOT ' : ''}NULL`;
  need(OPS[op], 'Filtre non autorisé.');
  if (val === 'true' || val === 'false') { if (BOOL.has(col)) val = val === 'true'; }
  p.push(toDb(col, val));
  return `${col} ${OPS[op]} ?`;
}
// forme « and(a.eq.1,b.eq.x),and(...) » utilisée par la messagerie
function orFilter(t, expr, p) {
  const groups = [...String(expr).matchAll(/and\(([^()]*)\)/g)].map(m => m[1]);
  need(groups.length && groups.length <= 6, 'Filtre non autorisé.');
  return '(' + groups.map(g => '(' + g.split(',').map(x => { const [col, op, ...v] = x.split('.'); return cond(t, col, op, v.join('.'), p); }).join(' AND ') + ')').join(' OR ') + ')';
}
function where(t, rule, spec) {
  const p = [...rule[1]], w = ['(' + rule[0] + ')'];
  for (const [col, op, val] of spec.filters || []) w.push(cond(t, col, op, val, p));
  if (spec.or) w.push(orFilter(t, spec.or, p));
  return [w.join(' AND '), p];
}
const columns = (t, sel) => {
  if (!sel || sel === '*') return t.cols;
  const asked = String(sel).split(',').map(s => s.trim());
  need(asked.every(c => t.cols.includes(c)), 'Colonne non autorisée.');
  return asked;
};

/* ── Contrôle des valeurs ── */
function checkRow(table, v) {
  const len = (k, max, label) => { if (v[k] != null) need(String(v[k]).length <= max, label); };
  const num = (k, max, label) => { if (v[k] !== undefined) need(typeof v[k] !== 'boolean' && v[k] !== null && v[k] !== '' && Number(v[k]) >= 0 && Number(v[k]) <= max, label); };
  const image = k => { if (v[k]) need(String(v[k]).length <= 1800000 && !/["'<>\s]/.test(v[k]) && /^(data:image\/(png|jpe?g|webp|gif);base64,|https:\/\/)/i.test(v[k]), 'Photo invalide ou trop lourde (1,3 Mo maximum).'); };
  if (table === 'products') {
    if (v.name !== undefined) need(str(v.name) && String(v.name).length <= 150, 'Nom de produit invalide.');
    len('description', 2000, 'Description trop longue.'); len('emoji', 16, 'Emoji invalide.'); len('category', 60, 'Catégorie invalide.');
    num('price', 1e8, 'Prix invalide.'); num('stock', 1e6, 'Stock invalide.'); image('photo_url');
    if (v.options !== undefined) checkOptions(v.options);
  }
  if (table === 'users') {
    if (v.name !== undefined) need(str(v.name) && String(v.name).length <= 80, 'Nom de boutique invalide.');
    if (v.first_name !== undefined) need(str(v.first_name) && String(v.first_name).length <= 60, 'Prénom invalide.');
    len('last_name', 60, 'Nom trop long.'); len('bio', 1000, 'Description trop longue.'); len('phone', 30, 'Téléphone invalide.'); len('filiere', 60, 'Filière invalide.');
  }
  if (table === 'returns') len('seller_response', 1000, 'Réponse trop longue.');
  if (table === 'orders' && v.status !== undefined) need(['new', 'done', 'cancel'].includes(v.status), 'Statut invalide.');
}

function checkOptions(list) {
  need(Array.isArray(list) && list.length <= 8 && JSON.stringify(list).length <= 20000, 'Options invalides (8 maximum).');
  for (const g of list) {
    need(g && str(g.name) && String(g.name).length <= 60 && ['single', 'multi'].includes(g.type) && Array.isArray(g.choices) && g.choices.length >= 1 && g.choices.length <= 30, 'Option invalide.');
    for (const c of g.choices) need(c && str(c.label) && String(c.label).length <= 60 && typeof c.price === 'number' && c.price >= 0 && c.price <= 1e7, 'Choix d\'option invalide.');
  }
}
/* Choix du client vérifiés contre le produit : le prix vient toujours de la base, jamais du navigateur */
function chosenOptions(product, asked) {
  let groups = [];
  try { groups = JSON.parse(product.options || '[]'); } catch (e) {}
  need(asked === undefined || (Array.isArray(asked) && asked.length <= 60), 'Options invalides.');
  const out = [], seen = new Set();
  for (const o of asked || []) {
    const g = groups.find(x => x.name === (o && o.g)), c = g && g.choices.find(x => x.label === o.l);
    need(c, `Option indisponible pour « ${product.name} ». Actualise la page.`);
    const key = g.name + '=' + c.label;
    need(!seen.has(key) && (g.type === 'multi' || !out.some(x => x.g === g.name)), 'Options invalides.');
    seen.add(key); out.push({ g: g.name, l: c.label, p: c.price });
  }
  const missing = groups.find(g => g.required && !out.some(x => x.g === g.name));
  need(!missing, `Choisis « ${missing && missing.name} » pour « ${product.name} ».`);
  return out;
}

/* ── Requêtes génériques ── */
async function query(ctx, spec) {
  const db = ctx.db, table = spec.table;
  need(Object.hasOwn(T, table), 'Table inconnue.');
  const t = T[table], from = t.from ? `${t.from} AS ${table}` : table, action = spec.action || 'select';
  if (action === 'select') {
    const rule = t.read(ctx);
    if (!rule) return { data: spec.head ? null : [], count: 0 };
    const [w, p] = where(t, rule, spec);
    if (spec.head) return { data: null, count: (await one(db, `SELECT count(*) n FROM ${from} WHERE ${w}`, ...p)).n };
    const order = (spec.order || []).map(([c, asc]) => { need(t.cols.includes(c), 'Tri non autorisé.'); return `${c} ${asc ? 'ASC' : 'DESC'}`; });
    const lim = Math.max(1, Math.min(5000, parseInt(spec.limit, 10) || 1000));
    const rows = await all(db, `SELECT ${columns(t, spec.select).join(',')} FROM ${from} WHERE ${w}${order.length ? ' ORDER BY ' + order.join(',') : ''} LIMIT ${lim}`, ...p);
    return { data: rows.map(fromDb) };
  }

  const verb = { insert: 'insert', upsert: 'insert', update: 'update', delete: 'remove' }[action];
  need(verb && t[verb], 'Action non autorisée.', 403);
  const rule = t[verb](ctx);
  need(rule, ctx.account ? 'Accès refusé.' : 'Connecte-toi d\'abord.', ctx.account ? 403 : 401);

  if (verb === 'insert') {
    const out = [];
    const input = Array.isArray(spec.values) ? spec.values : [spec.values];
    need(input.length && input.length <= 100 && input.every(x => x && typeof x === 'object'), 'Données invalides.');
    for (const raw of input) {
      let v = Object.fromEntries(Object.entries(raw).filter(([k]) => t.cols.includes(k) && k !== 'id' && k !== 'created_at' && raw[k] !== undefined));
      if (table === 'products') v = await newProduct(ctx, v);
      if (table === 'messages') v = await newMessage(ctx, v);
      checkRow(table, v);
      const keys = Object.keys(v);
      need(keys.length, 'Données invalides.');
      const upsert = action === 'upsert' ? (table === 'settings' ? ' ON CONFLICT(key) DO UPDATE SET value=excluded.value' : ' ON CONFLICT DO NOTHING') : '';
      const row = await one(db, `INSERT INTO ${table} (${keys}) VALUES (${keys.map(() => '?')})${upsert} RETURNING ${t.cols}`, ...keys.map(k => toDb(k, v[k])));
      if (row) out.push(fromDb(row));
      if (table === 'messages' && row) await afterMessage(db, row);
    }
    return { data: out };
  }

  const [w, p] = where(t, rule, spec);
  need((spec.filters || []).length || table === 'notifications', 'Filtre obligatoire.');
  if (verb === 'remove') return { data: (await all(db, `DELETE FROM ${table} WHERE ${w} RETURNING ${t.cols}`, ...p)).map(fromDb) };

  const editable = t.editable || t.cols.filter(c => c !== 'id' && c !== 'created_at');
  const v = Object.fromEntries(Object.entries(spec.values || {}).filter(([k, x]) => editable.includes(k) && x !== undefined));
  const keys = Object.keys(v);
  need(keys.length, 'Aucune modification autorisée.');
  checkRow(table, v);
  const before = await all(db, `SELECT * FROM ${table} WHERE ${w}`, ...p);
  if (!before.length) return { data: [] };
  const ids = JSON.stringify(before.map(r => r.id !== undefined ? r.id : r.key)), pk = table === 'settings' ? 'key' : 'id';
  const stmts = [];
  if (table === 'orders' && v.status) {
    need(v.status === 'cancel' || before.every(r => r.status !== 'cancel'), 'Une commande annulée ne peut plus être modifiée.');
    if (v.status === 'cancel') stmts.push(q(db, `UPDATE products SET stock = stock + (SELECT sum(qty) FROM orders o WHERE o.product_id=products.id AND o.status<>'cancel' AND o.id IN (SELECT value FROM json_each(?))) WHERE track_stock=1 AND id IN (SELECT product_id FROM orders WHERE status<>'cancel' AND id IN (SELECT value FROM json_each(?)))`, ids, ids));
  }
  stmts.push(q(db, `UPDATE ${table} SET ${keys.map(k => k + '=?')} WHERE ${pk} IN (SELECT value FROM json_each(?)) RETURNING ${t.cols}`, ...keys.map(k => toDb(k, v[k])), ids));
  if (table === 'users' && v.name !== undefined) stmts.push(q(db, 'UPDATE products SET seller_name=? WHERE seller_id IN (SELECT value FROM json_each(?))', v.name, ids));
  if (table === 'orders' && v.status) for (const r of before) if (r.status !== v.status) stmts.push(notify(db, 'seller', r.seller_id, 'order_status', 'Commande mise à jour', `Commande #${r.id} → ${v.status}`, r.id));
  if (table === 'promotions' && v.status) for (const r of before) if (r.status !== v.status) stmts.push(notify(db, 'seller', r.seller_id, 'promotion_status', v.status === 'active' ? 'Sponsoring approuvé' : v.status === 'rejected' ? 'Sponsoring refusé' : 'Sponsoring mis à jour', r.product_name, r.id));
  const res = await db.batch(stmts);
  const updated = res[stmts.findIndex((_, i) => i === (table === 'orders' && v.status === 'cancel' ? 1 : 0))].results;
  return { data: updated.map(fromDb) };
}

async function newProduct(ctx, v) {
  const db = ctx.db;
  need(Number(v.seller_id) === ctx.activeId, 'Accès refusé.', 403);
  if (!ctx.me.verified) {
    const max = await setting(db, 'verif_max_products', 5, 1, 1000);
    const { n } = await one(db, 'SELECT count(*) n FROM products WHERE seller_id=?', ctx.activeId);
    need(n < max, `Compte non vérifié : ${max} produits maximum. Fais vérifier ton compte pour en ajouter davantage.`);
  }
  need(v.name !== undefined && v.price !== undefined, 'Nom et prix obligatoires.');
  return { ...v, seller_name: ctx.me.name, rating: 0, votes: 0 };
}
async function newMessage(ctx, v) {
  need(str(v.content) && String(v.content).length <= 4000, 'Message invalide.');
  const who = ctx.admin ? { sender_role: 'admin', sender_id: ctx.admin.id, sender_name: ctx.admin.name }
                        : { sender_role: 'seller', sender_id: ctx.me.id, sender_name: ctx.me.name };
  const m = { content: String(v.content), ...who, is_plain: true, read_by: [], is_general: !!v.is_general, receiver_id: null, receiver_role: null };
  if (m.is_general) return m;
  if (v.receiver_role === 'admin' && who.sender_role === 'seller') { m.receiver_role = 'admin'; return m; }
  need(v.receiver_role === 'seller' && await one(ctx.db, 'SELECT 1 x FROM users WHERE id=?', v.receiver_id), 'Destinataire invalide.');
  m.receiver_role = 'seller'; m.receiver_id = v.receiver_id;
  return m;
}
async function afterMessage(db, m) {
  if (m.is_general || m.sender_role !== 'seller' || m.receiver_role !== 'seller' || m.sender_id === m.receiver_id) return;
  const a = Math.min(m.sender_id, m.receiver_id), b = Math.max(m.sender_id, m.receiver_id);
  const name = async id => ((await one(db, 'SELECT name FROM users WHERE id=?', id)) || {}).name || '?';
  await run(db, `INSERT INTO seller_connections (seller_a_id,seller_a_name,seller_b_id,seller_b_name) VALUES (?,?,?,?) ON CONFLICT(seller_a_id,seller_b_id) DO UPDATE SET message_count=message_count+1, last_contact=${NOW}`, a, await name(a), b, await name(b));
}

/* ── Fonctions ── */
async function placeOrder(ctx, a, ip) {
  const db = ctx.db, name = str(a.p_buyer_name), phone = str(a.p_buyer_phone), type = a.p_delivery_type || 'campus';
  let addr = str(a.p_delivery_address) || null;
  const lat = a.p_lat == null ? null : Number(a.p_lat), lng = a.p_lng == null ? null : Number(a.p_lng), geo = lat !== null && lng !== null;
  await limit(db, 'order:' + ip, 20, 10);
  need(name.length >= 2 && name.length <= 100, 'Nom invalide.');
  need(digits(phone).length >= 7 && phone.length <= 30, 'Numéro de téléphone invalide.');
  need(str(a.p_notes).length <= 500, 'Instructions trop longues.');
  need(['campus', 'external'].includes(type), 'Type de livraison invalide.');
  const d = String(a.p_delivery_date || '');
  need(/^\d{4}-\d\d-\d\d$/.test(d) && d >= nowIso(-864e5).slice(0, 10) && d <= nowIso(90 * 864e5).slice(0, 10), 'Date de livraison invalide.');
  need(/^[0-2]\d:[0-5]\d$/.test(a.p_delivery_time || ''), 'Heure de livraison invalide.');
  need((lat === null) === (lng === null), 'Position GPS incomplète.');
  if (geo) need(Math.abs(lat) <= 90 && Math.abs(lng) <= 180, 'Position GPS invalide.');
  if (type === 'external') { need(addr || geo, 'Indique une adresse ou place un repère sur la carte.'); addr = addr || 'Position choisie sur la carte'; need(addr.length <= 300, 'Adresse trop longue.'); }
  if (type === 'campus') need(str(a.p_buyer_classe) && String(a.p_buyer_classe).length <= 60 && await one(db, 'SELECT 1 x FROM filieres WHERE slug=?', a.p_buyer_filiere || ''), 'Classe / filière invalide.');
  need(Array.isArray(a.p_items) && a.p_items.length >= 1 && a.p_items.length <= 30, 'Panier invalide.');
  const recent = await one(db, 'SELECT count(DISTINCT order_group) n FROM orders WHERE buyer_phone=? AND created_at>?', phone, nowIso(-600000));
  need(recent.n < 6, 'Trop de commandes en peu de temps. Réessaie dans quelques minutes.');
  const items = new Map();
  for (const it of a.p_items) {
    const id = Number(it && it.product_id), opts = it && it.opts;
    const key = id + '|' + JSON.stringify((Array.isArray(opts) ? opts : []).map(o => [o && o.g, o && o.l]).sort());
    const x = items.get(key) || { id, opts, qty: 0, note: '' };
    x.qty += Number(it && it.qty); x.note = str(it && it.note).slice(0, 300) || x.note; items.set(key, x);
  }
  const group = 'og_' + random(16), lines = [], stmts = [], wanted = new Map();
  for (const it of items.values()) {
    const id = it.id;
    need(Number.isInteger(it.qty) && it.qty >= 1 && it.qty <= 100, 'Quantité invalide.');
    const p = await one(db, 'SELECT p.*, u.name shop, u.shop_open so, u.is_blocked bl FROM products p JOIN users u ON u.id=p.seller_id WHERE p.id=?', id);
    need(p && p.available && !p.bl, 'Produit indisponible.');
    need(p.so, `La boutique « ${p.shop} » est fermée.`);
    need(!(await sellerExpired(db, p.seller_id)), 'Ce vendeur est temporairement indisponible.');
    const chosen = chosenOptions(p, it.opts), unit = p.price + chosen.reduce((t, o) => t + o.p, 0);
    if (p.track_stock) {
      wanted.set(id, (wanted.get(id) || 0) + it.qty);
      need(p.stock >= wanted.get(id), `Stock insuffisant pour « ${p.name} » (reste ${p.stock}).`);
      stmts.push(q(db, 'UPDATE products SET stock=stock-? WHERE id=?', it.qty, id));   // CHECK (stock>=0) annule tout le panier
    }
    const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const c = [...crypto.getRandomValues(new Uint8Array(8))].map(b => A[b % A.length]).join('');
    lines.push({ seller_id: p.seller_id, seller_name: p.shop, product_id: id, product_name: p.name, buyer_name: name, buyer_phone: phone, qty: it.qty, total: unit * it.qty, unit_price: unit, item_options: JSON.stringify(chosen),
      notes: str(a.p_notes) || null, item_note: it.note || null, delivery_date: d, delivery_time: a.p_delivery_time, delivery_type: type,
      delivery_address: type === 'external' ? addr : null, buyer_classe: type === 'campus' ? str(a.p_buyer_classe) : null, buyer_filiere: type === 'campus' ? a.p_buyer_filiere : null,
      order_group: group, delivery_lat: type === 'external' ? lat : null, delivery_lng: type === 'external' ? lng : null,
      delivery_place_name: type === 'external' && a.p_place_name ? String(a.p_place_name).slice(0, 120) : null,
      receipt_code: `NM-${c.slice(0, 4)}-${c.slice(4)}`, wa_opt_in: a.p_wa_opt_in ? 1 : 0 });
  }
  const first = stmts.length;
  for (const l of lines) stmts.push(q(db, `INSERT INTO orders (${Object.keys(l)}) VALUES (${Object.keys(l).map(() => '?')}) RETURNING *`, ...Object.values(l)));
  let res;
  try { res = await db.batch(stmts); } catch (e) { if (/CHECK constraint/i.test(e.message)) throw new Fail('Stock insuffisant. Actualise la page.'); throw e; }
  const orders = res.slice(first).map(r => r.results[0]);
  await db.batch(orders.map(o => notify(db, 'seller', o.seller_id, 'order_new', 'Nouvelle commande', `${o.buyer_name} a commandé ${o.product_name}`, o.id)));
  ctx.later(notifySellers(ctx.env, ctx.origin, orders));
  return { order_group: group, orders: orders.map(o => ({ ...fromDb(o), item_note: o.item_note || '' })), grand_total: orders.reduce((s, o) => s + o.total, 0) };
}

const needAdmin = c => need(c.admin, 'Accès refusé.', 403);
const needMe = c => need(c.me, 'Connecte-toi d\'abord.', 401);
async function createAccount(db, email, password, minLength = 8) {
  email = str(email).toLowerCase();
  need(/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email) && email.length <= 120, 'Adresse email invalide.');
  need(typeof password === 'string' && password.length >= minLength && password.length <= 200, `Mot de passe trop faible (${minLength} caractères minimum).`);
  need(!(await one(db, 'SELECT 1 x FROM accounts WHERE email=?', email)), 'Cet email est déjà utilisé.');
  const id = crypto.randomUUID(), salt = random(16);
  await run(db, 'INSERT INTO accounts (id,email,password_hash,password_salt) VALUES (?,?,?,?)', id, email, await hashPassword(password, salt), salt);
  return { id, email };
}
async function setPassword(db, accountId, password) {
  const salt = random(16);
  await run(db, 'UPDATE accounts SET password_hash=?, password_salt=? WHERE id=?', await hashPassword(password, salt), salt, accountId);
}
const newDeadline = async db => nowIso((await setting(db, 'verif_trial_days', 3, 1, 30)) * 864e5);
const design = v => { if (v == null) return null; const s = JSON.stringify(v); need(s.length <= 5000, 'Style trop volumineux.'); return s; };

const RPC = {
  fn_place_order: placeOrder,
  async fn_ensure_profile(c) { return c.me ? c.me.id : null; },
  async fn_active_promoted_product_ids(c) {
    return (await all(c.db, "SELECT product_id FROM promotions WHERE status='active' AND (ends_at IS NULL OR ends_at>?)", nowIso())).map(r => r.product_id);
  },
  async fn_add_review(c, a, ip) {
    const db = c.db, name = str(a.p_name), text = str(a.p_text), rating = Number(a.p_rating);
    await limit(db, 'review:' + ip, 10, 60);
    need(name.length >= 2 && name.length <= 60, 'Nom invalide.');
    need(text.length >= 1 && text.length <= 1000, 'Avis invalide.');
    need(Number.isInteger(rating) && rating >= 1 && rating <= 5, 'Note invalide.');
    const p = await one(db, 'SELECT * FROM products WHERE id=? AND available=1', a.p_product_id);
    need(p, 'Produit introuvable.');
    need(!(await one(db, 'SELECT 1 x FROM reviews WHERE product_id=? AND lower(reviewer_name)=lower(?) AND created_at>?', p.id, name, nowIso(-864e5))), 'Tu as déjà donné ton avis sur ce produit.');
    await db.batch([
      q(db, 'INSERT INTO reviews (seller_id,product_id,product_name,seller_name,reviewer_name,rating,text) VALUES (?,?,?,?,?,?,?)', p.seller_id, p.id, p.name, p.seller_name, name, rating, text),
      q(db, 'UPDATE products SET rating=(SELECT round(avg(rating),1) FROM reviews WHERE product_id=?1), votes=(SELECT count(*) FROM reviews WHERE product_id=?1) WHERE id=?1', p.id),
      notify(db, 'seller', p.seller_id, 'review_new', 'Nouvel avis reçu', `${name} — ${rating}★`, p.id)
    ]);
    return { ok: true };
  },
  async fn_create_return_by_code(c, a, ip) {
    const db = c.db, reason = str(a.p_reason);
    let raw = str(a.p_code).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (raw.startsWith('NM')) raw = raw.slice(2);
    const no = error => ({ ok: false, error });
    if (reason.length < 5 || reason.length > 1000) return no('Motif invalide (5 à 1000 caractères).');
    if (raw.length !== 8) return no('Code de reçu invalide (format NM-XXXX-XXXX).');
    await limit(db, 'return:' + ip, 15, 10);
    const o = await one(db, 'SELECT * FROM orders WHERE receipt_code=?', `NM-${raw.slice(0, 4)}-${raw.slice(4)}`);
    if (!o) return no('Code de reçu introuvable.');
    if (o.status === 'cancel') return no('Cette commande a été annulée.');
    if (await one(db, "SELECT 1 x FROM returns WHERE order_id=? AND status='pending'", o.id)) return no('Une demande est déjà en cours pour cette commande.');
    await db.batch([
      q(db, 'INSERT INTO returns (order_id,seller_id,buyer_name,buyer_phone,product_name,reason) VALUES (?,?,?,?,?,?)', o.id, o.seller_id, o.buyer_name, o.buyer_phone, o.product_name, reason),
      notify(db, 'seller', o.seller_id, 'return_new', 'Nouveau retour / litige', `${o.buyer_name} — ${o.product_name}`, o.id)
    ]);
    return { ok: true, product_name: o.product_name };
  },
  async fn_report_seller(c, a, ip) {
    const db = c.db, reason = str(a.p_reason), name = str(a.p_name), phone = str(a.p_phone);
    await limit(db, 'report:' + ip, 5, 60);
    need(reason.length >= 5 && reason.length <= 1000, 'Motif invalide (5 à 1000 caractères).');
    need(name.length <= 80 && phone.length <= 30, 'Nom ou téléphone trop long.');
    const s = await one(db, 'SELECT id,name FROM users WHERE id=?', a.p_seller_id);
    need(s, 'Vendeur introuvable.');
    if (phone) need(!(await one(db, 'SELECT 1 x FROM seller_reports WHERE seller_id=? AND reporter_phone=? AND created_at>?', s.id, phone, nowIso(-864e5))), 'Tu as déjà signalé ce vendeur récemment.');
    await db.batch([
      q(db, 'INSERT INTO seller_reports (seller_id,seller_name,reporter_name,reporter_phone,reason) VALUES (?,?,?,?,?)', s.id, s.name, name || null, phone || null, reason),
      notify(db, 'admin', null, 'seller_report', 'Signalement vendeur', `${s.name} — ${reason.slice(0, 80)}`, s.id)
    ]);
    return { ok: true };
  },
  async fn_request_promotion(c, a) {
    need(c.activeId, 'Connexion requise.', 401);
    const db = c.db;
    const p = await one(db, 'SELECT * FROM products WHERE id=? AND seller_id=?', a.p_product_id, c.activeId);
    need(p, 'Produit introuvable.');
    const plan = await one(db, 'SELECT * FROM promo_plans WHERE id=? AND active=1', a.p_plan_id);
    need(plan, 'Formule indisponible.');
    need(!(await one(db, "SELECT 1 x FROM promotions WHERE product_id=? AND status='pending'", p.id)), 'Une demande est déjà en attente pour ce produit.');
    const row = await one(db, 'INSERT INTO promotions (product_id,seller_id,seller_name,product_name,plan_id,plan_label,duration_days,price) VALUES (?,?,?,?,?,?,?,?) RETURNING *', p.id, c.activeId, c.me.name, p.name, plan.id, plan.label, plan.duration_days, plan.price);
    await notify(db, 'admin', null, 'promotion_new', 'Nouvelle demande de sponsoring', `${c.me.name} — ${p.name} (${plan.label})`, row.id).run();
    return row;
  },
  async fn_submit_verification(c, a) {
    needMe(c);
    const db = c.db, no = error => ({ ok: false, error }), paths = [String(a.p_id_path), String(a.p_selfie_path)];
    if (c.me.verified) return no('Ton compte est déjà vérifié.');
    if (!['cni', 'passeport', 'carte_etudiant', 'permis'].includes(a.p_id_type)) return no('Type de pièce invalide.');
    if (paths[0] === paths[1]) return no('Fichiers invalides.');
    for (const p of paths) if (!(await one(db, 'SELECT 1 x FROM kyc_files WHERE path=? AND owner=?', p, c.account.id))) return no('Les images n\'ont pas été reçues. Réessaie.');
    if (await one(db, "SELECT 1 x FROM seller_verifications WHERE user_id=? AND status='pending'", c.me.id)) return no('Ton dossier est déjà en cours d\'examen.');
    await db.batch([
      q(db, 'INSERT INTO seller_verifications (user_id,id_type,id_doc_path,selfie_path) VALUES (?,?,?,?)', c.me.id, a.p_id_type, ...paths),
      q(db, `UPDATE users SET verification_status='pending', verif_submitted_at=${NOW} WHERE id=?`, c.me.id),
      notify(db, 'admin', null, 'verification', 'Nouveau dossier de vérification', c.me.name + ' a envoyé sa pièce d\'identité et son selfie.', c.me.id)
    ]);
    return { ok: true };
  },
  async admin_review_verification(c, a) {
    needAdmin(c);
    const db = c.db, r = await one(db, 'SELECT * FROM seller_verifications WHERE id=?', a.p_id), note = str(a.p_note).slice(0, 500) || null;
    need(r, 'Dossier introuvable.'); need(r.status === 'pending', 'Dossier déjà traité.'); need(a.p_approve || note, 'Indique le motif du refus.');
    const stmts = [q(db, `UPDATE seller_verifications SET status=?, admin_note=?, reviewed_at=${NOW}, reviewed_by=? WHERE id=?`, a.p_approve ? 'approved' : 'rejected', note, c.account.id, r.id)];
    if (a.p_approve) stmts.push(
      q(db, `UPDATE users SET verified=1, verified_at=${NOW}, verification_status='approved' WHERE id=?`, r.user_id),
      notify(db, 'seller', r.user_id, 'verification', 'Compte vérifié ✓', 'Ton compte est vérifié : la limite de produits est levée.', r.id));
    else stmts.push(
      q(db, "UPDATE users SET verification_status='rejected', verif_submitted_at=NULL, verif_deadline=? WHERE id=?", await newDeadline(db), r.user_id),
      notify(db, 'seller', r.user_id, 'verification', 'Vérification refusée', `Motif : ${note}. Tu peux renvoyer un dossier.`, r.id));
    await db.batch(stmts);
    return { ok: true, id_doc_path: r.id_doc_path, selfie_path: r.selfie_path };
  },
  async admin_revoke_verification(c, a) {
    needAdmin(c);
    const db = c.db;
    need(await one(db, 'SELECT 1 x FROM users WHERE id=?', a.p_user_id), 'Vendeur introuvable.');
    await db.batch([
      q(db, "UPDATE users SET verified=0, verified_at=NULL, verification_status='none', verif_submitted_at=NULL, verif_deadline=? WHERE id=?", await newDeadline(db), a.p_user_id),
      notify(db, 'seller', a.p_user_id, 'verification', 'Badge retiré', a.p_reason ? 'Motif : ' + String(a.p_reason).slice(0, 300) : 'Renvoie un dossier pour retrouver ton badge.', a.p_user_id)
    ]);
    return { ok: true };
  },
  async admin_set_block(c, a) {
    needAdmin(c);
    const db = c.db, u = await one(db, 'SELECT * FROM users WHERE id=?', a.p_user_id), on = a.p_block ? 1 : 0;
    need(u, 'Vendeur introuvable.');
    await db.batch([
      q(db, 'UPDATE users SET is_blocked=?, blocked_reason=? WHERE id=?', on, on ? str(a.p_reason).slice(0, 500) : null, u.id),
      q(db, 'UPDATE products SET available=? WHERE seller_id=?', on ? 0 : 1, u.id),
      q(db, 'UPDATE accounts SET banned=? WHERE id=?', on, u.auth_id),
      q(db, 'DELETE FROM sessions WHERE account_id=? AND ?=1', u.auth_id, on)
    ]);
    return { ok: true };
  },
  async admin_set_billing(c, a) {
    needAdmin(c); need(['monthly', 'weekly'].includes(a.p_period), 'Période invalide.');
    await run(c.db, 'UPDATE users SET billing_period=? WHERE id=?', a.p_period, a.p_user_id);
    return { ok: true };
  },
  async admin_delete_seller(c, a) {
    needAdmin(c);
    const u = await one(c.db, 'SELECT * FROM users WHERE id=?', a.p_user_id);
    need(u, 'Vendeur introuvable.');
    need(u.auth_id !== c.account.id, 'Impossible de supprimer ton propre compte.');
    await c.db.batch([q(c.db, 'DELETE FROM kyc_files WHERE owner=?', u.auth_id), q(c.db, 'DELETE FROM users WHERE id=?', u.id), q(c.db, 'DELETE FROM accounts WHERE id=?', u.auth_id)]);
    return { ok: true };
  },
  // Remplace « mot de passe oublié » par email : le Super Admin donne un mot de passe provisoire
  async admin_reset_password(c, a) {
    needAdmin(c);
    const u = await one(c.db, 'SELECT * FROM users WHERE id=?', a.p_user_id);
    need(u && u.auth_id, 'Vendeur introuvable.');
    need(!(await one(c.db, 'SELECT 1 x FROM admins WHERE auth_id=?', u.auth_id)), 'Compte administrateur : changement impossible ici.');
    const password = 'NM-' + random(6);
    await setPassword(c.db, u.auth_id, password);
    await run(c.db, 'DELETE FROM sessions WHERE account_id=?', u.auth_id);
    return { password };
  },
  async admin_list_admins(c) { needAdmin(c); return all(c.db, 'SELECT id,name,email,created_at, auth_id=? AS is_me FROM admins ORDER BY id', c.account.id).then(r => r.map(x => ({ ...x, is_me: !!x.is_me }))); },
  async admin_set_profile(c, a) {
    needAdmin(c); const name = str(a.p_name); need(name && name.length <= 60, 'Nom invalide.');
    await run(c.db, 'UPDATE admins SET name=? WHERE id=?', name, c.admin.id);
    return { ok: true };
  },
  async admin_save_admin(c, a) {
    needAdmin(c);
    const db = c.db, email = str(a.p_email).toLowerCase(), name = str(a.p_name) || 'Admin';
    let acc = await one(db, 'SELECT * FROM accounts WHERE email=?', email);
    if (acc) {
      need(acc.id !== c.account.id, 'C\'est déjà ton compte.');
      need(String(a.p_password || '').length >= 12, 'Mot de passe administrateur : 12 caractères minimum.');
      await setPassword(db, acc.id, a.p_password);
      await run(db, 'DELETE FROM sessions WHERE account_id=?', acc.id);
    } else acc = await createAccount(db, email, a.p_password, 12);
    await run(db, 'INSERT INTO admins (auth_id,email,name) VALUES (?,?,?) ON CONFLICT(email) DO UPDATE SET auth_id=excluded.auth_id, name=excluded.name', acc.id, email, name);
    if (a.p_replace) await run(db, 'DELETE FROM admins WHERE id=?', c.admin.id);
    return { ok: true };
  },
  async admin_remove_admin(c, a) {
    needAdmin(c); need(Number(a.p_id) !== c.admin.id, 'Tu ne peux pas te retirer toi-même.');
    await run(c.db, 'DELETE FROM admins WHERE id=?', a.p_id);
    return { ok: true };
  },
  // Facture consultable sans compte : le jeton aléatoire du lien sert de clé
  async fn_public_bill(c, a, ip) {
    await limit(c.db, 'bill:' + ip, 60, 10);
    const t = String(a.p_token || '');
    if (!/^[0-9a-f]{24}$/.test(t)) return null;
    return (await one(c.db, 'SELECT id ref, seller_name, period_label, revenue, rate, amount_due, amount_paid, due_date, created_at FROM commissions WHERE bill_token=?', t)) || null;
  },
  async fn_mark_bill_sent(c, a) { needAdmin(c); await run(c.db, `UPDATE commissions SET wa_sent_at=${NOW} WHERE id=?`, a.p_id); return { ok: true }; },
  async fn_set_wa_notifications(c, a) { needMe(c); await run(c.db, 'UPDATE users SET wa_notifications=? WHERE id=?', a.p_on ? 1 : 0, c.me.id); return { ok: true }; },
  async fn_set_wa_templates(c, a) { needMe(c); await run(c.db, 'UPDATE users SET wa_templates=? WHERE id=?', design(a.p_templates), c.me.id); return { ok: true }; },
  async fn_set_ticket_style(c, a) { needMe(c); await run(c.db, 'UPDATE users SET ticket_style=? WHERE id=?', design(a.p_style), c.me.id); return { ok: true }; },
  async fn_set_shop_style(c, a) {
    needMe(c);
    await run(c.db, 'UPDATE users SET shop_style=? WHERE id=?', design(a.p_style), c.me.id);
    for (const [flag, col, val] of [[a.p_set_logo, 'shop_logo', a.p_logo], [a.p_set_banner, 'shop_banner', a.p_banner]]) {
      if (!flag) continue;
      need(!val || (String(val).length <= 700000 && /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(val)), 'Image invalide ou trop lourde.');
      await run(c.db, `UPDATE users SET ${col}=? WHERE id=?`, val || null, c.me.id);
    }
    return { ok: true };
  }
};

/* ── Comptes ── */
async function newSession(db, acc) {
  const token = random(32);
  await db.batch([
    q(db, 'DELETE FROM sessions WHERE expires_at<?', nowIso()),
    q(db, 'INSERT INTO sessions (token_hash,account_id,expires_at) VALUES (?,?,?)', await sha256(token), acc.id, nowIso(30 * 864e5))
  ]);
  return { access_token: token, refresh_token: token, user: { id: acc.id, email: acc.email } };
}
const AUTH = {
  async signup(c, a, ip) {
    const db = c.db, m = a.data || {};
    const first = str(m.first_name).slice(0, 60), last = str(m.last_name).slice(0, 60);
    need(first, 'Prénom obligatoire.');
    await limit(db, 'signup:' + ip, 8, 60);
    const acc = await createAccount(db, a.email, a.password);
    await run(db, 'INSERT INTO users (auth_id,first_name,last_name,name,email,phone,filiere,verif_deadline) VALUES (?,?,?,?,?,?,?,?)', acc.id, first, last || null,
      first + (last ? ' ' + last[0].toUpperCase() + '.' : ''), acc.email, str(m.phone).slice(0, 30) || null, str(m.filiere).slice(0, 60) || null, await newDeadline(db));
    return { session: await newSession(db, acc) };
  },
  async login(c, a, ip) {
    const db = c.db, email = str(a.email).toLowerCase();
    await limit(db, 'login:' + ip, 30, 15);
    await limit(db, 'login:' + email, 10, 15);
    const acc = await one(db, 'SELECT * FROM accounts WHERE email=?', email);
    const hash = await hashPassword(String(a.password || ''), acc ? acc.password_salt : 'absent');
    need(acc && same(hash, acc.password_hash), 'Invalid login credentials', 400);
    need(!acc.banned, 'Ton compte est actuellement suspendu. Contacte l\'administrateur.', 403);
    return { session: await newSession(db, acc) };
  },
  async logout(c) { if (c.token) await run(c.db, 'DELETE FROM sessions WHERE token_hash=?', await sha256(c.token)); return {}; },
  async me(c) { need(c.account, 'Session expirée.', 401); return { user: c.account }; },
  async update(c, a) {
    need(c.account, 'Session expirée.', 401);
    const db = c.db;
    if (a.password !== undefined) {
      need(typeof a.password === 'string' && a.password.length >= (c.admin ? 12 : 8) && a.password.length <= 200, `Mot de passe trop faible (${c.admin ? 12 : 8} caractères minimum).`);
      await setPassword(db, c.account.id, a.password);
      await run(db, 'DELETE FROM sessions WHERE account_id=? AND token_hash<>?', c.account.id, await sha256(c.token));
    }
    if (a.email !== undefined) {
      const email = str(a.email).toLowerCase();
      need(/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email), 'Adresse email invalide.');
      need(!(await one(db, 'SELECT 1 x FROM accounts WHERE email=? AND id<>?', email, c.account.id)), 'Cet email est déjà utilisé.');
      await db.batch(['accounts SET email=?1 WHERE id=?2', 'users SET email=?1 WHERE auth_id=?2', 'admins SET email=?1 WHERE auth_id=?2'].map(s => q(db, 'UPDATE ' + s, email, c.account.id)));
    }
    return { user: c.account };
  },
  // Mot de passe oublié : réponse identique que le compte existe ou non
  async recover(c, a, ip) {
    need(mailReady(c.env), 'Envoi d\'email indisponible. Contacte l\'administrateur : il te donnera un mot de passe provisoire.');
    const db = c.db, email = str(a.email).toLowerCase();
    await limit(db, 'recover:' + ip, 5, 60);
    await limit(db, 'recover:' + email, 3, 60);
    const acc = await one(db, 'SELECT id,email FROM accounts WHERE email=? AND banned=0', email);
    if (!acc) return {};
    const token = random(32);
    await db.batch([
      q(db, 'DELETE FROM password_resets WHERE account_id=? OR expires_at<?', acc.id, nowIso()),
      q(db, 'INSERT INTO password_resets (token_hash,account_id,expires_at) VALUES (?,?,?)', await sha256(token), acc.id, nowIso(30 * 60000))
    ]);
    const u = await one(db, 'SELECT first_name FROM users WHERE auth_id=?', acc.id);
    // Le jeton est après « # » : il n'apparaît pas dans les journaux du serveur
    c.later(sendMail(c.env, 'reset', { to_email: acc.email, to_name: (u && u.first_name) || '', reset_link: c.origin + '/#reset=' + token }));
    return {};
  },
  async reset(c, a, ip) {
    const db = c.db, bad = 'Lien expiré ou déjà utilisé. Refais une demande.';
    await limit(db, 'reset:' + ip, 10, 60);
    need(/^[0-9a-f]{64}$/.test(a.token || ''), bad);
    const hash = await sha256(a.token);
    const r = await one(db, 'SELECT r.account_id, a.email, (SELECT 1 FROM admins d WHERE d.auth_id=a.id) admin FROM password_resets r JOIN accounts a ON a.id=r.account_id WHERE r.token_hash=? AND r.expires_at>? AND a.banned=0', hash, nowIso());
    need(r, bad);
    const min = r.admin ? 12 : 8;
    need(typeof a.password === 'string' && a.password.length >= min && a.password.length <= 200, `Mot de passe trop faible (${min} caractères minimum).`);
    // Suppression d'abord : un même lien ne peut servir qu'une fois, même en cas d'envois simultanés
    need(await one(db, 'DELETE FROM password_resets WHERE token_hash=? RETURNING account_id', hash), bad);
    await setPassword(db, r.account_id, a.password);
    await run(db, 'DELETE FROM sessions WHERE account_id=?', r.account_id);
    return { session: await newSession(db, { id: r.account_id, email: r.email }) };
  }
};

/* ── Pièces d'identité (privées) ── */
async function upload(ctx, path, request) {
  need(ctx.me, 'Connecte-toi d\'abord.', 401);
  need(new RegExp(`^${ctx.account.id}/\\d+-(piece|selfie)\\.jpg$`).test(path), 'Fichier invalide.', 403);
  const body = await request.arrayBuffer();
  const head = new Uint8Array(body.slice(0, 3));
  need(body.byteLength <= 1800000, 'Image trop lourde.');
  need(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff, 'Image JPEG attendue.');
  const { n } = await one(ctx.db, 'SELECT count(*) n FROM kyc_files WHERE owner=?', ctx.account.id);
  need(n < 12, 'Trop de fichiers envoyés. Contacte l\'administrateur.');
  await run(ctx.db, 'INSERT INTO kyc_files (path,owner,data) VALUES (?,?,?)', path, ctx.account.id, body);
  return {};
}
async function signedUrls(ctx, a) {
  need(ctx.account, 'Connecte-toi d\'abord.', 401);
  const out = [], exp = nowIso(Math.min(600, Number(a.expires) || 300) * 1000);
  await run(ctx.db, 'DELETE FROM file_links WHERE expires_at<?', nowIso());
  for (const path of (a.paths || []).slice(0, 50)) {
    if (!(await one(ctx.db, 'SELECT 1 x FROM kyc_files WHERE path=? AND (owner=? OR ?=1)', path, ctx.account.id, ctx.admin ? 1 : 0))) continue;
    const token = random(24);
    await run(ctx.db, 'INSERT INTO file_links (token,path,expires_at) VALUES (?,?,?)', token, path, exp);
    out.push({ path, signedUrl: '/api/file/' + token });
  }
  return out;
}

/* ── Point d'entrée /api/* ── */
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
export async function api(request, env, exec) {
  const url = new URL(request.url), [, , area, ...rest] = url.pathname.split('/');
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  try {
    if (area === 'file' && request.method === 'GET') {
      const f = await one(env.DB, 'SELECT k.data FROM file_links l JOIN kyc_files k ON k.path=l.path WHERE l.token=? AND l.expires_at>?', rest[0] || '', nowIso());
      need(f, 'Lien expiré.', 404);
      return new Response(new Uint8Array(f.data), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } });
    }
    need(request.method === 'POST', 'Méthode non autorisée.', 405);
    const origin = request.headers.get('origin');
    need(!origin || origin === url.origin, 'Origine refusée.', 403);
    const ctx = await context(env.DB, (request.headers.get('authorization') || '').replace(/^Bearer /, ''));
    // envoi d'emails après la réponse, pour ne pas faire attendre la personne
    Object.assign(ctx, { env, origin: url.origin, later: p => { const safe = p.catch(e => console.error(e)); if (exec) exec.waitUntil(safe); } });
    if (area === 'upload') return reply({ data: await upload(ctx, url.searchParams.get('path') || '', request) });
    need(Number(request.headers.get('content-length') || 0) <= 4000000, 'Données trop volumineuses.', 413);
    const a = await request.json();
    if (area === 'db') return reply(await query(ctx, a));
    if (area === 'rpc') { need(Object.hasOwn(RPC, rest[0]), 'Fonction inconnue.', 404); return reply({ data: await RPC[rest[0]](ctx, a || {}, ip) }); }
    if (area === 'auth') { need(Object.hasOwn(AUTH, rest[0]), 'Introuvable.', 404); return reply({ data: await AUTH[rest[0]](ctx, a || {}, ip) }); }
    if (area === 'files' && rest[0] === 'sign') return reply({ data: await signedUrls(ctx, a) });
    if (area === 'files' && rest[0] === 'remove') {
      need(ctx.admin, 'Accès refusé.', 403);
      for (const p of (a.paths || []).slice(0, 50)) await run(env.DB, 'DELETE FROM kyc_files WHERE path=?', p);
      return reply({ data: [] });
    }
    throw new Fail('Introuvable.', 404);
  } catch (e) {
    if (e instanceof Fail) return reply({ error: { message: e.message } }, e.status);
    console.error(e.stack || e);
    return reply({ error: { message: 'Erreur du serveur. Réessaie.' } }, 500);
  }
}

/* Lecture publique pour les pages SEO (même règles que pour un visiteur) */
export async function publicRest(db, path) {
  const [table, qs] = path.split('?'), spec = { table, filters: [], action: 'select' };
  for (const [k, v] of new URLSearchParams(qs)) {
    if (k === 'select') spec.select = v;
    else if (k === 'limit') spec.limit = v;
    else if (k === 'order') { const [c, d] = v.split('.'); spec.order = [[c, d !== 'desc']]; }
    else { const i = v.indexOf('.'), op = v.slice(0, i), x = v.slice(i + 1); spec.filters.push([k, op, op === 'in' ? x.slice(1, -1).split(',').map(Number) : x]); }
  }
  return (await query({ db, account: null, me: null, admin: null, activeId: null }, spec)).data;
}
