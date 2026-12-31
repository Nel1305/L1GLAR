/* ═══════════════════════════════════════════════════
   N MARKET — superadmin.js
═══════════════════════════════════════════════════ */

let adminSession = null;

document.addEventListener('DOMContentLoaded', async () => {
  setTimeout(() => showLoader(false), 5000); // Safety
  // Session vérification serveur (table admins). Rien n'est lu depuis le stockage du navigateur.
  adminSession = await dbAdminLoadSession();
  if (adminSession) { showApp(); }
  else { location.replace('../index.html'); return; }   // pas de formulaire ici : connexion par la page de connexion normale
  document.getElementById('adminLogoutBtn').addEventListener('click', async () => { await clearSession(); window.location.replace('../index.html'); });
  document.getElementById('previewBtn').addEventListener('click', previewGen);
  document.getElementById('generateBtn').addEventListener('click', doGenerate);
  document.getElementById('savePaymentBtn').addEventListener('click', savePayment);
  document.getElementById('confirmBlockBtn').addEventListener('click', confirmBlock);
  document.getElementById('saveSettingsBtn').addEventListener('click', saveSettings);
  document.getElementById('accSaveNameBtn').addEventListener('click', accSaveName);
  document.getElementById('accSaveEmailBtn').addEventListener('click', accSaveEmail);
  document.getElementById('accSavePassBtn').addEventListener('click', accSavePass);
  document.getElementById('accAddAdminBtn').addEventListener('click', () => accSaveAdmin(false));
  document.getElementById('accTransferBtn').addEventListener('click', () => accSaveAdmin(true));
  document.getElementById('markAllReadBtn').addEventListener('click', markAllNotificationsRead);
  document.getElementById('commStatusFilter').addEventListener('change', renderCommissions);
  document.getElementById('sellerStatusFilter').addEventListener('change', renderSellers);
  document.getElementById('allOrdersFilter').addEventListener('change', renderAllOrders);
  document.getElementById('addCatBtn').addEventListener('click', () => openCatModal());
  document.getElementById('saveCatBtn').addEventListener('click', saveCategory);
  document.getElementById('addFiliereBtn').addEventListener('click', () => openFiliereModal());
  document.getElementById('saveFiliereBtn').addEventListener('click', saveFiliere);
  document.getElementById('addPlanBtn').addEventListener('click', () => openPlanModal());
  document.getElementById('savePlanBtn').addEventListener('click', savePromoPlan);
  document.getElementById('planActive').addEventListener('click', function(){ this.classList.toggle('on'); });
  document.getElementById('activatePromoBtn').addEventListener('click', () => respondPromo('active'));
  document.getElementById('rejectPromoBtn').addEventListener('click', () => respondPromo('rejected'));
  document.getElementById('addBannerBtn').addEventListener('click', () => openBannerModal());
  document.getElementById('saveBannerBtn').addEventListener('click', saveBanner);
  document.getElementById('bannerActive').addEventListener('click', function(){ this.classList.toggle('on'); });
  document.getElementById('bannerImageFile').addEventListener('change', function() {
    const file = this.files[0];
    const preview = document.getElementById('bannerImgPreview');
    const previewImg = document.getElementById('bannerImgPreviewImg');
    if (file) {
      const reader = new FileReader();
      reader.onload = e => { previewImg.src = e.target.result; preview.style.display = ''; };
      reader.readAsDataURL(file);
    } else { preview.style.display = 'none'; }
  });
  document.getElementById('validateReportBtn').addEventListener('click', () => respondReport('validated'));
  document.getElementById('dismissReportBtn').addEventListener('click', () => respondReport('dismissed'));
  document.getElementById('deleteSellerBtn').addEventListener('click', deleteReportedSeller);
  document.getElementById('dashDate').textContent = new Date().toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const now=new Date(), fd=new Date(now.getFullYear(),now.getMonth(),1), ld=new Date(now.getFullYear(),now.getMonth()+1,0), dd=new Date(now.getFullYear(),now.getMonth()+1,7);
  document.getElementById('genStart').value=fd.toISOString().split('T')[0];
  document.getElementById('genEnd').value=ld.toISOString().split('T')[0];
  document.getElementById('genDue').value=dd.toISOString().split('T')[0];
});

function showApp() {
    document.getElementById('appShell').style.display='';
  document.getElementById('adminName').textContent=adminSession.name||'Admin';
  showLoader(false);
  bindNav();
  loadCategories();
  loadFilieres();
  loadSettings().then(() => {
    document.getElementById('genRate').value = getCommissionRate();
  });
  renderDashboard();
  checkPendingPromos();
  checkPendingReports();
  refreshNotifDot();
  setInterval(() => { if (!document.hidden) refreshNotifDot(); }, 45000);
  NMCache.startAutoRefresh(() => goPage(currentPageName), 60000,
    () => ['dashboard','notifications','commissions','sellers','products','orders','returns','promo','reports'].includes(currentPageName));
}

async function checkPendingReports() {
  const reports = await dbGetSellerReports({ status: 'pending' });
  document.getElementById('reportsDot').style.display = reports.length ? '' : 'none';
}

async function checkPendingPromos() {
  const promos = await dbGetPromotions({ status: 'pending' });
  document.getElementById('promoDot').style.display = promos.length ? '' : 'none';
}

/* ── NOTIFICATIONS (centre de notifications in-app, admin) ── */
async function refreshNotifDot() {
  const count = await dbGetUnreadNotificationCount('admin', null);
  document.getElementById('notifDot').style.display = count > 0 ? '' : 'none';
  const pend = await dbAdminListVerifications('pending');
  document.getElementById('verifsDot').style.display = pend.length ? '' : 'none';
}
async function renderNotificationsPage() {
  showLoader(true);
  const notifs = await dbGetNotifications('admin', null);
  showLoader(false);
  const list = document.getElementById('notifList');
  list.innerHTML = notifs.map(n => `
    <div class="notif-item ${n.isRead?'':'unread'}" data-id="${n.id}">
      <div class="notif-ico">${notifIcon(n.type)}</div>
      <div class="notif-body"><div class="notif-title">${esc(n.title)}</div><div class="notif-text">${esc(n.body||'')}</div><div class="notif-time">${timeAgo(n.createdAt)}</div></div>
    </div>`).join('') || `<div class="table-empty">Aucune notification pour le moment.</div>`;
  list.querySelectorAll('.notif-item.unread').forEach(el => {
    el.addEventListener('click', async () => {
      await dbMarkNotificationRead(el.dataset.id);
      el.classList.remove('unread');
      refreshNotifDot();
    });
  });
}
async function markAllNotificationsRead() {
  await dbMarkAllNotificationsRead('admin', null);
  await renderNotificationsPage();
  await refreshNotifDot();
}

/* ── NAV ── */
function bindNav() {
  document.querySelectorAll('.nav-item[data-page]').forEach(btn => {
    btn.addEventListener('click', () => goPage(btn.dataset.page));
  });
}
let currentPageName = 'dashboard';
async function goPage(name) {
  currentPageName = name; NMCache.beginPage();
  document.querySelectorAll('.nav-item[data-page]').forEach(b=>b.classList.remove('active'));
  const b=document.querySelector(`.nav-item[data-page="${name}"]`); if(b) b.classList.add('active');
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.getElementById('page-'+name).classList.add('active');
  if (name==='dashboard')   await renderDashboard();
  if (name==='notifications') await renderNotificationsPage();
  if (name==='commissions') await renderCommissions();
  if (name==='billwa')      await renderBillWa();
  if (name==='verifs')      await renderVerifs();
  if (name==='sellers')     await renderSellers();
  if (name==='network')     await renderNetwork();
  if (name==='products')    await renderAllProducts();
  if (name==='catalog')     await renderCatalog();
  if (name==='filieres')    await renderFilieres();
  if (name==='orders')      await renderAllOrders();
  if (name==='returns')     await renderReturns();
  if (name==='promo')       await renderPromoPage();
  if (name==='banners')     await renderBannersPage();
  if (name==='reports')     await renderReportsPage();
  if (name==='settings')    document.getElementById('globalRate').value = getCommissionRate();
  if (name==='account')     await renderAccountPage();
  if (name==='whatsapp')    await mountWhatsApp(true);
  if (name==='chat' && !chatInited) {
    await initChat({ id: adminSession.id, name: adminSession.name||'Admin', firstName: 'Admin', isAdmin: true }, true);
  }
}

