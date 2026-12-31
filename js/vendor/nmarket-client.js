/* N Market — client de l'API Cloudflare (D1).
   Toutes les données passent par /api/* (Worker + base D1). */
(function () {
  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };

  function createClient(opts) {
    const key = (opts && opts.auth && opts.auth.storageKey) || 'nm-user-auth';
    const KEY = 'cf:' + key;
    let memory = read(KEY);
    const current = () => read(KEY) || memory;
    const save = s => { memory = s; try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch (e) {} };

    async function call(path, body, raw) {
      const s = current(), headers = {};
      if (s) headers.Authorization = 'Bearer ' + s.access_token;
      if (!raw) headers['Content-Type'] = 'application/json';
      try {
        const r = await fetch('/api/' + path, { method: 'POST', headers, body: raw ? body : JSON.stringify(body || {}) });
        const j = await r.json();
        return r.ok ? { data: j.data === undefined ? null : j.data, count: j.count, error: null } : { data: null, count: null, error: j.error || { message: 'Erreur ' + r.status } };
      } catch (e) { return { data: null, count: null, error: { message: 'Connexion impossible. Vérifie ton réseau.' } }; }
    }

    class Query {
      constructor(table) { this.spec = { table, action: 'select', filters: [], order: [] }; this.mode = null; }
      select(cols, o) { this.spec.select = cols || '*'; if (o && o.head) this.spec.head = true; return this; }
      insert(values) { this.spec.action = 'insert'; this.spec.values = values; return this; }
      upsert(values) { this.spec.action = 'upsert'; this.spec.values = values; return this; }
      update(values) { this.spec.action = 'update'; this.spec.values = values; return this; }
      delete() { this.spec.action = 'delete'; return this; }
      or(expr) { this.spec.or = expr; return this; }
      order(col, o) { this.spec.order.push([col, !(o && o.ascending === false)]); return this; }
      limit(n) { this.spec.limit = n; return this; }
      single() { this.mode = 'single'; return this; }
      maybeSingle() { this.mode = 'maybe'; return this; }
      async run() {
        const r = await call('db', this.spec);
        if (r.error || !this.mode) return r;
        const rows = r.data || [];
        if (rows.length === 1) return { ...r, data: rows[0] };
        if (!rows.length && this.mode === 'maybe') return { ...r, data: null };
        return { data: null, error: { message: 'Élément introuvable.' } };
      }
      then(ok, ko) { return this.run().then(ok, ko); }
    }
    ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in'].forEach(op => { Query.prototype[op] = function (col, val) { this.spec.filters.push([col, op, val]); return this; }; });

    async function open(path, body) {
      const r = await call('auth/' + path, body);
      if (r.error) return { data: { session: null, user: null }, error: r.error };
      save(r.data.session);
      return { data: { session: r.data.session, user: r.data.session.user }, error: null };
    }
    let resetToken = null;
    const auth = {
      signUp: ({ email, password, options }) => open('signup', { email, password, data: options && options.data }),
      signInWithPassword: c => open('login', c),
      async getSession() { return { data: { session: current() || null }, error: null }; },
      async getUser() { const s = current(); return { data: { user: s ? s.user : null }, error: null }; },
      async setSession(tokens) {
        save({ access_token: tokens.access_token, refresh_token: tokens.access_token, user: {} });
        const r = await call('auth/me');
        if (r.error) { save(null); return { data: null, error: r.error }; }
        save({ access_token: tokens.access_token, refresh_token: tokens.access_token, user: r.data.user });
        return { data: { session: current() }, error: null };
      },
      async signOut() {
        const s = current();
        // le même jeton peut avoir été transmis à l'espace admin : dans ce cas on ne le révoque pas
        const shared = s && ['cf:nm-user-auth', 'cf:nm-admin-auth'].some(k => k !== KEY && (read(k) || {}).access_token === s.access_token);
        if (s && !shared) await call('auth/logout');
        save(null);
        return { error: null };
      },
      async updateUser(v) {
        if (resetToken && v.password !== undefined) {          // retour du lien reçu par email
          const r = await open('reset', { token: resetToken, password: v.password });
          if (!r.error) resetToken = null;
          return r;
        }
        const r = await call('auth/update', v); return { data: r.data, error: r.error };
      },
      async resetPasswordForEmail(email) { const r = await call('auth/recover', { email }); return { data: null, error: r.error }; },
      onAuthStateChange(cb) {
        const m = /^#reset=([0-9a-f]{64})$/.exec(location.hash || '');
        if (m) {
          resetToken = m[1];
          history.replaceState(null, '', location.pathname + location.search);
          setTimeout(() => cb('PASSWORD_RECOVERY'), 0);
        }
        return { data: { subscription: { unsubscribe() {} } } };
      }
    };

    const storage = {
      from() {
        return {
          upload: (path, blob) => call('upload?path=' + encodeURIComponent(path), blob, true),
          createSignedUrls: (paths, expires) => call('files/sign', { paths, expires }),
          remove: paths => call('files/remove', { paths })
        };
      }
    };

    // « Temps réel » : on regarde toutes les 6 s si quelque chose de nouveau est arrivé
    function channel() {
      const watches = [];
      let timer = null;
      const ch = {
        on(_type, filter, cb) { watches.push({ table: filter.table, cb, last: undefined }); return ch; },
        subscribe() {
          const tick = async () => {
            if (document.hidden || !current()) return;
            for (const w of watches) {
              const r = await call('db', { table: w.table, action: 'select', select: 'id', order: [['id', false]], limit: 1, filters: [] });
              if (r.error) continue;
              const top = r.data && r.data[0] ? r.data[0].id : 0;
              if (w.last !== undefined && top !== w.last) w.cb({});
              w.last = top;
            }
          };
          tick(); timer = setInterval(tick, 6000);
          return ch;
        },
        unsubscribe() { clearInterval(timer); }
      };
      return ch;
    }

    return {
      from: t => new Query(t),
      rpc: (name, args) => call('rpc/' + name, args),
      auth, storage, channel,
      removeChannel: c => c && c.unsubscribe()
    };
  }
  window.NMarket = { createClient };
})();
