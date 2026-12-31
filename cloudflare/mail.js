// Emails via EmailJS, envoyés UNIQUEMENT par le serveur (la clé privée reste dans les secrets Cloudflare).
const SERVICE = 'service_ba2jyzr', PUBLIC_KEY = 'C6F_StHUlgq2eIluh';
const TEMPLATES = { reset: 'template_pjffqw3', notification: 'template_dwcyv7g' };
// Plafonds sur 30 jours (offre gratuite : 200). Les notifications s'arrêtent avant, pour garder de la place aux mots de passe.
const CAPS = { reset: 200, notification: 150 };

export const mailReady = env => !!env.EMAILJS_PRIVATE_KEY;

export async function sendMail(env, kind, params) {
  if (!mailReady(env)) return false;
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const { n } = await env.DB.prepare('SELECT count(*) n FROM mail_log WHERE at>?').bind(since).first();
  if (n >= CAPS[kind]) { console.warn('Quota email atteint', kind, n); return false; }
  await env.DB.prepare('INSERT INTO mail_log (kind) VALUES (?)').bind(kind).run();
  try {
    const r = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ service_id: SERVICE, template_id: TEMPLATES[kind], user_id: PUBLIC_KEY, accessToken: env.EMAILJS_PRIVATE_KEY, template_params: params })
    });
    if (!r.ok) console.error('EmailJS', r.status, (await r.text()).slice(0, 200));
    return r.ok;
  } catch (e) { console.error('EmailJS', e.message); return false; }
}

// Un email par vendeur pour une commande. EmailJS accepte une requête par seconde.
export async function notifySellers(env, origin, orders) {
  if (!mailReady(env)) return;
  const bySeller = new Map();
  for (const o of orders) bySeller.set(o.seller_id, [...(bySeller.get(o.seller_id) || []), o]);
  let first = true;
  for (const [id, list] of bySeller) {
    const seller = await env.DB.prepare('SELECT email FROM users WHERE id=?').bind(id).first();
    if (!seller || !seller.email) continue;
    if (!first) await new Promise(r => setTimeout(r, 1100));
    first = false;
    const o = list[0];
    const message = [
      ...list.map(l => `${l.qty} × ${l.product_name}`),
      `Total : ${list.reduce((t, l) => t + l.total, 0).toLocaleString('fr-FR')} FCFA`,
      `Client : ${String(o.buyer_name).slice(0, 40)}`,
      `Livraison : ${o.delivery_date.split('-').reverse().join('/')} à ${o.delivery_time}, ${o.delivery_type === 'campus' ? 'sur le campus' : 'hors campus'}`
    ].join('\n');
    await sendMail(env, 'notification', { to_email: seller.email, subject: 'Nouvelle commande sur N Market', title: 'Nouvelle commande', message, button_text: 'Voir la commande', button_link: origin + '/pages/admin.html' });
  }
}