/* ── DASHBOARD ── */
async function renderDashboard() {
  showLoader(true);
  let users=[],products=[],orders=[],commissions=[];
  try {
    [users,products,orders,commissions] = await Promise.all([dbGetAllUsers(),dbGetProducts(),dbGetOrders(),dbGetCommissions()]);
  } catch(e) { showToast('Erreur','Impossible de charger les données.','var(--red)'); }
  showLoader(false);

  const revenue  = orders.filter(o=>o.status==='done').reduce((s,o)=>s+o.total,0);
  const totalDue = commissions.filter(c=>c.status!=='paid').reduce((s,c)=>s+(c.amount_due-c.amount_paid),0);
  const collected= commissions.reduce((s,c)=>s+c.amount_paid,0);
  const overdue  = commissions.filter(c=>c.status==='overdue').length;
  const blocked  = users.filter(u=>u.isBlocked).length;

  document.getElementById('dashStats').innerHTML = `
    <div class="stat-card c-white"><div class="stat-value">${users.length}</div><div class="stat-label">Vendeurs inscrits</div></div>
    <div class="stat-card c-green"><div class="stat-value">${revenue.toLocaleString()}</div><div class="stat-label">CA global (FCFA)</div></div>
    <div class="stat-card c-orange"><div class="stat-value">${totalDue.toLocaleString()}</div><div class="stat-label">Commissions dues</div></div>
    <div class="stat-card c-blue"><div class="stat-value">${collected.toLocaleString()}</div><div class="stat-label">Perçues (FCFA)</div></div>
    <div class="stat-card c-red"><div class="stat-value">${overdue}</div><div class="stat-label">Retards</div></div>
    <div class="stat-card c-red"><div class="stat-value">${blocked}</div><div class="stat-label">Comptes bloqués</div></div>
  `;

  const overdueC = commissions.filter(c=>c.status==='overdue');
  const alert = document.getElementById('alertSection');
  if (overdueC.length) {
    alert.style.display='';
    document.getElementById('alertList').innerHTML = overdueC.map(c=>`
      <div class="alert-row">
        <div><span class="alert-name">${esc(c.seller_name)}</span> <span style="color:var(--t3);font-size:.72rem">${esc(c.period_label)}</span></div>
        <div style="display:flex;align-items:center;gap:8px">
          <span class="alert-amount">${(c.amount_due-c.amount_paid).toLocaleString()} FCFA</span>
          <button class="btn-ghost" style="font-size:.72rem;padding:4px 10px" onclick="openPayment(${c.id})">Enregistrer paiement</button>
        </div>
      </div>`).join('');
  } else { alert.style.display='none'; }

  document.getElementById('recentOrders').innerHTML = orders.slice(0,5).map(o=>`
    <div class="mini-row">
      <div><div style="font-weight:500;font-size:.78rem">${esc(o.buyerName)}</div><div style="font-size:.68rem;color:var(--t3)">${esc(o.productName)}</div></div>
      <div style="display:flex;align-items:center;gap:8px">
        <span style="font-size:.78rem;font-weight:500">${o.total.toLocaleString()} FCFA</span>
        <span class="status-badge status-${o.status}" style="font-size:.65rem">${statusLabel(o.status)}</span>
      </div>
    </div>`).join('') || '<div style="color:var(--t3);font-size:.76rem;padding:12px 0">Aucune commande</div>';

  const pending = commissions.filter(c=>c.status!=='paid').slice(0,4);
  document.getElementById('recentCommissions').innerHTML = pending.map(c=>`
    <div class="mini-row">
      <div><div style="font-weight:500;font-size:.78rem">${esc(c.seller_name)}</div><div style="font-size:.68rem;color:var(--t3)">${esc(c.period_label)}</div></div>
      <div style="display:flex;align-items:center;gap:8px">
        <span style="font-size:.78rem;font-weight:500;color:var(--orange)">${c.amount_due.toLocaleString()} FCFA</span>
        <button class="icon-btn edit" onclick="openPayment(${c.id})" title="Enregistrer"><svg class=ic aria-hidden=true><use href=#i-card /></svg></button>
      </div>
    </div>`).join('') || '<div style="color:var(--t3);font-size:.76rem;padding:12px 0">Aucune commission en attente ✓</div>';
}

