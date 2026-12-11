/* Interface du simulateur. Tous les calculs sont dans engine.js. */
(function () {
  'use strict';
  const E = window.Engine, KEY = 'devis-auto-v2';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
  const money = (n) => nf.format(n) + ' DH';
  const pct = (n, d = 2) => new Intl.NumberFormat('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: 2 }).format(n) + ' %';
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const frDate = (s) => { const p = E.parseDate(s); return p ? `${String(p[2]).padStart(2, '0')}/${String(p[1]).padStart(2, '0')}/${p[0]}` : '—'; };
  const plusDays = (s, n) => { const p = E.parseDate(s); return p ? iso(new Date(p[0], p[1] - 1, p[2] + n)) : ''; };
  const years = (a) => `${a} an${a > 1 ? 's' : ''}`;

  // ------------------------------------------------------------ État
  let uid = 0;
  const blank = () => ({ id: ++uid, name: '', plate: '', usage: 'A', fuel: 'diesel', power: '', rcClass: '', mec: '', vn: '', vv: '', glass: '', crm: '1', damage: '', g: { inc: true, passengers: '1' } });
  const sample = () => Object.assign(blank(), { name: 'Véhicule exemple', power: '7', mec: '2024-03-15', vn: nf0.format(250000), vv: nf0.format(210000), glass: nf0.format(10000), damage: 'T3', g: { inc: true, vol: true, bdg: true, passengers: '1' } });
  function fresh() {
    const t = iso(new Date());
    return { q: { customer: '', contact: '', ref: `DEV-${t.slice(0, 4)}-001`, date: t, effect: t }, params: Object.assign({}, E.DEFAULT_PARAMS), vehicles: [sample()] };
  }
  function clean(v) {
    const b = blank();
    for (const k of Object.keys(b)) if (k !== 'id' && k !== 'g' && v && v[k] != null) b[k] = String(v[k]);
    b.g = Object.assign({}, v && typeof v.g === 'object' ? v.g : {});
    return b;
  }
  function load() {
    const s = fresh();
    try {
      const o = JSON.parse(localStorage.getItem(KEY));
      if (o && Array.isArray(o.vehicles)) {
        for (const k of Object.keys(s.q)) if (o.q && typeof o.q[k] === 'string') s.q[k] = o.q[k];
        for (const k of Object.keys(s.params)) if (o.params && Number.isFinite(o.params[k]) && o.params[k] >= 0) s.params[k] = o.params[k];
        s.vehicles = o.vehicles.map(clean);
      }
    } catch (_) { /* stockage indisponible ou illisible : devis neuf */ }
    return s;
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { /* navigation privée */ } };

  let S = load(), openId = S.vehicles.length === 1 ? S.vehicles[0].id : null, fleet;
  let claim = 60000; // montant de sinistre utilisé pour comparer les Tierces
  const view = { q: '', key: '', dir: 1, bad: false };
  let order = [];
  const veh = (id) => S.vehicles.find((v) => v.id === Number(id));
  const title = (v, i) => v.name || `Véhicule ${i + 1}`;

  // ------------------------------------------------------------ Éditeur de véhicule
  const field = (k, label, inner, cls = '') => `<label class="f ${cls}" data-f="${k}">${label}${inner}<span class="msg"></span></label>`;
  const input = (v, k, extra = '') => `<input data-k="${k}" value="${esc(v[k])}" autocomplete="off" ${extra}>`;
  const select = (v, k, opts) => `<select data-k="${k}">${opts.map(([val, t, off]) => `<option value="${val}" ${String(v[k]) === String(val) ? 'selected' : ''} ${off ? 'disabled' : ''}>${t}</option>`).join('')}</select>`;
  const num = 'inputmode="decimal"';

  // Une option incompatible reste décochable si elle était déjà cochée.
  function check(v, k, label, sub, off) {
    return `<label class="opt ${off ? 'off' : ''}" data-f="${k}"><input type="checkbox" data-g="${k}" ${v.g[k] ? 'checked' : ''} ${off && !v.g[k] ? 'disabled' : ''}><span>${label}<small>${sub}</small><span class="msg"></span></span></label>`;
  }

  const TYPES = [['', 'Aucune', 'RC et garanties seules'], ['T', 'Tierce', 'Tous dommages, même responsable'], ['DTA', 'Collision déplafonnée', 'Jusqu’à la valeur vénale'], ['C', 'Collision plafonnée', 'De 10 000 à 50 000 DH']];
  const typeOf = (d) => (d === 'DTA' ? 'DTA' : d ? d[0] : '');
  const coverName = (d) => (d === 'DTA' ? 'Collision déplafonnée' : d[0] === 'T' ? `Tierce ${d[1]}` : d[0] === 'C' ? `Collision ${d[1]}` : 'Aucune');
  const isOld = (v) => { const a = E.ageAt(v.mec, S.q.effect); return a !== null && a >= E.MAX_AGE; };

  /** Coût annuel TTC de la couverture seule. null si le véhicule est incomplet. */
  function coverCost(v, damage) {
    const price = (d) => E.computeVehicle(Object.assign({}, v, { damage: d, g: {} }), S.q.effect, S.params);
    const a = price(''), b = price(damage);
    return a.ok && b.ok ? E.round2(b.ttc - a.ttc) : null;
  }

  function cover(v) {
    const type = typeOf(v.damage), old = isOld(v);
    const cards = TYPES.map(([k, name, sub]) => {
      const off = k === 'T' && old;
      return `<label class="ctype ${off ? 'off' : ''}"><input type="radio" name="ctype" data-type="${k}" ${k === type ? 'checked' : ''} ${off && type !== 'T' ? 'disabled' : ''}><span><b>${name}</b><small>${off ? 'Véhicules de moins de 7 ans' : sub}</small><em data-from="${k}"></em></span></label>`;
    }).join('');
    const radio = (code) => `<input type="radio" name="formula" data-k="damage" value="${code}" ${v.damage === code ? 'checked' : ''} ${old && type === 'T' ? 'disabled' : ''}>`;
    let rows = '';
    if (type === 'T') {
      rows = `<div class="claim"><label for="claim">Comparer pour des dommages de <output id="claimOut"></output></label><input type="range" id="claim" min="5000" step="5000"></div>
        <div class="forms t"><div class="fh"><span></span><span>Formule</span><span class="n">Coût par an</span><span>Franchise</span><span class="n">À charge du client</span><span class="n">Seuil de risque</span></div>
        ${E.TIERCE.map((f) => `<label class="form">${radio('T' + f.id)}<b>Tierce ${f.id}</b><span class="n cost" data-cost="T${f.id}"></span><span class="ded">${E.dedText(f).replace(' des dommages', '')}</span><span class="n" data-l="À charge" data-ded="${f.id}"></span><span class="n" data-l="Seuil" data-be="${f.id}"></span></label>`).join('')}</div>
        <p class="note">Seuil de risque : la formule revient moins cher que la Tierce 1 tant que la probabilité annuelle d’un tel sinistre reste sous ce pourcentage. Calcul pour un sinistre par an au plus, hors malus.</p>`;
    } else if (type === 'C') {
      rows = `<div class="forms c"><div class="fh"><span></span><span>Formule</span><span class="n">Coût par an</span><span class="n">Plafond</span><span>Franchise</span></div>
        ${E.COLLISION.map((f) => `<label class="form">${radio('C' + f.id)}<b>Collision ${f.id}</b><span class="n cost" data-cost="C${f.id}"></span><span class="n" data-l="Plafond">${nf0.format(f.limit)} DH</span><span class="ded">5 % (min 500 DH)</span></label>`).join('')}</div>`;
    } else if (type === 'DTA') rows = `<p class="note">Franchise : ${E.dedText(E.DTA)}. Limite : valeur vénale du véhicule.</p>`;
    return `<section data-f="damage" class="cover"><h3>Dommages au véhicule</h3><div class="ctypes" role="radiogroup" aria-label="Type de couverture">${cards}</div>${rows}<p class="msg"></p></section>`;
  }

  /** Remplit les montants sans recréer les boutons. */
  function fillCover(v) {
    const box = document.querySelector('.cover');
    if (!box) return;
    const plus = (n) => (n === null ? '—' : `+ ${money(n)}`);
    const min = (codes) => { const c = codes.map((x) => coverCost(v, x)).filter((x) => x !== null); return c.length ? Math.min(...c) : null; };
    const from = { T: min(E.TIERCE.map((f) => 'T' + f.id)), DTA: coverCost(v, 'DTA'), C: min(E.COLLISION.map((f) => 'C' + f.id)) };
    box.querySelectorAll('[data-from]').forEach((e) => {
      const k = e.dataset.from, n = from[k];
      e.textContent = !k ? '' : n == null ? '' : k === 'DTA' ? plus(n) : `dès ${plus(n)}`;
    });
    box.querySelectorAll('[data-cost]').forEach((e) => { e.textContent = plus(coverCost(v, e.dataset.cost)); });
    const range = $('claim');
    if (!range) return;
    range.max = Math.max(5000, Math.floor((E.parseAmount(v.vn) || 300000) / 5000) * 5000);
    range.value = claim;
    const amount = Number(range.value);
    $('claimOut').textContent = money(amount);
    for (const r of E.compareTierce(v, S.q.effect, S.params, amount)) {
      box.querySelector(`[data-ded="${r.id}"]`).textContent = money(r.ded);
      box.querySelector(`[data-be="${r.id}"]`).textContent = r.id === 1 ? 'Référence' : !r.ok ? '—' : r.breakEven === null ? 'Même franchise' : r.breakEven >= 1 ? 'Toujours mieux' : pct(r.breakEven * 100, 1);
    }
  }

  // Garanties réservées aux véhicules de moins de 7 ans, hors Tierce.
  const YOUNG = { rachat: 'Rachat de vétusté', perte: 'Perte financière' };
  function youngCheck(v, k) {
    const age = E.ageAt(v.mec, S.q.effect), old = age !== null && age >= E.MAX_AGE;
    return check(v, k, YOUNG[k], old ? 'Véhicules de moins de 7 ans' : `${pct(E.RATES[k] * 100)} de la valeur à neuf`, old);
  }

  function editor(v) {
    const a = v.usage === 'A', t = typeOf(v.damage) === 'T';
    const rc = E.RC_POWER[v.usage]
      ? field('fuel', 'Carburant', select(v, 'fuel', (v.fuel ? [] : [['', 'Choisir…']]).concat([['diesel', 'Diesel'], ['essence', 'Essence']]))) + field('power', 'Puissance fiscale (CV)', input(v, 'power', 'inputmode="numeric"'))
      : field('rcClass', 'Classe', select(v, 'rcClass', [['', 'Choisir…']].concat(E.RC_CLASS[v.usage].map((c) => [c.id, c.label]))), 'w2');
    const R = E.RATES, p = (r) => pct(r * 100);
    const assist = check(v, 'assistance', 'Assistance', `${money(S.params.assistance)} TTC`);
    return `<div class="vb">
      <section><div class="fields">
        ${field('name', 'Marque et modèle', input(v, 'name'), 'w2')}
        ${field('plate', 'Immatriculation', input(v, 'plate'))}
        ${field('mec', 'Mise en circulation', input(v, 'mec', 'type="date"'))}
        ${field('usage', 'Usage', select(v, 'usage', Object.entries(E.USAGES).map(([k, u]) => [k, u.label])))}
        ${rc}
        ${field('crm', 'CRM', input(v, 'crm', num))}
        ${a ? field('vn', 'Valeur à neuf (DH)', input(v, 'vn', num)) + field('vv', 'Valeur vénale (DH)', input(v, 'vv', num)) + field('glass', 'Valeur des glaces (DH)', input(v, 'glass', num)) : ''}
      </div></section>
      ${a ? cover(v) : ''}
      <section><h3>Garanties</h3>${a ? `
        <div class="sel2">
          <label class="f" data-f="passengers">Protection des passagers<select data-g="passengers"><option value="">Aucune</option>${E.PASSENGERS.map((f) => `<option value="${f.id}" ${String(v.g.passengers) === String(f.id) ? 'selected' : ''}>Formule ${f.id} – décès ${nf0.format(f.death)} DH – ${f.prime ? money(f.prime) : 'offerte'}</option>`).join('')}</select><span class="msg"></span></label>
        </div>
        <div class="opts">
          ${check(v, 'inc', 'Incendie', 'Gratuit')}
          ${check(v, 'vol', 'Vol', `${p(R.vol)} de la valeur vénale`)}
          ${check(v, 'bdg', 'Bris de glaces', `${p(R.bdg)} de la valeur des glaces`)}
          ${check(v, 'inond', 'Inondations', t ? `${p(R.inond)} de la valeur à neuf` : 'Avec une formule Tierce', !t)}
          ${check(v, 'vaneuf', 'Valeur à neuf', t ? `${p(R.vaneuf)} de la valeur à neuf` : 'Avec une formule Tierce', !t)}
          ${youngCheck(v, 'rachat')}
          ${youngCheck(v, 'perte')}
          ${assist}
        </div>` : `<div class="opts">${assist}</div>`}</section>
      <section><h3>Détail de la prime</h3><div class="scroll" data-detail></div></section>
      <div class="vfoot"><button class="btn link" data-act="dup">Dupliquer</button><button class="btn link del" data-act="del">Supprimer</button></div>
    </div>`;
  }

  function detail(r) {
    if (!r.ok) return `<p class="note warn" style="margin:0">${r.errors.map((e) => esc(e.msg)).join('<br>')}</p>`;
    const P = S.params, row = (l, m, n) => `<tr><td>${l}</td><td class="muted">${m}</td><td class="n">${n}</td></tr>`;
    return `<table><thead><tr><th>Poste</th><th>Base ou franchise</th><th class="n">Montant (DH)</th></tr></thead><tbody>
      ${row('Responsabilité civile', `Grille ${nf.format(r.base)}${P.rcUplift ? ` + ${pct(P.rcUplift, 1)}` : ''} × CRM ${nf.format(r.crm)}`, nf.format(r.rc))}
      ${r.lines.map((l) => row(esc(l.label), l.ded === 'Sans' ? 'Sans franchise' : l.ded === '—' ? '' : `Franchise ${esc(l.ded)}`, l.amount ? nf.format(l.amount) : 'Offert')).join('')}
      ${row('EV CAT', `${pct(P.evRC, 1)} RC + ${pct(P.evGA, 1)} garanties`, nf.format(r.ev))}
      ${row('<b>Prime nette HT</b>', '', `<b>${nf.format(r.net)}</b>`)}
      ${row('Taxes', `${pct(P.taxRC, 1)} RC + ${pct(P.taxGA, 1)} garanties et EV CAT`, nf.format(r.tax))}
      ${row('Frais fixes', '', nf.format(r.fee))}
      ${r.assistance ? row('Assistance', '', nf.format(r.assistance)) : ''}
      <tr class="tot"><td colspan="2">Prime TTC</td><td class="n">${nf.format(r.ttc)}</td></tr></tbody></table>
      ${r.warnings.map((w) => `<p class="note">${esc(w)}</p>`).join('')}`;
  }

  // ------------------------------------------------------------ Rendu
  const SORT = {
    name: (v, i) => title(v, i).toLowerCase(), usage: (v) => v.usage,
    age: (v, i) => { const a = fleet.items[i].age; return a === null ? -1 : a; },
    cover: (v) => coverName(v.damage), price: (v, i) => (fleet.items[i].ok ? fleet.items[i].ttc : -1)
  };
  /** L'ordre n'est recalculé qu'à la demande : une ligne ne bouge pas pendant qu'on la modifie. */
  function reorder() {
    fleet = E.computeFleet(S.vehicles, S.q.effect, S.params);
    if (view.bad && !fleet.invalid) view.bad = false;
    const q = norm(view.q);
    let list = S.vehicles.map((v, i) => ({ v, i })).filter(({ v, i }) => v.id === openId || ((!view.bad || !fleet.items[i].ok) && (!q || norm(title(v, i) + v.plate).includes(q))));
    if (view.key) {
      const k = SORT[view.key];
      list = list.map((x) => ({ ...x, s: k(x.v, x.i) })).sort((a, b) => view.dir * (typeof a.s === 'string' ? a.s.localeCompare(b.s, 'fr', { numeric: true }) : a.s - b.s) || a.i - b.i);
    }
    order = list.map((x) => x.v.id);
  }
  const row = (v) => {
    const o = v.id === openId;
    return `<article class="veh ${o ? 'open' : ''}" data-id="${v.id}"><button class="vh" data-act="toggle" aria-expanded="${o}"><i class="chev"></i><span class="vn"><b data-t></b><span class="vd" data-d></span></span><span class="col" data-u></span><span class="col n" data-a></span><span class="col" data-c></span><span class="vp" data-p></span></button>${o ? editor(v) : ''}</article>`;
  };
  function drawVehicles() {
    const many = S.vehicles.length > 1, head = [['name', 'Véhicule', 'vn'], ['usage', 'Usage', 'col'], ['age', 'Âge', 'col n'], ['cover', 'Dommages', 'col'], ['price', 'Prime TTC', 'n']];
    $('tools').hidden = S.vehicles.length < 4;
    $('vhead').hidden = !many || !order.length;
    $('vhead').innerHTML = '<span></span>' + head.map(([k, l, c]) => `<button class="${c}" data-sort="${k}" aria-label="Trier par ${l.toLowerCase()}">${l}<i>${view.key === k ? (view.dir > 0 ? '↑' : '↓') : ''}</i></button>`).join('');
    $('vehicles').innerHTML = !S.vehicles.length ? '<p class="empty">Aucun véhicule. Ajoutez-en un ou importez une flotte au format CSV.</p>'
      : !order.length ? '<p class="empty">Aucun véhicule ne correspond à cette recherche.</p>' : order.map((id) => row(veh(id))).join('');
    update();
  }
  const refresh = () => { reorder(); drawVehicles(); };
  /** Redessine le seul véhicule ouvert, puis rend le focus au même champ. */
  function redrawOpen(sel) {
    document.querySelector('.veh.open').outerHTML = row(veh(openId));
    update();
    const n = sel && document.querySelector('.vb ' + sel);
    if (n) n.focus();
  }

  /** Met à jour les résultats sans toucher aux champs : la saisie garde le focus. */
  function update() {
    fleet = E.computeFleet(S.vehicles, S.q.effect, S.params);
    S.vehicles.forEach((v, i) => {
      const r = fleet.items[i], el = document.querySelector(`.veh[data-id="${v.id}"]`);
      if (!el) return;
      el.querySelector('[data-t]').textContent = title(v, i);
      const age = r.age !== null && r.age >= 0 ? years(r.age) : '', dmg = v.usage === 'A' && v.damage ? coverName(v.damage) : '';
      const others = r.lines.filter((l) => l.amount && !['TIERCE', 'DTA', 'DC'].includes(l.code)).map((l) => l.label.replace('Protection des passagers', 'Passagers')).join(', ');
      el.querySelector('[data-d]').innerHTML = [esc(v.plate), `<span class="nar">${[E.USAGES[v.usage].short, age, dmg].filter(Boolean).join(' · ')}</span>`, `<span class="wid">${others || (dmg ? '' : 'RC seule')}</span>`].filter((x) => x && !/><\/span>$/.test(x)).join('<i class="sep"> · </i>');
      el.querySelector('[data-u]').textContent = E.USAGES[v.usage].short;
      el.querySelector('[data-a]').textContent = age || '—';
      el.querySelector('[data-c]').textContent = dmg || '—';
      el.querySelector('[data-p]').innerHTML = r.ok ? money(r.ttc) : '<span class="todo">À compléter</span>';
      const d = el.querySelector('[data-detail]');
      if (d) d.innerHTML = detail(r);
      el.querySelectorAll('.vb [data-f]').forEach((f) => {
        const e = r.errors.find((x) => x.field === f.dataset.f);
        f.classList.toggle('bad', !!e);
        f.querySelector('.msg').textContent = e ? e.msg : '';
      });
    });
    const t = fleet.totals, n = S.vehicles.length;
    $('count').textContent = n ? `(${n})` : '';
    $('ttc').textContent = $('mttc').textContent = money(t.ttc);
    $('badBtn').hidden = !fleet.invalid && !view.bad;
    $('badBtn').textContent = `À compléter (${fleet.invalid})`;
    $('badBtn').setAttribute('aria-pressed', view.bad);
    $('ttcSub').textContent = fleet.valid > 1 ? `${fleet.valid} véhicules, ${money(t.ttc / fleet.valid)} en moyenne` : fleet.valid ? '1 véhicule' : 'Aucun véhicule complet';
    const parts = [['rc', 'Responsabilité civile', t.rc], ['ga', 'Garanties', t.ga], ['ev', 'EV CAT', t.ev], ['tax', 'Taxes', t.tax], ['fee', 'Frais et assistance', E.round2(t.fee + t.assistance)]];
    const share = (x) => (t.ttc ? pct(x / t.ttc * 100, 1) : '');
    $('seg').innerHTML = parts.filter((p) => p[2] > 0).map((p) => `<i style="flex:${p[2]} 0 0;background:var(--${p[0]})" title="${p[1]} : ${money(p[2])} (${share(p[2])})"></i>`).join('');
    $('seg').setAttribute('aria-label', parts.map((p) => `${p[1]} ${money(p[2])}`).join(', '));
    $('break').innerHTML = parts.map((p) => `<tr><td><i class="dot" style="background:var(--${p[0]})"></i>${p[1]}</td><td class="n">${nf.format(p[2])}</td></tr>`).join('');
    $('invalidNote').hidden = !fleet.invalid;
    $('invalidText').textContent = fleet.invalid > 1 ? `${fleet.invalid} véhicules à compléter ne sont pas comptés dans ce total.` : '1 véhicule à compléter n’est pas compté dans ce total.';
    $('paramNote').hidden = Object.keys(E.DEFAULT_PARAMS).every((k) => S.params[k] === E.DEFAULT_PARAMS[k]);
    if (veh(openId)) fillCover(veh(openId));
    drawClient();
    drawPrint();
    save();
  }

  function drawClient() {
    const q = S.q;
    $('clientLine').innerHTML = `<b>${esc(q.customer || 'Client non renseigné')}</b><span>${[q.contact, q.ref, `Effet le ${frDate(q.effect)}`].filter(Boolean).map(esc).join(' · ')}</span>`;
  }
  function openClient(on) {
    $('clientForm').hidden = $('clientTitle').hidden = !on; $('clientLine').hidden = on;
    const b = $('clientBtn'); b.textContent = on ? 'Réduire' : 'Modifier'; b.setAttribute('aria-expanded', on);
  }

  const PARAMS = [['taxRC', 'Taxes sur la RC (%)', 100], ['taxGA', 'Taxes garanties et EV CAT (%)', 100], ['evRC', 'EV CAT sur la RC (%)', 100], ['evGA', 'EV CAT sur les garanties (%)', 100], ['fee', 'Frais par véhicule (DH)', 1e5], ['assistance', 'Assistance (DH TTC)', 1e5], ['rcUplift', 'Majoration grille RC (%)', 100]];
  function drawParams() {
    $('paramFields').innerHTML = PARAMS.map(([k, l]) => `<label class="f">${l}<input data-p="${k}" inputmode="decimal" autocomplete="off" value="${nf0.format(S.params[k])}"><span class="msg"></span></label>`).join('');
  }

  function drawTariff() {
    const cls = (i, a) => (i === a.length - 1 ? ' class="n"' : '');
    const tb = (h, rows) => `<div class="scroll"><table><thead><tr>${h.map((x, i) => `<th${cls(i, h)}>${x}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x, i) => `<td${cls(i, r)}>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const bands = (g) => g.map((b, i) => {
      const lo = i ? g[i - 1].max + 1 : 0;
      return b.max === Infinity ? `${lo} CV et plus` : !i ? `Jusqu’à ${b.max} CV` : lo === b.max ? `${lo} CV` : `${lo} à ${b.max} CV`;
    });
    const power = (u) => { const a = E.RC_POWER[u], x = bands(a.essence), y = bands(a.diesel); return a.essence.map((b, i) => [x[i], y[i], nf.format(b.prime)]); };
    const classes = (u) => E.RC_CLASS[u].map((c) => [c.label, nf.format(c.prime)]);
    const R = E.RATES, p = (r) => pct(r * 100);
    $('tariff').innerHTML = `<h2>Tarif appliqué (HT)</h2>
      <h3>RC, usage A – Tourisme, CRM 1</h3>${tb(['Essence', 'Diesel', 'Prime (DH)'], power('A'))}
      <h3>RC, usage C1 – Utilitaire jusqu’à 3,5 t, CRM 1</h3>${tb(['Essence', 'Diesel', 'Prime (DH)'], power('C1'))}
      <h3>RC, usage C2 – Utilitaire plus de 3,5 t, CRM 1</h3>${tb(['Classe', 'Prime (DH)'], classes('C2'))}
      <h3>RC, usage E – 2 ou 3 roues, CRM 1</h3>${tb(['Classe', 'Prime (DH)'], classes('E'))}
      <h3>Garanties, usage A (Annexe 1)</h3>${tb(['Garantie', 'Franchise', 'Base ou limite', 'Tarif'], [
        ['Défense et recours', 'Sans', 'Plafond 10 000 DH', 'Gratuit'],
        ['Incendie', 'Sans', 'Valeur vénale', 'Gratuit'],
        ['Vol', '5 % des dommages', 'Valeur vénale', p(R.vol)],
        ['Bris de glaces', '5 % des dommages (min 300 DH)', 'Valeur déclarée des glaces (min 5 000 DH)', p(R.bdg)],
        ...E.TIERCE.map((f) => [`Tierce – formule ${f.id}`, E.dedText(f), 'Valeur à neuf, moins de 7 ans', p(f.rate)]),
        ['Dommages collision déplafonnée', E.dedText(E.DTA), 'Valeur vénale', p(E.DTA.rate)],
        ...E.COLLISION.map((f) => [`Dommages collision – formule ${f.id}`, '5 % des dommages (min 500 DH)', `Plafond ${nf0.format(f.limit)} DH`, money(f.prime)]),
        ['Inondations', 'Celle de la Tierce', 'Valeur à neuf', p(R.inond)],
        ['Valeur à neuf', 'Celle de la Tierce', 'Valeur à neuf', p(R.vaneuf)],
        ['Rachat de vétusté', 'Sans', 'Valeur à neuf, moins de 7 ans', p(R.rachat)],
        ['Perte financière', 'Sans', 'Valeur à neuf, moins de 7 ans', p(R.perte)],
        ...E.PASSENGERS.map((f) => [`Protection des passagers – formule ${f.id}`, '—', `Décès ${nf0.format(f.death)}, IPP ${nf0.format(f.disability)}, FM ${nf0.format(f.medical)} DH`, f.prime ? money(f.prime) : 'Offerte'])
      ])}`;
  }

  function drawPrint() {
    const q = S.q, t = fleet.totals, L = (a, b) => `<div><span class="muted">${a}</span> ${esc(b)}</div>`;
    const cells = (x) => [x.net, x.tax, x.fee + x.assistance, x.ttc].map((y) => `<td class="n">${nf.format(y)}</td>`).join('');
    const summaryRow = (v, i) => { const r = fleet.items[i]; return `<tr><td>${esc(title(v, i))}</td><td>${esc(v.plate || '—')}</td><td>${esc(v.usage)}</td>${r.ok ? cells(r) : '<td colspan="4">À compléter</td>'}</tr>`; };
    const block = (v, i) => {
      const r = fleet.items[i];
      if (!r.ok) return '';
      return `<div class="pv"><h2>${esc(title(v, i))}${v.plate ? ' – ' + esc(v.plate) : ''}</h2><table><thead><tr><th>Garantie</th><th>Franchise</th><th>Limite</th><th class="n">Prime HT (DH)</th></tr></thead><tbody>
        <tr><td>Responsabilité civile</td><td>—</td><td>CRM ${nf.format(r.crm)}</td><td class="n">${nf.format(r.rc)}</td></tr>
        ${r.lines.map((l) => `<tr><td>${esc(l.label)}</td><td>${esc(l.ded)}</td><td>${esc(l.limit)}</td><td class="n">${l.amount ? nf.format(l.amount) : 'Offert'}</td></tr>`).join('')}
        <tr><td>EV CAT</td><td></td><td></td><td class="n">${nf.format(r.ev)}</td></tr></tbody></table></div>`;
    };
    $('printDoc').innerHTML = `<div class="ph"><div><h1>Devis d’assurance automobile</h1><p><b>${esc(q.customer || '—')}</b><br>${esc(q.contact)}</p></div>
      <div>${L('Devis n°', q.ref)}${L('Date', frDate(q.date))}${L('Date d’effet', frDate(q.effect))}${L('Valable jusqu’au', frDate(plusDays(q.date, 15)))}</div></div>
      ${fleet.invalid ? `<p><b>Devis incomplet : ${fleet.invalid} véhicule(s) non tarifé(s).</b></p>` : ''}
      <table><thead><tr><th>Véhicule</th><th>Immatriculation</th><th>Usage</th><th class="n">Prime nette HT</th><th class="n">Taxes</th><th class="n">Frais et assistance</th><th class="n">Prime TTC</th></tr></thead><tbody>
      ${S.vehicles.map(summaryRow).join('')}<tr class="tot"><td colspan="3">Total</td>${cells(t)}</tr></tbody></table>
      <p class="pt">Prime TTC annuelle : ${money(t.ttc)}</p>
      ${S.vehicles.map(block).join('')}
      <p class="note">Simulation indicative, valable 15 jours. Garanties et franchises soumises aux conditions générales du contrat. Les taxes comprennent la taxe sur les contrats d’assurances et les taxes parafiscales.</p>`;
  }

  // ------------------------------------------------------------ CSV
  const COLS = ['Marque', 'Immatriculation', 'Usage', 'Carburant', 'Puissance', 'Classe', 'Mise en circulation', 'Valeur à neuf', 'Valeur vénale', 'Valeur glaces', 'CRM', 'Dommages', 'Passagers', 'Garanties'];
  const REQUIRED = ['Marque', 'Usage', 'Carburant', 'Puissance', 'Mise en circulation', 'Valeur à neuf', 'Valeur vénale'];
  const KEYS = ['name', 'plate', 'usage', 'fuel', 'power', 'rcClass', 'mec', 'vn', 'vv', 'glass', 'crm', 'damage'];
  const FLAGS = ['inc', 'vol', 'bdg', 'inond', 'vaneuf', 'rachat', 'perte', 'assistance'];
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

  function toCSV() {
    // Une apostrophe neutralise les cellules qu'Excel interpréterait comme des formules.
    const cell = (x) => { let s = String(x == null ? '' : x); if (/^[=+@\t\r-]/.test(s)) s = "'" + s; return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = S.vehicles.map((v) => KEYS.map((k) => v[k]).concat(v.g.passengers || '', FLAGS.filter((f) => v.g[f]).join(' ')));
    return '﻿' + [COLS].concat(rows).map((r) => r.map(cell).join(';')).join('\r\n');
  }
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const head = text.split(/\r?\n/, 1)[0], sep = head.split(';').length >= head.split(',').length ? ';' : ',';
    const rows = [];
    let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c !== '"') cur += c;
        else if (text[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else if (c === '"') q = true;
      else if (c === sep) { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    row.push(cur); rows.push(row);
    return rows.filter((r) => r.some((c) => c.trim()));
  }
  function fromCSV(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) throw new Error('Le fichier ne contient aucun véhicule.');
    const head = rows[0].map(norm), at = COLS.map((c) => head.indexOf(norm(c)));
    const missing = REQUIRED.filter((c) => !head.includes(norm(c)));
    if (missing.length) throw new Error(`Colonnes manquantes : ${missing.join(', ')}. Exportez un devis pour obtenir le modèle.`);
    return rows.slice(1).map((r, n) => {
      const c = at.map((i) => (i < 0 ? '' : (r[i] || '').trim().replace(/^'(?=[=+@-])/, ''))), v = blank();
      KEYS.forEach((k, i) => { v[k] = c[i]; });
      v.usage = v.usage.toUpperCase();
      if (!E.USAGES[v.usage]) throw new Error(`Ligne ${n + 2} : usage « ${c[2]} » inconnu. Utilisez A, C1, C2 ou E.`);
      const f = norm(v.fuel);
      v.fuel = /^(d|diesel|gasoil)$/.test(f) ? 'diesel' : /^(e|essence)$/.test(f) ? 'essence' : '';
      v.power = v.power.replace(/\s*cv$/i, '');
      const d = E.parseDate(v.mec);
      v.mec = d ? iso(new Date(d[0], d[1] - 1, d[2])) : '';
      v.crm = v.crm || '1';
      v.damage = v.damage.toUpperCase();
      const flags = c[13].toLowerCase().split(/[\s,]+/);
      v.g = { passengers: c[12] };
      FLAGS.forEach((k) => { if (flags.includes(k)) v.g[k] = true; });
      return v;
    });
  }
  const decode = (buf) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (_) { return new TextDecoder('windows-1252').decode(buf); } };
  async function importFile(file) {
    try {
      const list = fromCSV(decode(await file.arrayBuffer()));
      if (S.vehicles.length && !confirm(`Remplacer les véhicules du devis par ceux du fichier (${list.length}) ?`)) return;
      S.vehicles = list; openId = null; view.q = $('search').value = ''; view.bad = false; view.key = ''; refresh();
      toast(`Véhicules importés : ${list.length}${fleet.invalid ? `, dont ${fleet.invalid} à compléter` : ''}.`);
    } catch (err) { toast(err.message); }
  }

  // ------------------------------------------------------------ Actions
  let timer;
  function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 4500); }
  function drawAll() {
    document.querySelectorAll('[data-q]').forEach((i) => { i.value = S.q[i.dataset.q]; });
    drawParams(); openClient(!S.q.customer); refresh();
  }
  const summary = () => [`Devis ${S.q.ref}${S.q.customer ? ' – ' + S.q.customer : ''}`, `Date d’effet : ${frDate(S.q.effect)}`, '',
    ...S.vehicles.map((v, i) => { const r = fleet.items[i]; return `${i + 1}. ${title(v, i)}${v.plate ? ` (${v.plate})` : ''} : ${r.ok ? money(r.ttc) : 'à compléter'}`; }),
    '', `Total TTC : ${money(fleet.totals.ttc)}`].join('\n');

  const ACT = {
    toggle(id) { openId = openId === id ? null : id; refresh(); const b = document.querySelector(`.veh[data-id="${id}"] .vh`); if (b) b.focus(); },
    add() { const v = blank(); S.vehicles.push(v); openId = v.id; refresh(); document.querySelector('.vb [data-k=name]').focus(); },
    dup(id) { const i = S.vehicles.findIndex((v) => v.id === id), c = clean(S.vehicles[i]); c.plate = ''; S.vehicles.splice(i + 1, 0, c); openId = c.id; refresh(); toast('Véhicule dupliqué. Saisissez sa nouvelle immatriculation.'); },
    del(id) { if (!confirm('Supprimer ce véhicule ?')) return; S.vehicles = S.vehicles.filter((v) => v.id !== id); openId = null; refresh(); },
    reset() { if (!confirm('Commencer un nouveau devis ? Le devis actuel sera effacé.')) return; const p = S.params; S = fresh(); S.params = p; openId = S.vehicles[0].id; view.q = $('search').value = ''; view.bad = false; view.key = ''; drawAll(); },
    defaults() { S.params = Object.assign({}, E.DEFAULT_PARAMS); drawParams(); drawVehicles(); toast('Valeurs par défaut rétablies.'); },
    print() { if (fleet.invalid || !fleet.valid) return toast('Complétez tous les véhicules avant d’imprimer.'); window.print(); },
    copy() { (navigator.clipboard ? navigator.clipboard.writeText(summary()) : Promise.reject()).then(() => toast('Résumé copié.'), () => toast('Copie impossible dans ce navigateur.')); },
    client() { openClient($('clientForm').hidden); },
    bad() { view.bad = !view.bad; openId = null; refresh(); },
    showbad() { const i = fleet.items.findIndex((r) => !r.ok); if (i < 0) return; openId = S.vehicles[i].id; refresh(); document.querySelector('.veh.open').scrollIntoView({ block: 'start' }); document.querySelector('.veh.open .vh').focus({ preventScroll: true }); },
    sum() { showTab(tabs[0]); document.querySelector('.sum').scrollIntoView({ block: 'start' }); },
    import() { $('file').click(); },
    export() { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([toCSV()], { type: 'text/csv;charset=utf-8' })); a.href = u; a.download = `${(S.q.ref || 'devis').replace(/[^\w-]+/g, '_')}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }
  };
  $('vhead').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]');
    if (!b) return;
    const k = b.dataset.sort;
    if (view.key !== k) { view.key = k; view.dir = k === 'price' || k === 'age' ? -1 : 1; } else view.dir = -view.dir;
    refresh();
    $('vhead').querySelector(`[data-sort=${k}]`).focus();
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const c = b.closest('[data-id]');
    ACT[b.dataset.act](c ? Number(c.dataset.id) : null);
  });

  const tabs = [...document.querySelectorAll('[role=tab]')];
  const showTab = (n) => tabs.forEach((b) => { const on = b === n; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $('p-' + b.dataset.tab).hidden = !on; });
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => showTab(b));
    b.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; showTab(n); n.focus(); } });
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.q) { S.q[t.dataset.q] = t.value; update(); return; }
    if (t.id === 'search') { view.q = t.value; refresh(); return; }
    if (t.id === 'claim') { claim = Number(t.value); fillCover(veh(openId)); return; }
    if (t.dataset.type != null) return;
    if (t.dataset.p) {
      const n = E.parseAmount(t.value), max = PARAMS.find((p) => p[0] === t.dataset.p)[2], ok = t.value.trim() !== '' && n >= 0 && n <= max, f = t.closest('.f');
      f.classList.toggle('bad', !ok);
      f.querySelector('.msg').textContent = ok ? '' : `Entre 0 et ${nf0.format(max)}. Ancienne valeur conservée.`;
      if (ok) { S.params[t.dataset.p] = n; update(); }
      return;
    }
    const box = t.closest('.veh');
    if (!box) return;
    const v = veh(box.dataset.id);
    if (t.dataset.k) v[t.dataset.k] = t.value;
    if (t.dataset.g) v.g[t.dataset.g] = t.type === 'checkbox' ? t.checked : t.value;
    update();
  });

  document.addEventListener('change', (e) => {
    const t = e.target, k = t.dataset.k, g = t.dataset.g;
    if (t.id === 'file') { if (t.files[0]) importFile(t.files[0]); t.value = ''; return; }
    if (t.dataset.q === 'effect' || t.dataset.p) { drawVehicles(); return; }
    const box = t.closest('.veh');
    if (!box) return;
    const v = veh(box.dataset.id);
    if (t.dataset.type != null) {
      const k = t.dataset.type, lost = k === 'T' ? [] : ['inond', 'vaneuf'].filter((x) => v.g[x]);
      v.damage = k === 'T' || k === 'C' ? k + '1' : k;
      lost.forEach((x) => { v.g[x] = false; });
      redrawOpen(`[data-type="${k}"]`);
      if (lost.length) toast(`Retiré, car une Tierce est nécessaire : ${lost.map((x) => ({ inond: 'Inondations', vaneuf: 'Valeur à neuf' }[x])).join(', ')}.`);
      return;
    }
    if (['vn', 'vv', 'glass'].includes(k)) { const n = E.parseAmount(t.value); if (t.value.trim() && n >= 0) { t.value = nf0.format(n); v[k] = t.value; } }
    if (g === 'bdg' && t.checked && !v.glass.trim()) v.glass = nf0.format(E.BDG_MIN);
    // Une date se saisit segment par segment : on ne redessine que les garanties liées à l’âge.
    if (k === 'mec') {
      const f = box.querySelector('.cover');
      if (f) { f.outerHTML = cover(v); Object.keys(YOUNG).forEach((y) => { box.querySelector(`[data-f=${y}]`).outerHTML = youngCheck(v, y); }); }
      update(); return;
    }
    // Ces champs changent les options proposées : on redessine, puis on rend le focus.
    if (k === 'usage' || ['bdg', 'inond', 'vaneuf', 'rachat', 'perte'].includes(g)) {
      const a = document.activeElement && document.activeElement.dataset;
      redrawOpen(a && a.k ? `[data-k="${a.k}"]` : a && a.g ? `[data-g="${a.g}"]` : null);
    }
  });

  // La barre de prix mobile s'efface quand la synthèse est à l'écran.
  if (window.IntersectionObserver) new IntersectionObserver((x) => $('mbar').classList.toggle('away', x[0].isIntersecting), { rootMargin: '0px 0px -80px 0px' }).observe(document.querySelector('.sum'));

  drawTariff();
  drawAll();
})();