/* ── COMMISSIONS ── */
async function renderCommissions() {
  showLoader(true);
  const f = document.getElementById('commStatusFilter').value;
  const comms = await dbGetCommissions({ status:f });
  showLoader(false);
  const tbody = document.getElementById('commissionsBody');
  if (!comms.length) { tbody.innerHTML=`<tr><td colspan="9" class="table-empty">Aucune commission</td></tr>`; return; }
  tbody.innerHTML = comms.map(c=>{
    const reste=c.amount_due-c.amount_paid;
    const pct=c.amount_due>0?Math.min(100,Math.round(c.amount_paid/c.amount_due*100)):0;
    return `<tr>
      <td style="font-weight:500">${esc(c.seller_name)}</td>
      <td style="font-size:.72rem;color:var(--t2)">${esc(c.period_label)}</td>
      <td>${c.revenue.toLocaleString()} FCFA</td>
      <td>${c.rate}%</td>
      <td style="font-weight:500">${c.amount_due.toLocaleString()} FCFA</td>
      <td style="color:var(--green)">${c.amount_paid.toLocaleString()} FCFA</td>
      <td style="color:${reste>0?'var(--red)':'var(--green)'};font-weight:500">${reste.toLocaleString()} FCFA</td>
      <td>
        <span class="status-badge comm-${c.status}" style="font-size:.65rem">${cLabel(c.status)}</span>
        ${c.amount_due>0?`<div class="progress-wrap"><div class="progress-bg"><div class="progress-fill" style="width:${pct}%;background:${pct===100?'var(--green)':'var(--blue)'}"></div></div><div class="progress-lbl">${pct}%</div></div>`:''}
      </td>
      <td>${c.status!=='paid'?`<button class="icon-btn edit" onclick="openPayment(${c.id})"><svg class=ic aria-hidden=true><use href=#i-card /></svg></button>`:`<span style="color:var(--green);font-size:.72rem">Soldé</span>`}</td>
    </tr>`;
  }).join('');
}

/* ── GENERATE ── */
async function previewGen() {
  const start=document.getElementById('genStart').value, end=document.getElementById('genEnd').value;
  const rate=parseFloat(document.getElementById('genRate').value)||5;
  if (!start||!end) { showToast('Dates manquantes','','var(--red)'); return; }
  showLoader(true);
  const users=await dbGetAllUsers(), orders=await dbGetOrders();
  showLoader(false);
  const preview=[];
  for (const u of users) {
    const myOrders=orders.filter(o=>o.sellerId===u.id&&o.status==='done'&&o.createdAt>=start&&o.createdAt<=end);
    const revenue=myOrders.reduce((s,o)=>s+o.total,0);
    if (revenue>0) preview.push({ sellerId:u.id, sellerName:u.name, revenue, amountDue:Math.round(revenue*rate/100), rate });
  }
  const pLabel = new Date(start).toLocaleDateString('fr-FR',{month:'long',year:'numeric'});
  const tbody = document.getElementById('genPreviewBody');
  if (!preview.length) { tbody.innerHTML=`<tr><td colspan="4" class="table-empty">Aucun vendeur avec des ventes sur cette période</td></tr>`; document.getElementById('genPreview').style.display=''; document.getElementById('generateBtn').disabled=true; return; }
  tbody.innerHTML = preview.map(p=>`<tr><td style="font-weight:500">${esc(p.sellerName)}</td><td style="color:var(--t2);font-size:.74rem">${pLabel}</td><td>${p.revenue.toLocaleString()} FCFA</td><td style="font-weight:500;color:var(--orange)">${p.amountDue.toLocaleString()} FCFA</td></tr>`).join('');
  const total=preview.reduce((s,p)=>s+p.amountDue,0);
  document.getElementById('genTotal').innerHTML=`<span>${preview.length} vendeur(s) · <span style="color:var(--t2)">${pLabel}</span></span><strong>${total.toLocaleString()} FCFA</strong>`;
  document.getElementById('genPreview').style.display='';
  document.getElementById('generateBtn').disabled=false;
  document.getElementById('generateBtn').dataset.p=JSON.stringify(preview);
  document.getElementById('generateBtn').dataset.start=start;
  document.getElementById('generateBtn').dataset.end=end;
  document.getElementById('generateBtn').dataset.due=document.getElementById('genDue').value;
  document.getElementById('generateBtn').dataset.label=pLabel;
  document.getElementById('generateBtn').dataset.type=document.getElementById('genType').value;
}

async function doGenerate() {
  const btn=document.getElementById('generateBtn');
  const preview=JSON.parse(btn.dataset.p||'[]');
  if (!preview.length) return;
  showLoader(true);
  for (const p of preview) {
    await dbInsertCommission({ seller_id:p.sellerId, seller_name:p.sellerName, period_label:btn.dataset.label, period_type:btn.dataset.type, period_start:btn.dataset.start, period_end:btn.dataset.end, revenue:p.revenue, rate:p.rate, amount_due:p.amountDue, amount_paid:0, status:'pending', due_date:btn.dataset.due||null });
  }
  showLoader(false);
  const total=preview.reduce((s,p)=>s+p.amountDue,0);
  document.getElementById('genSuccessText').innerHTML=`${preview.length} factures · Total : <strong>${total.toLocaleString()} FCFA</strong><br><a href="#" style="text-decoration:underline" onclick="goPage('billwa');return false">Envoyer les factures par WhatsApp →</a>`;
  document.getElementById('genSuccess').classList.add('show');
  btn.disabled=true;
  showToast('Factures générées !',`${preview.length} vendeurs facturés`,'var(--green)');

  // Envoyer les emails de facture à chaque vendeur
  if (typeof sendInvoiceEmail !== 'undefined') {
    const allUsers = await dbGetAllUsers();
    let emailsSent = 0;
    for (const p of preview) {
      const seller = allUsers.find(u => u.id === p.sellerId);
      if (!seller || !seller.email) continue;
      const commData = {
        period_label: btn.dataset.label,
        revenue:      p.revenue,
        amount_due:   p.amountDue,
        rate:         p.rate,
        due_date:     btn.dataset.due || null,
      };
      const res = await sendInvoiceEmail(seller, commData);
      if (res.ok) emailsSent++;
    }
    if (emailsSent > 0) {
      showToast('Emails envoyés', `${emailsSent} vendeur(s) notifié(s) par email`, 'var(--green)');
    }
  }
}

/* ── PAYMENT ── */
async function openPayment(commId) {
  const comms=await dbGetCommissions(); const c=comms.find(x=>x.id===commId); if(!c) return;
  const reste=c.amount_due-c.amount_paid;
  document.getElementById('payCommId').value=commId;
  document.getElementById('paymentSub').textContent=`${c.seller_name} · ${c.period_label}`;
  const row=(k,v)=>`<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--line);font-size:.76rem"><span style="color:var(--t2)">${k}</span><span style="font-weight:500">${v}</span></div>`;
  document.getElementById('paymentInfo').innerHTML=row('CA réalisé',`${c.revenue.toLocaleString()} FCFA`)+row(`Commission (${c.rate}%)`,`${c.amount_due.toLocaleString()} FCFA`)+row('Déjà reçu',`<span style="color:var(--green)">${c.amount_paid.toLocaleString()} FCFA</span>`)+row('Reste à payer',`<span style="color:var(--red);font-weight:600">${reste.toLocaleString()} FCFA</span>`);
  document.getElementById('payAmount').value=reste;
  document.getElementById('payNote').value='';
  openModal('paymentModal');
}

async function savePayment() {
  const id=parseInt(document.getElementById('payCommId').value);
  const amount=parseInt(document.getElementById('payAmount').value);
  const note=document.getElementById('payNote').value.trim();
  if (!amount||amount<1) { showToast('Montant invalide','','var(--red)'); return; }
  const comms=await dbGetCommissions(); const c=comms.find(x=>x.id===id); if(!c) return;
  const newPaid=c.amount_paid+amount, reste=c.amount_due-newPaid;
  const newStatus=reste<=0?'paid':newPaid>0?'partial':'pending';
  showLoader(true);
  await dbUpdateCommission(id,{ amount_paid:newPaid, status:newStatus, note:note||c.note, paid_at:newStatus==='paid'?new Date().toISOString():null });
  showLoader(false);
  closeModal('paymentModal');
  showToast('Paiement enregistré',`${amount.toLocaleString()} FCFA reçus`,'var(--green)');
  await renderDashboard();
  if (document.getElementById('page-commissions').classList.contains('active')) await renderCommissions();
}

/* ── SELLERS ── */
async function renderSellers() {
  showLoader(true);
  const f=document.getElementById('sellerStatusFilter').value;
  let [users,orders,comms] = await Promise.all([dbGetAllUsers(),dbGetOrders(),dbGetCommissions()]);
  showLoader(false);
  if (f==='active')  users=users.filter(u=>!u.isBlocked);
  if (f==='blocked') users=users.filter(u=>u.isBlocked);
  const grid=document.getElementById('sellersGrid');
  if (!users.length) { grid.innerHTML='<div class="table-empty">Aucun vendeur</div>'; return; }
  grid.innerHTML = users.map(u=>{
    const myO=orders.filter(o=>o.sellerId===u.id&&o.status==='done');
    const revenue=myO.reduce((s,o)=>s+o.total,0);
    const due=comms.filter(c=>c.seller_id===u.id&&c.status!=='paid').reduce((s,c)=>s+(c.amount_due-c.amount_paid),0);
    const period=u.billingPeriod||'monthly';
    return `<div class="seller-card ${u.isBlocked?'blocked':''}">
      <div class="seller-top">
        <div class="seller-av">${u.firstName[0].toUpperCase()}</div>
        <div>
          <div class="seller-name">${esc(u.name)}${u.verified?vBadge():''}${u.isBlocked?`<span class="blocked-tag">Bloqué</span>`:''}</div>
          <div class="seller-email">${esc(u.email)}</div>
          <div class="period-tag period-${period}">${period==='monthly'?'Mensuel':'Hebdomadaire'}</div>
        </div>
      </div>
      <div class="seller-stats">
        <div class="seller-stat"><div class="seller-stat-val" style="color:var(--blue)">${myO.length}</div><div class="seller-stat-label">Commandes</div></div>
        <div class="seller-stat"><div class="seller-stat-val" style="color:var(--green)">${revenue.toLocaleString()}</div><div class="seller-stat-label">CA (FCFA)</div></div>
        <div class="seller-stat"><div class="seller-stat-val" style="color:${due>0?'var(--red)':'var(--green)'}">${due.toLocaleString()}</div><div class="seller-stat-label">Dû</div></div>
      </div>
      <div style="margin-bottom:10px">
        <label style="font-size:.66rem;color:var(--t3);display:block;margin-bottom:4px">Facturation</label>
        <select class="select-sm" style="width:100%" onchange="changeBilling(${u.id},this.value)">
          <option value="monthly" ${period==='monthly'?'selected':''}>Mensuel</option>
          <option value="weekly"  ${period==='weekly' ?'selected':''}>Hebdomadaire</option>
        </select>
      </div>
      <div class="seller-actions">
        ${!u.isBlocked
          ?`<button class="btn-ghost" style="font-size:.72rem;padding:6px;color:var(--red);border-color:rgba(239,68,68,.3)" onclick="openBlock(${Number(u.id)},${jsArg(u.name)},true)">Bloquer</button>`
          :`<button class="btn-ghost" style="font-size:.72rem;padding:6px;color:var(--green);border-color:rgba(34,197,94,.3)" onclick="openBlock(${Number(u.id)},${jsArg(u.name)},false)">Débloquer</button>`}
          <button class="btn-ghost" style="font-size:.72rem;padding:6px" onclick="resetSellerPassword(${Number(u.id)},${jsArg(u.name)})">Mot de passe</button>
        <button class="btn-ghost" style="font-size:.72rem;padding:6px" onclick="viewSellerComm(${u.id})">Commissions</button>
      </div>
    </div>`;
  }).join('');
}

async function changeBilling(id, period) {
  const rb = await dbUpdateUserBilling(id, period);
  if (rb.error) { showToast('Erreur', rb.error, 'var(--red)'); return; }
  showToast('Période mise à jour', period==='monthly'?'Mensuel':'Hebdomadaire');
}

async function viewSellerComm(sellerId) {
  goPage('commissions');
  showLoader(true);
  const comms=await dbGetCommissions({ sellerId });
  showLoader(false);
  const tbody=document.getElementById('commissionsBody');
  if (!comms.length) { tbody.innerHTML=`<tr><td colspan="9" class="table-empty">Aucune commission pour ce vendeur</td></tr>`; return; }
  tbody.innerHTML=comms.map(c=>{
    const reste=c.amount_due-c.amount_paid;
    return `<tr><td style="font-weight:500">${esc(c.seller_name)}</td><td style="font-size:.72rem;color:var(--t2)">${esc(c.period_label)}</td><td>${c.revenue.toLocaleString()} FCFA</td><td>${c.rate}%</td><td style="font-weight:500">${c.amount_due.toLocaleString()} FCFA</td><td style="color:var(--green)">${c.amount_paid.toLocaleString()} FCFA</td><td style="color:${reste>0?'var(--red)':'var(--green)'}; font-weight:500">${reste.toLocaleString()} FCFA</td><td><span class="status-badge comm-${c.status}" style="font-size:.65rem">${cLabel(c.status)}</span></td><td>${c.status!=='paid'?`<button class="icon-btn edit" onclick="openPayment(${c.id})"><svg class=ic aria-hidden=true><use href=#i-card /></svg></button>`:'✓'}</td></tr>`;
  }).join('');
}

/* ── BLOCK ── */
function openBlock(id, name, block) {
  document.getElementById('blockSellerId').value=id;
  document.getElementById('blockAction').value=block?'block':'unblock';
  document.getElementById('blockTitle').textContent=block?`Bloquer ${name}`:`Débloquer ${name}`;
  document.getElementById('blockSub').textContent=block?'Sa boutique sera masquée et il ne pourra plus se connecter.':'Sa boutique redeviendra accessible immédiatement.';
  document.getElementById('blockReason').value='';
  openModal('blockModal');
}
async function confirmBlock() {
  const id=parseInt(document.getElementById('blockSellerId').value);
  const block=document.getElementById('blockAction').value==='block';
  const reason=document.getElementById('blockReason').value.trim();
  showLoader(true);
  // Blocage atomique côté serveur : masque les produits ET coupe les sessions Auth du vendeur
  const rbk = await dbBlockUser(id, block, reason);
  showLoader(false);
  if (rbk.error) { showToast('Erreur', rbk.error, 'var(--red)'); return; }
  closeModal('blockModal');
  showToast(block?'Vendeur bloqué':'Vendeur débloqué', block?'Ses produits sont masqués':'Ses produits sont à nouveau visibles', block?'var(--red)':'var(--green)');
  await renderSellers();
}

/* ── NETWORK ── */
async function renderNetwork() {
  showLoader(true);
  const conns = await dbGetConnections();
  showLoader(false);

  // Table
  const tbody = document.getElementById('connectionsBody');
  tbody.innerHTML = conns.length
    ? conns.map(c=>`
        <tr>
          <td style="font-weight:500">${esc(c.seller_a_name)}</td>
          <td style="font-weight:500">${esc(c.seller_b_name)}</td>
          <td><span class="conn-badge">En contact</span></td>
          <td style="color:var(--t3);font-size:.74rem">${formatDate(c.last_contact)}</td>
        </tr>`).join('')
    : `<tr><td colspan="4" class="table-empty">Aucune conversation entre vendeurs pour l'instant</td></tr>`;

  // Canvas graph
  const canvas = document.getElementById('graphCanvas');
  if (!canvas || !conns.length) return;
  const ctx = canvas.getContext('2d');
  canvas.width  = canvas.offsetWidth  || 720;
  canvas.height = 320;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Build nodes
  const nodeMap = {};
  conns.forEach(c => {
    if (!nodeMap[c.seller_a_id]) nodeMap[c.seller_a_id] = { id:c.seller_a_id, name:c.seller_a_name };
    if (!nodeMap[c.seller_b_id]) nodeMap[c.seller_b_id] = { id:c.seller_b_id, name:c.seller_b_name };
  });
  const nodes = Object.values(nodeMap);
  const cx = canvas.width/2, cy = canvas.height/2;
  const r  = Math.min(cx, cy) - 55;
  nodes.forEach((n,i) => {
    const a = (2*Math.PI*i/nodes.length) - Math.PI/2;
    n.x = cx + r*Math.cos(a); n.y = cy + r*Math.sin(a);
  });

  // Edges — just show if they speak (simple line)
  conns.forEach(c => {
    const a = nodes.find(n=>n.id===c.seller_a_id);
    const b = nodes.find(n=>n.id===c.seller_b_id);
    if (!a||!b) return;
    ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y);
    ctx.strokeStyle='rgba(34,197,94,0.35)'; ctx.lineWidth=1.5; ctx.stroke();
  });

  // Nodes
  nodes.forEach(n => {
    ctx.beginPath(); ctx.arc(n.x,n.y,16,0,Math.PI*2);
    ctx.fillStyle='#161616'; ctx.strokeStyle='#333'; ctx.lineWidth=1.5;
    ctx.fill(); ctx.stroke();
    ctx.fillStyle='#ededed'; ctx.font='600 12px Geist,sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(n.name[0].toUpperCase(), n.x, n.y);
    ctx.textBaseline='alphabetic';
    ctx.fillStyle='#6b6b6b'; ctx.font='11px Geist,sans-serif';
    ctx.fillText(n.name, n.x, n.y+28);
  });
}

/* ── ALL PRODUCTS ── */
async function renderAllProducts() {
  showLoader(true); const products=await dbGetProducts(); showLoader(false);
  const tbody=document.getElementById('allProductsBody');
  tbody.innerHTML=products.map(p=>`<tr><td><div class="prod-thumb">${safeImg(p.photo)?`<img src="${safeImg(p.photo)}" alt="">`:thumbHtml(p,'')}</div></td><td><div style="font-weight:500">${esc(p.name)}</div><div style="font-size:.7rem;color:var(--t2);margin-top:1px">${esc((p.desc||'').substring(0,50))}${(p.desc||'').length>50?'…':''}</div></td><td style="color:var(--t2)">${esc(p.sellerName)}</td><td>${catBadge(p.cat,'margin-bottom:0')}</td><td style="font-weight:500">${p.price.toLocaleString()} FCFA</td><td>${p.votes?starsHtml(p.rating,'.74rem'):'—'}</td><td><span class="status-badge ${p.available?'status-done':'status-cancel'}" style="font-size:.65rem">${p.available?'Disponible':'Indispo'}</span></td></tr>`).join('')||`<tr><td colspan="7" class="table-empty">Aucun produit</td></tr>`;
}

/* ── CATALOGUE (CLASSES) ── */
async function renderCatalog() {
  showLoader(true);
  const cats = await dbGetCategories();
  showLoader(false);
  _categoriesCache = cats.length ? cats : _categoriesCache; // garde le fallback si table vide
  const grid = document.getElementById('catalogGrid');
  if (!cats.length) { grid.innerHTML = '<div class="table-empty">Aucune classe pour le moment. Clique sur « + Ajouter une classe ».</div>'; return; }
  grid.innerHTML = cats.map(c => `
    <div class="cat-card">
      <div class="cat-emoji" style="background:${hexToRgba(safeColor(c.color),0.15)}">${ic(catIconKey(c.emoji))}</div>
      <div class="cat-info">
        <div class="cat-name"><span class="cat-color-dot" style="background:${safeColor(c.color)}"></span>${esc(c.label)}</div>
        <div class="cat-slug">${esc(c.slug)}</div>
      </div>
      <div class="cat-actions">
        <button class="icon-btn edit" onclick="openCatModal(${c.id})" title="Modifier"><svg class=ic aria-hidden=true><use href=#i-edit /></svg></button>
        <button class="icon-btn del" onclick="deleteCategory(${Number(c.id)},${jsArg(c.label)})" title="Supprimer" aria-label="Supprimer"><svg class=ic aria-hidden=true><use href=#i-trash /></svg></button>
      </div>
    </div>`).join('');
}

function slugify(s) {
  return (s||'').toString().toLowerCase().trim()
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,'');
}

function openCatModal(id) {
  document.getElementById('catId').value = id || '';
  if (id) {
    const c = getCategories().find(x=>x.id===id);
    document.getElementById('catModalTitle').textContent = 'Modifier la classe';
    document.getElementById('catLabel').value = c?.label||'';
    document.getElementById('catEmojiInput').value = catIconKey(c?.emoji);
    document.getElementById('catColor').value = c?.color||'#404040';
    document.getElementById('catSlug').value = c?.slug||'';
  } else {
    document.getElementById('catModalTitle').textContent = 'Ajouter une classe';
    document.getElementById('catLabel').value = '';
    document.getElementById('catEmojiInput').value = 'bag';
    document.getElementById('catColor').value = '#404040';
    document.getElementById('catSlug').value = '';
  }
  renderCatIconPicker();
  openModal('catModal');
}

function renderCatIconPicker() {
  const box = document.getElementById('catIconPicker'), inp = document.getElementById('catEmojiInput');
  if (!box || !inp) return;
  box.innerHTML = ICON_CHOICES.map(k => `<button type="button" class="ip-btn${k===inp.value?' on':''}" data-k="${k}" aria-label="${k}" aria-pressed="${k===inp.value}">${ic(k)}</button>`).join('');
  box.querySelectorAll('.ip-btn').forEach(b => b.addEventListener('click', () => { inp.value = b.dataset.k; renderCatIconPicker(); }));
}

async function saveCategory() {
  const id    = document.getElementById('catId').value;
  const label = document.getElementById('catLabel').value.trim();
  const emoji = catIconKey(document.getElementById('catEmojiInput').value);
  const color = document.getElementById('catColor').value;
  let   slug  = document.getElementById('catSlug').value.trim();
  if (!label) { showToast('Nom manquant','Indique un nom pour la classe.','var(--red)'); return; }
  if (!slug) slug = slugify(label);
  slug = slugify(slug);
  if (!slug) { showToast('Identifiant invalide','','var(--red)'); return; }

  showLoader(true);
  let r;
  if (id) {
    r = await dbUpdateCategory(parseInt(id), { label, emoji, color, slug });
  } else {
    r = await dbInsertCategory({ label, emoji, color, slug, sortOrder: getCategories().length });
  }
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error.includes('duplicate')||r.error.includes('unique')?'Cet identifiant existe déjà.':r.error, 'var(--red)'); return; }
  closeModal('catModal');
  showToast(id?'Classe modifiée':'Classe ajoutée','','var(--green)');
  await loadCategories();
  await renderCatalog();
}

async function deleteCategory(id, label) {
  if (!confirm(`Supprimer la classe « ${label} » ? Les produits déjà publiés dans cette classe garderont leur catégorie mais elle ne sera plus proposée.`)) return;
  showLoader(true);
  const r = await dbDeleteCategory(id);
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error, 'var(--red)'); return; }
  showToast('Classe supprimée','','var(--red)');
  await loadCategories();
  await renderCatalog();
}

/* ── FILIÈRES ── */
async function renderFilieres() {
  showLoader(true);
  const filieres = await dbGetFilieres();
  showLoader(false);
  _filieresCache = filieres.length ? filieres : _filieresCache;
  const grid = document.getElementById('filieresGrid');
  if (!filieres.length) { grid.innerHTML = '<div class="table-empty">Aucune filière pour le moment. Clique sur « + Ajouter une filière ».</div>'; return; }
  grid.innerHTML = filieres.map(f => `
    <div class="cat-card">
      <div class="cat-emoji" style="background:var(--violet-dim)"><svg class=ic aria-hidden=true><use href=#i-cap /></svg></div>
      <div class="cat-info">
        <div class="cat-name">${esc(f.label)}</div>
        <div class="cat-slug">${esc(f.slug)}</div>
      </div>
      <div class="cat-actions">
        <button class="icon-btn edit" onclick="openFiliereModal(${f.id})" title="Modifier"><svg class=ic aria-hidden=true><use href=#i-edit /></svg></button>
        <button class="icon-btn del" onclick="deleteFiliere(${Number(f.id)},${jsArg(f.label)})" title="Supprimer" aria-label="Supprimer"><svg class=ic aria-hidden=true><use href=#i-trash /></svg></button>
      </div>
    </div>`).join('');
}

function openFiliereModal(id) {
  document.getElementById('filiereId').value = id || '';
  if (id) {
    const f = getFilieres().find(x=>x.id===id);
    document.getElementById('filiereModalTitle').textContent = 'Modifier la filière';
    document.getElementById('filiereLabel').value = f?.label||'';
    document.getElementById('filiereSlug').value = f?.slug||'';
  } else {
    document.getElementById('filiereModalTitle').textContent = 'Ajouter une filière';
    document.getElementById('filiereLabel').value = '';
    document.getElementById('filiereSlug').value = '';
  }
  openModal('filiereModal');
}

async function saveFiliere() {
  const id    = document.getElementById('filiereId').value;
  const label = document.getElementById('filiereLabel').value.trim();
  let   slug  = document.getElementById('filiereSlug').value.trim();
  if (!label) { showToast('Nom manquant','Indique un nom pour la filière.','var(--red)'); return; }
  if (!slug) slug = slugify(label);
  slug = slugify(slug);
  if (!slug) { showToast('Identifiant invalide','','var(--red)'); return; }

  showLoader(true);
  let r;
  if (id) r = await dbUpdateFiliere(parseInt(id), { label, slug });
  else    r = await dbInsertFiliere({ label, slug, sortOrder: getFilieres().length });
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error.includes('duplicate')||r.error.includes('unique')?'Cet identifiant existe déjà.':r.error, 'var(--red)'); return; }
  closeModal('filiereModal');
  showToast(id?'Filière modifiée':'Filière ajoutée','','var(--green)');
  await loadFilieres();
  await renderFilieres();
}

async function deleteFiliere(id, label) {
  if (!confirm(`Supprimer la filière « ${label} » ?`)) return;
  showLoader(true);
  const r = await dbDeleteFiliere(id);
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error, 'var(--red)'); return; }
  showToast('Filière supprimée','','var(--red)');
  await loadFilieres();
  await renderFilieres();
}

/* ── RETOURS / LITIGES ── */
async function renderReturns() {
  showLoader(true);
  const [returns, users] = await Promise.all([dbGetReturns(), dbGetAllUsers()]);
  showLoader(false);
  const tbody = document.getElementById('returnsBody');
  if (!returns.length) { tbody.innerHTML = `<tr><td colspan="7" class="table-empty">Aucune demande de retour</td></tr>`; return; }
  const sellerName = id => { const u = users.find(x=>x.id===id); return u ? u.name : '—'; };
  tbody.innerHTML = returns.map(r => `
    <tr>
      <td style="color:var(--t3);font-size:.7rem">#${r.orderId}</td>
      <td><span style="font-weight:500">${esc(r.buyerName||'—')}</span><div style="font-size:.68rem;color:var(--t3)"><svg class=ic aria-hidden=true><use href=#i-phone /></svg> ${esc(r.buyerPhone||'—')}</div></td>
      <td style="color:var(--t2)">${sellerName(r.sellerId)}</td>
      <td>${esc(r.productName||'—')}</td>
      <td style="max-width:200px;font-size:.78rem">${esc(r.reason)}</td>
      <td><span class="status-badge ${r.status==='accepted'?'status-done':r.status==='rejected'?'status-cancel':'status-new'}" style="font-size:.65rem">${r.status==='accepted'?'Acceptée':r.status==='rejected'?'Rejetée':'En attente'}</span></td>
      <td style="font-size:.72rem;color:var(--t3)">${formatDate(r.createdAt)}</td>
    </tr>`).join('');
}

/* ── PUBLICITÉ / PROMOTIONS ── */
async function renderPromoPage() {
  showLoader(true);
  const [plans, allPromos] = await Promise.all([dbGetPromoPlans(), dbGetPromotions()]);
  showLoader(false);

  // Tarifs
  const grid = document.getElementById('promoPlansGrid');
  grid.innerHTML = plans.length ? plans.map(pl => `
    <div class="cat-card">
      <div class="cat-emoji" style="background:var(--gold-dim)"><svg class=ic aria-hidden=true><use href=#i-megaphone /></svg></div>
      <div class="cat-info">
        <div class="cat-name">${esc(pl.label)}${pl.active?'':' <span style="color:var(--t3);font-size:.65rem">(inactive)</span>'}</div>
        <div class="cat-slug">${pl.durationDays} jour${pl.durationDays>1?'s':''} · ${pl.price.toLocaleString()} FCFA</div>
      </div>
      <div class="cat-actions">
        <button class="icon-btn edit" onclick="openPlanModal(${pl.id})" title="Modifier"><svg class=ic aria-hidden=true><use href=#i-edit /></svg></button>
        <button class="icon-btn del" onclick="deletePromoPlan(${Number(pl.id)},${jsArg(pl.label)})" title="Supprimer" aria-label="Supprimer"><svg class=ic aria-hidden=true><use href=#i-trash /></svg></button>
      </div>
    </div>`).join('') : '<div class="table-empty">Aucune formule. Clique sur « + Ajouter une formule ».</div>';

  // Demandes en attente
  const pending = allPromos.filter(p=>p.status==='pending');
  const pendingWrap = document.getElementById('promoPendingList');
  pendingWrap.innerHTML = pending.length ? pending.map(pr => `
    <div class="promo-item">
      <div class="pi-info">
        <div class="pi-name">${esc(pr.productName)}</div>
        <div class="pi-meta">${esc(pr.sellerName)} · ${esc(pr.planLabel||'')} · ${formatDate(pr.createdAt)}</div>
      </div>
      <div class="pi-price">${pr.price.toLocaleString()} FCFA</div>
      <button class="btn-primary sm" onclick="openPromoReview(${pr.id})">Examiner</button>
    </div>`).join('') : '<div class="table-empty">Aucune demande en attente</div>';
  document.getElementById('promoDot').style.display = pending.length ? '' : 'none';

  // Historique
  const history = allPromos.filter(p=>p.status!=='pending');
  const tbody = document.getElementById('promoHistoryBody');
  tbody.innerHTML = history.length ? history.map(pr => `
    <tr>
      <td>${esc(pr.sellerName)}</td>
      <td>${esc(pr.productName)}</td>
      <td>${esc(pr.planLabel||'—')}</td>
      <td style="font-weight:500">${pr.price.toLocaleString()} FCFA</td>
      <td><span class="status-badge ${pr.status==='active'?'status-done':pr.status==='rejected'?'status-cancel':'status-new'}">${pr.status==='active'?'Active':pr.status==='rejected'?'Refusée':'Terminée'}</span></td>
      <td style="font-size:.72rem;color:var(--t3)">${pr.startsAt?`${formatDate(pr.startsAt)} → ${formatDate(pr.endsAt)}`:'—'}</td>
    </tr>`).join('') : `<tr><td colspan="6" class="table-empty">Aucun historique</td></tr>`;
}

function openPlanModal(id) {
  document.getElementById('planId').value = id || '';
  if (id) {
    dbGetPromoPlans().then(plans => {
      const pl = plans.find(x=>x.id===id);
      document.getElementById('planModalTitle').textContent = 'Modifier la formule';
      document.getElementById('planLabel').value = pl?.label||'';
      document.getElementById('planDuration').value = pl?.durationDays||'';
      document.getElementById('planPrice').value = pl?.price||'';
      pl?.active ? document.getElementById('planActive').classList.add('on') : document.getElementById('planActive').classList.remove('on');
    });
  } else {
    document.getElementById('planModalTitle').textContent = 'Ajouter une formule';
    document.getElementById('planLabel').value = '';
    document.getElementById('planDuration').value = '';
    document.getElementById('planPrice').value = '';
    document.getElementById('planActive').classList.add('on');
  }
  openModal('planModal');
}

async function savePromoPlan() {
  const id    = document.getElementById('planId').value;
  const label = document.getElementById('planLabel').value.trim();
  const durationDays = parseInt(document.getElementById('planDuration').value);
  const price = parseFloat(document.getElementById('planPrice').value);
  const active = document.getElementById('planActive').classList.contains('on');
  if (!label || !durationDays || isNaN(price) || durationDays<1 || price<0) { showToast('Champs invalides','Vérifie le nom, la durée et le prix.','var(--err)'); return; }

  showLoader(true);
  let r;
  if (id) r = await dbUpdatePromoPlan(parseInt(id), { label, durationDays, price, active });
  else    r = await dbInsertPromoPlan({ label, durationDays, price, active, sortOrder: (await dbGetPromoPlans()).length });
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error, 'var(--err)'); return; }
  closeModal('planModal');
  showToast(id?'Formule modifiée':'Formule ajoutée','','var(--ok)');
  await renderPromoPage();
}

async function deletePromoPlan(id, label) {
  if (!confirm(`Supprimer la formule « ${label} » ?`)) return;
  showLoader(true);
  const r = await dbDeletePromoPlan(id);
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error, 'var(--err)'); return; }
  showToast('Formule supprimée','','var(--err)');
  await renderPromoPage();
}

async function openPromoReview(id) {
  const promos = await dbGetPromotions();
  const pr = promos.find(x=>x.id===id); if (!pr) return;
  document.getElementById('promoReviewId').value = pr.id;
  document.getElementById('promoReviewSub').textContent = `${pr.sellerName} · ${formatDate(pr.createdAt)}`;
  document.getElementById('promoReviewContent').innerHTML = `
    <div style="font-size:.78rem;color:var(--t2);margin-bottom:6px"><strong>Produit :</strong> ${esc(pr.productName)}</div>
    <div style="font-size:.78rem;color:var(--t2);margin-bottom:6px"><strong>Formule :</strong> ${esc(pr.planLabel)} (${pr.durationDays} jour${pr.durationDays>1?'s':''})</div>
    <div style="font-size:.78rem;color:var(--t2)"><strong>Montant :</strong> ${pr.price.toLocaleString()} FCFA</div>`;
  openModal('promoReviewModal');
}

async function respondPromo(status) {
  const id = parseInt(document.getElementById('promoReviewId').value);
  showLoader(true);
  const promos = await dbGetPromotions();
  const pr = promos.find(x=>x.id===id);
  const fields = { status };
  if (status === 'active' && pr) {
    const now = new Date();
    const ends = new Date(now.getTime() + pr.durationDays*24*60*60*1000);
    fields.startsAt = now.toISOString();
    fields.endsAt = ends.toISOString();
  }
  const r = await dbUpdatePromotion(id, fields);
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error, 'var(--err)'); return; }
  closeModal('promoReviewModal');
  showToast(status==='active'?'Mise en avant activée':'Demande refusée','', status==='active'?'var(--ok)':'var(--err)');
  await renderPromoPage();
}

/* ── BANNIÈRES PUBLICITAIRES ── */
async function renderBannersPage() {
  showLoader(true);
  const banners = await dbGetAdBanners();
  showLoader(false);
  const wrap = document.getElementById('bannersList');
  if (!banners.length) { wrap.innerHTML = '<div class="table-empty">Aucune bannière. Clique sur « + Ajouter une bannière ».</div>'; return; }
  wrap.innerHTML = banners.map(b => `
    <div class="promo-item">
      <div class="pi-info">
        <div class="pi-name">${esc(b.title)}${b.active?'':' <span style="color:var(--t3);font-size:.65rem">(inactive)</span>'}</div>
        <div class="pi-meta">${esc(b.subtitle||'')}${b.linkUrl?` · ${esc(b.linkUrl)}`:''}</div>
      </div>
      <div class="cat-actions">
        <button class="icon-btn edit" onclick="openBannerModal(${b.id})" title="Modifier"><svg class=ic aria-hidden=true><use href=#i-edit /></svg></button>
        <button class="icon-btn del" onclick="deleteBanner(${Number(b.id)},${jsArg(b.title)})" title="Supprimer" aria-label="Supprimer"><svg class=ic aria-hidden=true><use href=#i-trash /></svg></button>
      </div>
    </div>`).join('');
}

function switchBannerImgTab(tab) {
  const urlField  = document.getElementById('bannerImgUrlField');
  const fileField = document.getElementById('bannerImgFileField');
  const tabUrl    = document.getElementById('bannerImgTabUrl');
  const tabFile   = document.getElementById('bannerImgTabFile');
  if (tab === 'url') {
    urlField.style.display  = '';
    fileField.style.display = 'none';
    tabUrl.style.opacity  = '1';
    tabFile.style.opacity = '0.5';
    // Reset file input
    document.getElementById('bannerImageFile').value = '';
    document.getElementById('bannerImgPreview').style.display = 'none';
  } else {
    urlField.style.display  = 'none';
    fileField.style.display = '';
    tabUrl.style.opacity  = '0.5';
    tabFile.style.opacity = '1';
    // Clear URL input
    document.getElementById('bannerImage').value = '';
  }
}

function openBannerModal(id) {
  document.getElementById('bannerId').value = id || '';
  if (id) {
    dbGetAdBanners().then(banners => {
      const b = banners.find(x=>x.id===id);
      document.getElementById('bannerModalTitle').textContent = 'Modifier la bannière';
      document.getElementById('bannerTitle').value = b?.title||'';
      document.getElementById('bannerSubtitle').value = b?.subtitle||'';
      document.getElementById('bannerImage').value = b?.imageUrl||'';
      document.getElementById('bannerColor').value = b?.bgColor||'#404040';
      document.getElementById('bannerLink').value = b?.linkUrl||'';
      b?.active ? document.getElementById('bannerActive').classList.add('on') : document.getElementById('bannerActive').classList.remove('on');
      // Réinitialise l'onglet image
      switchBannerImgTab('url');
      document.getElementById('bannerImageFile').value = '';
      document.getElementById('bannerImgPreview').style.display = 'none';
    });
  } else {
    document.getElementById('bannerModalTitle').textContent = 'Ajouter une bannière';
    document.getElementById('bannerTitle').value = '';
    document.getElementById('bannerSubtitle').value = '';
    document.getElementById('bannerImage').value = '';
    document.getElementById('bannerColor').value = '#404040';
    document.getElementById('bannerLink').value = '';
    document.getElementById('bannerActive').classList.add('on');
    switchBannerImgTab('url');
    document.getElementById('bannerImageFile').value = '';
    document.getElementById('bannerImgPreview').style.display = 'none';
  }
  openModal('bannerModal');
}

async function saveBanner() {
  const id    = document.getElementById('bannerId').value;
  const title = document.getElementById('bannerTitle').value.trim();
  const subtitle = document.getElementById('bannerSubtitle').value.trim();
  const bgColor  = document.getElementById('bannerColor').value;
  const linkUrl  = document.getElementById('bannerLink').value.trim();
  const active   = document.getElementById('bannerActive').classList.contains('on');
  if (!title) { showToast('Titre manquant','','var(--err)'); return; }

  // Résolution de l'image : fichier uploadé (base64) ou URL texte
  let imageUrl = document.getElementById('bannerImage').value.trim();
  const fileInput = document.getElementById('bannerImageFile');
  if (fileInput && fileInput.files && fileInput.files[0]) {
    // Convertir l'affiche en base64 pour la stocker en BDD
    imageUrl = await compressImageFile(fileInput.files[0], 1400, 0.82);
  }

  showLoader(true);
  let r;
  if (id) r = await dbUpdateAdBanner(parseInt(id), { title, subtitle, imageUrl, bgColor, linkUrl, active });
  else    r = await dbInsertAdBanner({ title, subtitle, imageUrl, bgColor, linkUrl, active, sortOrder: (await dbGetAdBanners()).length });
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error, 'var(--err)'); return; }
  closeModal('bannerModal');
  showToast(id?'Bannière modifiée':'Bannière ajoutée','','var(--ok)');
  await renderBannersPage();
}

async function deleteBanner(id, title) {
  if (!confirm(`Supprimer la bannière « ${title} » ?`)) return;
  showLoader(true);
  const r = await dbDeleteAdBanner(id);
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error, 'var(--err)'); return; }
  showToast('Bannière supprimée','','var(--err)');
  await renderBannersPage();
}

/* ── SIGNALEMENTS DE VENDEURS ── */
async function renderReportsPage() {
  showLoader(true);
  const reports = await dbGetSellerReports();
  showLoader(false);

  const pending = reports.filter(r=>r.status==='pending');
  const pendingWrap = document.getElementById('reportsPendingList');
  pendingWrap.innerHTML = pending.length ? pending.map(r => `
    <div class="promo-item">
      <div class="pi-info">
        <div class="pi-name">${esc(r.sellerName)}</div>
        <div class="pi-meta">${esc(r.reporterName||'Anonyme')}${r.reporterPhone?` · <svg class=ic aria-hidden=true><use href=#i-phone /></svg> ${esc(r.reporterPhone)}`:''} · ${formatDate(r.createdAt)}</div>
        <div class="pi-meta" style="font-style:italic;margin-top:3px">${esc(r.reason)}</div>
      </div>
      <button class="btn-primary sm" onclick="openReportReview(${r.id})">Examiner</button>
    </div>`).join('') : '<div class="table-empty">Aucun signalement en attente</div>';
  document.getElementById('reportsDot').style.display = pending.length ? '' : 'none';

  const history = reports.filter(r=>r.status!=='pending');
  const tbody = document.getElementById('reportsHistoryBody');
  tbody.innerHTML = history.length ? history.map(r => `
    <tr>
      <td>${esc(r.sellerName)}</td>
      <td style="max-width:240px;font-size:.78rem">${esc(r.reason)}</td>
      <td style="font-size:.78rem;color:var(--t2)">${esc(r.reporterName||'Anonyme')}${r.reporterPhone?`<br><svg class=ic aria-hidden=true><use href=#i-phone /></svg> ${esc(r.reporterPhone)}`:''}</td>
      <td><span class="status-badge ${r.status==='validated'?'status-cancel':'status-done'}">${r.status==='validated'?'Validé':'Rejeté'}</span></td>
      <td style="font-size:.72rem;color:var(--t3)">${formatDate(r.createdAt)}</td>
    </tr>`).join('') : `<tr><td colspan="5" class="table-empty">Aucun historique</td></tr>`;
}

async function openReportReview(id) {
  const reports = await dbGetSellerReports();
  const r = reports.find(x=>x.id===id); if (!r) return;
  const sellerReports = reports.filter(x=>x.sellerId===r.sellerId);
  const validatedCount = sellerReports.filter(x=>x.status==='validated').length + 1; // +1 si celui-ci est validé

  document.getElementById('reportReviewId').value = r.id;
  document.getElementById('reportReviewSellerId').value = r.sellerId;
  document.getElementById('reportReviewSub').textContent = `${r.sellerName} · ${formatDate(r.createdAt)}`;
  document.getElementById('reportReviewContent').innerHTML = `
    <div style="font-size:.78rem;color:var(--t2);margin-bottom:6px"><strong>Signalé par :</strong> ${esc(r.reporterName||'Anonyme')}${r.reporterPhone?` · <svg class=ic aria-hidden=true><use href=#i-phone /></svg> ${esc(r.reporterPhone)}`:''}</div>
    <div style="background:var(--s1);border:1px solid var(--b1);border-radius:var(--r);padding:10px 12px;font-size:.78rem;color:var(--t2);font-style:italic;margin-top:8px">${esc(r.reason)}</div>
    <div style="font-size:.74rem;color:var(--t3);margin-top:10px">Signalements déjà validés pour ce vendeur : ${validatedCount-1} / ${getReportThreshold()}</div>`;

  const threshold = getReportThreshold();
  const deleteWrap = document.getElementById('reportDeleteWrap');
  if (validatedCount >= threshold) {
    deleteWrap.style.display = '';
    document.getElementById('reportDeleteHint').textContent = `Ce vendeur a atteint ${validatedCount}/${threshold} signalement(s) validé(s). Tu peux supprimer son compte si tu juges la situation justifiée.`;
  } else {
    deleteWrap.style.display = 'none';
  }
  openModal('reportReviewModal');
}

async function respondReport(status) {
  const id = parseInt(document.getElementById('reportReviewId').value);
  showLoader(true);
  const r = await dbUpdateSellerReport(id, status);
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error, 'var(--err)'); return; }
  closeModal('reportReviewModal');
  showToast(status==='validated'?'Signalement validé':'Signalement rejeté','', status==='validated'?'var(--err)':'var(--ok)');
  await renderReportsPage();
}

async function deleteReportedSeller() {
  const sellerId = parseInt(document.getElementById('reportReviewSellerId').value);
  if (!confirm('Supprimer définitivement ce compte vendeur ainsi que tous ses produits ? Cette action est irréversible.')) return;
  showLoader(true);
  // Valide aussi le signalement en cours s'il était encore en attente
  const id = parseInt(document.getElementById('reportReviewId').value);
  await dbUpdateSellerReport(id, 'validated');
  const r = await dbDeleteSeller(sellerId);
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error, 'var(--err)'); return; }
  closeModal('reportReviewModal');
  showToast('Compte supprimé', 'Le vendeur et ses produits ont été supprimés.', 'var(--err)');
  await renderReportsPage();
}

/* ── ALL ORDERS ── */
async function renderAllOrders() {
  showLoader(true); const f=document.getElementById('allOrdersFilter').value; let orders=await dbGetOrders(); showLoader(false);
  if(f!=='all') orders=orders.filter(o=>o.status===f);
  const tbody=document.getElementById('allOrdersBody');
  tbody.innerHTML=orders.map(o=>`<tr><td style="color:var(--t3);font-size:.7rem">#${o.id}</td><td><span style="font-weight:500">${esc(o.buyerName)}</span><div style="font-size:.68rem;color:var(--t3)"><svg class=ic aria-hidden=true><use href=#i-phone /></svg> ${esc(o.buyerPhone||'—')}</div></td><td>${esc(o.productName)}</td><td style="color:var(--t2)">${esc(o.sellerName||'—')}</td><td style="font-weight:500">${o.total.toLocaleString()} FCFA</td><td style="font-size:.72rem"><div style="font-weight:500">${formatDeliveryDateTime(o)}</div><div style="color:var(--t3)">${o.deliveryType==='external'?`<svg class=ic aria-hidden=true><use href=#i-pin /></svg> ${esc((o.deliveryAddress||'Hors campus').substring(0,30))}${(o.deliveryAddress||'').length>30?'…':''}${o.deliveryLat?` <a href="${gmapsViewUrl(o.deliveryLat,o.deliveryLng)}" target="_blank" rel="noopener noreferrer">carte ↗</a>`:''}`:'<svg class=ic aria-hidden=true><use href=#i-school /></svg> Sur le campus'}</div></td><td><span class="status-badge status-${o.status}" style="font-size:.65rem">${statusLabel(o.status)}</span></td><td style="font-size:.72rem;color:var(--t3)">${formatDate(o.createdAt)}</td></tr>`).join('')||`<tr><td colspan="8" class="table-empty">Aucune commande</td></tr>`;
}

/* ── SETTINGS ── */
async function saveSettings() {
  const rate=parseFloat(document.getElementById('globalRate').value);
  if (isNaN(rate)||rate<0||rate>100) { showToast('Taux invalide','Entre 0 et 100.','var(--red)'); return; }
  const r1 = await setSetting('commission_rate', rate);
  if (r1.error) { showToast('Erreur', r1.error, 'var(--red)'); return; }
  document.getElementById('genRate').value = rate;

  showToast('Sauvegardé','Taux de commission : '+rate+'%','var(--green)');
}

/* ── HELPERS ── */
function cLabel(s){return s==='pending'?'En attente':s==='overdue'?'En retard':s==='partial'?'Partiel':'Payé';}


/* ── COMPTE ADMIN ── */
async function renderAccountPage() {
  adminSession = await dbAdminLoadSession() || adminSession;
  document.getElementById('accName').value = adminSession.name || '';
  document.getElementById('accEmailCur').value = adminSession.email || '';
  const admins = await dbAdminListAdmins();
  document.getElementById('accAdminsBody').innerHTML = admins.map(a => `<tr>
    <td style="font-weight:500">${esc(a.name||'—')}${a.is_me?' <span style="color:var(--t3);font-size:.7rem">(toi)</span>':''}</td>
    <td style="color:var(--t2)">${esc(a.email)}</td>
    <td style="text-align:right">${a.is_me?'':`<button class="btn-ghost" style="font-size:.72rem" onclick="accRemoveAdmin(${Number(a.id)}, ${jsArg(a.email)})">Retirer</button>`}</td>
  </tr>`).join('') || '<tr><td colspan="3" class="table-empty">—</td></tr>';
}
async function accSaveName() {
  const name = document.getElementById('accName').value.trim();
  const r = await dbAdminSetProfile(name);
  if (r.error) return showToast('Erreur', r.error, 'var(--red)');
  adminSession.name = name; document.getElementById('adminName').textContent = name;
  showToast('Enregistré', 'Nom mis à jour.', 'var(--green)');
}
async function accSaveEmail() {
  const email = document.getElementById('accEmailNew').value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return showToast('Email invalide', '', 'var(--red)');
  const r = await dbAdminChangeEmail(email);
  if (r.error) return showToast('Erreur', r.error, 'var(--red)');
  document.getElementById('accEmailNew').value = '';
  showToast('Vérifie ta boîte mail', 'Clique sur le lien reçu pour confirmer le nouvel email.', 'var(--green)');
}
async function accSavePass() {
  const cur = document.getElementById('accPassCur').value, n1 = document.getElementById('accPassNew').value, n2 = document.getElementById('accPassNew2').value;
  if (!cur) return showToast('Mot de passe actuel requis', '', 'var(--red)');
  if (n1.length < 12) return showToast('Trop court', 'Min. 12 caractères.', 'var(--red)');
  if (n1 !== n2) return showToast('Confirmation différente', '', 'var(--red)');
  const r = await dbAdminChangePassword(cur, n1);
  if (r.error) return showToast('Erreur', r.error, 'var(--red)');
  ['accPassCur','accPassNew','accPassNew2'].forEach(i => document.getElementById(i).value = '');
  showToast('Mot de passe changé', '', 'var(--green)');
}
async function accSaveAdmin(replace) {
  const name = document.getElementById('accNewAdminName').value.trim();
  const email = document.getElementById('accNewAdminEmail').value.trim();
  const pass = document.getElementById('accNewAdminPass').value;
  if (!name || !email) return showToast('Nom et email requis', '', 'var(--red)');
  if (pass.length < 12) return showToast('Trop court', 'Min. 12 caractères.', 'var(--red)');
  if (replace && !confirm('Transférer le rôle de super admin à ' + email + ' ? Tu perdras immédiatement tes droits et seras déconnecté.')) return;
  const r = await dbAdminSaveAdmin(email, name, pass, replace);
  if (r.error) return showToast('Erreur', r.error, 'var(--red)');
  if (replace) { await clearSession(); window.location.replace('../index.html'); return; }
  ['accNewAdminName','accNewAdminEmail','accNewAdminPass'].forEach(i => document.getElementById(i).value = '');
  showToast('Admin ajouté', email, 'var(--green)');
  renderAccountPage();
}
async function accRemoveAdmin(id, email) {
  if (!confirm('Retirer les droits admin de ' + email + ' ?')) return;
  const r = await dbAdminRemoveAdmin(id);
  if (r.error) return showToast('Erreur', r.error, 'var(--red)');
  showToast('Droits retirés', email, 'var(--green)');
  renderAccountPage();
}


/* ══════════ VÉRIFICATIONS ══════════ */
let currentVerif = null;
const ID_TYPES = { cni: 'Carte nationale d\'identité', passeport: 'Passeport', carte_etudiant: 'Carte d\'étudiant', permis: 'Permis de conduire' };

async function renderVerifs() {
  const f = document.getElementById('verifFilter');
  if (!f.dataset.bound) { f.dataset.bound = '1'; f.addEventListener('change', renderVerifs); }
  const box = document.getElementById('verifsList');
  showLoader(true);
  const users = await dbGetAllUsers();
  const byId = Object.fromEntries(users.map(u => [u.id, u]));
  if (f.value === 'verified') {
    showLoader(false);
    const list = users.filter(u => u.verified);
    box.innerHTML = list.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Vendeur</th><th>Email</th><th>Vérifié le</th><th></th></tr></thead><tbody>${list.map(u => `<tr><td>${esc(u.name)} <span class="vbadge">✓ Vérifié</span></td><td>${esc(u.email)}</td><td>—</td><td><button class="btn-ghost" onclick="revokeVerif(${u.id})">Retirer le badge</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="table-empty">Aucun vendeur vérifié</div>';
    return;
  }
  const rows = await dbAdminListVerifications(f.value);
  showLoader(false);
  if (!rows.length) { box.innerHTML = '<div class="table-empty">Aucun dossier</div>'; return; }
  box.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th>Vendeur</th><th>Pièce</th><th>Envoyé</th><th>Attente</th><th></th></tr></thead><tbody>${rows.map(r => {
    const u = byId[r.user_id] || {}; const h = Math.round((Date.now() - new Date(r.submitted_at)) / 3600000);
    return `<tr><td>${esc(u.name || '#' + r.user_id)}<div style="font-size:.68rem;color:var(--t3)">${esc(u.email || '')}</div></td><td>${esc(ID_TYPES[r.id_type] || r.id_type)}</td><td>${new Date(r.submitted_at).toLocaleString('fr-FR')}</td><td style="color:${h > 36 ? 'var(--red)' : 'inherit'}">${h} h</td><td>${r.status === 'pending' ? `<button class="btn-primary" style="margin:0;padding:7px 14px" onclick="openVerif(${r.id})">Examiner</button>` : esc(r.admin_note || '')}</td></tr>`;
  }).join('')}</tbody></table></div>`;
  window._verifRows = rows; window._verifUsers = byId;
}

async function openVerif(id) {
  const r = (window._verifRows || []).find(x => x.id === id); if (!r) return;
  currentVerif = r;
  const u = (window._verifUsers || {})[r.user_id] || {};
  document.getElementById('vmTitle').textContent = 'Dossier de ' + (u.name || '#' + r.user_id);
  document.getElementById('vmMeta').textContent = `${ID_TYPES[r.id_type] || r.id_type} · envoyé le ${new Date(r.submitted_at).toLocaleString('fr-FR')} · ${u.email || ''}${u.phone ? ' · ' + u.phone : ''}`;
  document.getElementById('vmNote').value = '';
  const idEl = document.getElementById('vmId'), sEl = document.getElementById('vmSelfie'); idEl.removeAttribute('src'); sEl.removeAttribute('src');
  openModal('verifModal');
  const urls = await dbAdminVerifSignedUrls([r.id_doc_path, r.selfie_path]);
  if (urls[r.id_doc_path]) idEl.src = urls[r.id_doc_path]; else showToast('Image introuvable', 'La pièce n\'est plus disponible.', 'var(--red)');
  if (urls[r.selfie_path]) sEl.src = urls[r.selfie_path];
}

async function decideVerif(approve) {
  if (!currentVerif) return;
  const note = document.getElementById('vmNote').value.trim();
  if (!approve && !note) { showToast('Motif requis', 'Explique pourquoi tu refuses le dossier.', 'var(--red)'); return; }
  showLoader(true);
  const r = await dbAdminReviewVerification(currentVerif.id, approve, note);
  showLoader(false);
  if (r.error) { showToast('Erreur', r.error, 'var(--red)'); return; }
  closeModal('verifModal'); currentVerif = null;
  showToast(approve ? 'Vendeur vérifié' : 'Dossier refusé', approve ? 'Le badge est actif ; les pièces ont été supprimées.' : 'Le vendeur est notifié.', 'var(--green)');
  await renderVerifs(); refreshNotifDot();
}
async function revokeVerif(userId) {
  const reason = prompt('Motif du retrait du badge ?'); if (reason === null) return;
  const r = await dbAdminRevokeVerification(userId, reason);
  if (r.error) { showToast('Erreur', r.error, 'var(--red)'); return; }
  showToast('Badge retiré', 'Le vendeur dispose d\'un nouveau délai.', 'var(--green)');
  await renderVerifs();
}
document.addEventListener('DOMContentLoaded', () => {
  const a = document.getElementById('vmApprove'), b = document.getElementById('vmReject');
  if (a) a.addEventListener('click', () => decideVerif(true));
  if (b) b.addEventListener('click', () => decideVerif(false));
  document.querySelectorAll('[data-close="verifModal"]').forEach(x => x.addEventListener('click', () => { closeModal('verifModal'); currentVerif = null; }));
});


/* ══════════ FACTURES PAR WHATSAPP (file d'envoi : un clic = un vendeur) ══════════ */
const BW_TPL_DEFAULT = "Bonjour {nom},\nVoici ta facture de commission N Market pour {periode} : {montant} FCFA (CA {ca} FCFA, taux {taux} %).\nDétail de la facture : {lien}\nPaiement avant le {echeance} :\n- Wave : {wave}\n- Orange Money : {orange}\nIndique la référence {ref} dans le paiement. Merci !";
let _bw = { comms: [], users: [] };
function bwTemplate() { try { return localStorage.getItem('nm_bw_tpl') || BW_TPL_DEFAULT; } catch (e) { return BW_TPL_DEFAULT; } }
function bwMessage(c, u) {
  const n = v => Math.round(Number(v) || 0).toLocaleString('fr-FR').replace(/\u202f/g, ' ');
  const orange = (typeof ORANGE_MONEY_NUMBER !== 'undefined' && ORANGE_MONEY_NUMBER) ? ORANGE_MONEY_NUMBER : '';
  const map = { nom: (u && u.firstName) || c.seller_name, periode: c.period_label, ca: n(c.revenue), taux: c.rate, montant: n(c.amount_due), reste: n(c.amount_due - c.amount_paid),
    echeance: c.due_date ? new Date(c.due_date).toLocaleDateString('fr-FR') : 'la date indiquée', lien: location.origin + '/facture.html?t=' + (c.bill_token || ''), ref: 'N° ' + String(c.id).padStart(5, '0'), wave: WAVE_NUMBER, orange };
  let t = bwTemplate().replace(/\{(\w+)\}/g, (m, k) => k in map ? map[k] : m);
  if (!orange) t = t.split('\n').filter(l => !/Orange Money/i.test(l) || /\{orange\}/.test(l)).join('\n');
  return t;
}
async function renderBillWa() {
  const $ = id => document.getElementById(id);
  const [comms, users] = await Promise.all([dbGetCommissions(), dbGetAllUsers()]);
  _bw = { comms, users };
  const periods = [...new Set(comms.map(c => c.period_label))];
  const cur = $('bwPeriod').value;
  $('bwPeriod').innerHTML = '<option value="">Toutes les périodes</option>' + periods.map(p => `<option ${p === cur ? 'selected' : ''}>${esc(p)}</option>`).join('');
  $('bwTpl').value = bwTemplate();
  if (!renderBillWa._bound) {
    renderBillWa._bound = true;
    $('bwPeriod').addEventListener('change', paintBillWa);
    $('bwOnlyUnpaid').addEventListener('change', paintBillWa);
    $('bwTpl').addEventListener('input', e => { try { localStorage.setItem('nm_bw_tpl', e.target.value); } catch (x) {} paintBillWa(); });
    $('bwTplReset').addEventListener('click', () => { try { localStorage.removeItem('nm_bw_tpl'); } catch (x) {} $('bwTpl').value = BW_TPL_DEFAULT; paintBillWa(); });
    $('bwNext').addEventListener('click', () => { const b = document.querySelector('#bwList [data-send]:not([disabled]):not(.done)'); if (b) b.click(); else showToast('Terminé', 'Toutes les factures de la liste ont été envoyées.', 'var(--green)'); });
    $('bwList').addEventListener('click', async e => {
      const b = e.target.closest('[data-send]'); if (!b) return;
      const c = _bw.comms.find(x => x.id === +b.dataset.send), u = _bw.users.find(x => x.id === c.seller_id);
      const url = waLink(u && u.phone, bwMessage(c, u));
      if (!url) { showToast('Numéro invalide', `Pas de numéro WhatsApp valide pour ${c.seller_name}.`, 'var(--red)'); return; }
      window.open(url, '_blank', 'noopener');
      const { error } = await db.rpc('fn_mark_bill_sent', { p_id: c.id });
      c.wa_sent_at = error ? c.wa_sent_at : new Date().toISOString();
      paintBillWa();
    });
    $('bwList').addEventListener('click', e => {
      const b = e.target.closest('[data-copy]'); if (!b) return;
      const c = _bw.comms.find(x => x.id === +b.dataset.copy), u = _bw.users.find(x => x.id === c.seller_id);
      (navigator.clipboard ? navigator.clipboard.writeText(bwMessage(c, u)) : Promise.reject()).then(() => showToast('Message copié', c.seller_name, 'var(--green)'), () => {});
    });
  }
  paintBillWa();
}
function paintBillWa() {
  const $ = id => document.getElementById(id);
  const per = $('bwPeriod').value, only = $('bwOnlyUnpaid').checked;
  const list = _bw.comms.filter(c => (!per || c.period_label === per) && (!only || c.status !== 'paid'));
  const missing = list.length && !('bill_token' in list[0]);
  const sent = list.filter(c => c.wa_sent_at).length;
  $('bwCount').textContent = `${sent} / ${list.length} envoyée${sent > 1 ? 's' : ''}`;
  if (missing) { $('bwList').innerHTML = '<div class="empty">Liens de facture indisponibles.</div>'; return; }
  $('bwList').innerHTML = list.length ? list.map(c => {
    const u = _bw.users.find(x => x.id === c.seller_id), ok = !!waPhone(u && u.phone), done = !!c.wa_sent_at;
    return `<div class="bw-item${done ? ' done' : ''}"><div class="bw-head"><div><strong>${esc(c.seller_name)}</strong><small>${esc(c.period_label)} · ${Math.round(c.amount_due - c.amount_paid).toLocaleString('fr-FR')} FCFA à payer · ${ok ? esc(u.phone) : 'numéro manquant'}</small></div>
      <div class="bw-act"><button type="button" class="icon-btn" data-copy="${c.id}" title="Copier le message" aria-label="Copier le message">${ic('link')}</button><button type="button" class="btn-primary${done ? ' done' : ''}" data-send="${c.id}" ${ok ? '' : 'disabled'}>${ic('wa')} ${done ? 'Renvoyer' : 'Envoyer'}</button></div></div>
      <pre class="bw-msg">${esc(bwMessage(c, u))}</pre>${done ? `<div class="bw-sent">Envoyée le ${new Date(c.wa_sent_at).toLocaleString('fr-FR')}</div>` : ''}</div>`;
  }).join('') : '<div class="empty">Aucune facture pour ce filtre.</div>';
}


/* Remplace l'email « mot de passe oublié » : le Super Admin donne un mot de passe provisoire. */
async function resetSellerPassword(id, name) {
  if (!confirm(`Créer un mot de passe provisoire pour ${name} ? Son ancien mot de passe ne marchera plus.`)) return;
  const { data, error } = await db.rpc('admin_reset_password', { p_user_id: id });
  if (error) { showToast('Erreur', error.message, 'var(--red)'); return; }
  prompt(`Mot de passe provisoire de ${name}. Copie-le et envoie-le-lui ; il devra le changer après connexion.`, data.password);
}
