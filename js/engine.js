/*
 * Moteur de tarification automobile (aucune dépendance, aucun accès au DOM).
 * Sources des taux : TARIF, Annexe 1 (garanties) et grille « TARIF RC » (RC).
 * Utilisable dans le navigateur (window.Engine) et dans Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- Tarif
  const USAGES = {
    A: { label: 'A – Tourisme', short: 'Tourisme' },
    C1: { label: 'C1 – Utilitaire jusqu’à 3,5 t', short: 'Utilitaire ≤ 3,5 t' },
    C2: { label: 'C2 – Utilitaire plus de 3,5 t', short: 'Utilitaire > 3,5 t' },
    E: { label: 'E – 2 ou 3 roues', short: '2/3 roues' }
  };

  // Prime RC annuelle HT de référence (CRM = 1). max : puissance fiscale incluse.
  const RC_POWER = {
    A: {
      essence: [{ max: 6, prime: 1840 }, { max: 8, prime: 2238 }, { max: 10, prime: 2429 }, { max: Infinity, prime: 3490 }],
      diesel: [{ max: 4, prime: 1840 }, { max: 5, prime: 2238 }, { max: 7, prime: 2429 }, { max: Infinity, prime: 3490 }]
    },
    C1: {
      essence: [{ max: 7, prime: 2704 }, { max: 10, prime: 4146 }, { max: Infinity, prime: 4172 }],
      diesel: [{ max: 5, prime: 2704 }, { max: 7, prime: 4146 }, { max: Infinity, prime: 4172 }]
    }
  };
  const RC_CLASS = {
    C2: [
      { id: '1', label: 'PTC jusqu’à 6 t', prime: 6133 },
      { id: '2', label: 'PTC de 6 à 12 t', prime: 6162 },
      { id: '3', label: 'PTC plus de 12 t', prime: 6775 }
    ],
    E: [
      { id: '1', label: '1 · jusqu’à 50 cm³, jusqu’à 60 km/h', prime: 602 },
      { id: '2', label: '2 · jusqu’à 50 cm³, plus de 60 km/h', prime: 1217 },
      { id: '3', label: '3 · 50 à 125 cm³', prime: 1581 },
      { id: '4', label: '4 · triporteur, jusqu’à 125 cm³', prime: 1091 },
      { id: '5', label: '5 · plus de 125 cm³, sans side-car', prime: 2216 },
      { id: '6', label: '6 · plus de 125 cm³, avec side-car', prime: 1883 }
    ]
  };

  // Tierce, Rachat de vétusté et Perte financière : véhicules de moins de 7 ans.
  const MAX_AGE = 7;
  const BDG_MIN = 5000;

  const TIERCE = [
    { id: 1, rate: 0.0054, dedRate: 0.03, dedMin: 2500 },
    { id: 2, rate: 0.0046, dedRate: 0.05, dedMin: 2500 },
    { id: 3, rate: 0.0040, dedRate: 0.10, dedMin: 3000 },
    { id: 4, rate: 0.0032, dedRate: 0.15, dedMin: 3500 },
    { id: 5, rate: 0.0022, dedRate: 0.20, dedMin: 4000 }
  ];
  const DTA = { rate: 0.0048, dedRate: 0.05, dedMin: 1000 };
  const COLLISION = [
    { id: 1, prime: 117, limit: 10000 },
    { id: 2, prime: 175.5, limit: 20000 },
    { id: 3, prime: 195, limit: 30000 },
    { id: 4, prime: 251.2, limit: 40000 },
    { id: 5, prime: 320, limit: 50000 }
  ];
  const PASSENGERS = [
    { id: 1, prime: 0, death: 50000, disability: 50000, medical: 10000 },
    { id: 2, prime: 95, death: 60000, disability: 60000, medical: 12000 },
    { id: 3, prime: 115, death: 70000, disability: 70000, medical: 14000 },
    { id: 4, prime: 150, death: 100000, disability: 100000, medical: 20000 },
    { id: 5, prime: 185, death: 120000, disability: 120000, medical: 20000 }
  ];
  const RATES = { vol: 0.0005, bdg: 0.01, inond: 0.001, vaneuf: 0.001, rachat: 0.0015, perte: 0.0015 };

  // Paramètres modifiables dans l'onglet « Paramètres ».
  const DEFAULT_PARAMS = {
    taxRC: 16.5, // % sur la RC
    taxGA: 15, // % sur garanties + EV CAT
    evRC: 3.5, // %
    evGA: 1.5, // %
    fee: 17, // DH par véhicule
    assistance: 136.18, // DH TTC par véhicule
    rcUplift: 0 // % de majoration de la grille RC
  };

  // ---------------------------------------------------------------- Outils
  const round2 = (x) => {
    const r = Math.round((Math.abs(x) + 1e-9) * 100) / 100;
    return x < 0 ? -r : r;
  };
  const sum = (list) => round2(list.reduce((a, b) => a + b, 0));

  /** Lit « 250 000,50 », « 250.000,50 », « 250,000.50 » ou 250000.5. NaN si illisible. */
  function parseAmount(raw) {
    if (typeof raw === 'number') return raw;
    let s = String(raw == null ? '' : raw).replace(/[\s\u00a0\u202f]|dhs?|mad/gi, '');
    if (s === '') return 0;
    const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) {
      const dec = comma > dot ? ',' : '.';
      s = s.split(dec === ',' ? '.' : ',').join('').replace(dec, '.');
    } else if (comma >= 0 || dot >= 0) {
      const sep = comma >= 0 ? ',' : '.';
      // Séparateur répété ou suivi de groupes de 3 chiffres : milliers.
      if (new RegExp('^-?[1-9]\\d{0,2}(\\' + sep + '\\d{3})+$').test(s)) s = s.split(sep).join('');
      else s = s.replace(sep, '.');
    }
    return /^-?\d*\.?\d+$|^-?\d+\.$/.test(s) ? Number(s) : NaN;
  }

  /** Accepte AAAA-MM-JJ ou JJ/MM/AAAA. Renvoie [a, m, j] ou null. */
  function parseDate(raw) {
    const s = String(raw == null ? '' : raw).trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s), p = null;
    if (m) p = [+m[1], +m[2], +m[3]];
    else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) p = [+m[3], +m[2], +m[1]];
    if (!p) return null;
    const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2] ? p : null;
  }

  /** Âge en années révolues à la date d'effet (et non à la date du jour). */
  function ageAt(mec, effect) {
    const a = parseDate(mec), b = parseDate(effect);
    if (!a || !b) return null;
    return b[0] - a[0] - (b[1] < a[1] || (b[1] === a[1] && b[2] < a[2]) ? 1 : 0);
  }

  function baseRC(v) {
    if (RC_POWER[v.usage]) {
      const grid = RC_POWER[v.usage][v.fuel], cv = Number(v.power);
      if (!grid || !(cv > 0)) return null;
      return grid.find((b) => cv <= b.max).prime;
    }
    const c = (RC_CLASS[v.usage] || []).find((x) => x.id === String(v.rcClass));
    return c ? c.prime : null;
  }

  const deductible = (f, damage) => Math.min(damage, Math.max(damage * f.dedRate, f.dedMin));
  const dh = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '\u202f');
  const dedText = (f) => `${Math.round(f.dedRate * 100)} % des dommages (min ${dh(f.dedMin)} DH)`;

  // ---------------------------------------------------------------- Calcul
  /**
   * v.damage : '' | 'T1'..'T5' (tierce) | 'DTA' | 'C1'..'C5' (dommages collision)
   * Renvoie { ok, errors, warnings, lines, ... }. ok = false : aucune prime n'est calculée.
   */
  function computeVehicle(v, effectDate, params) {
    const p = Object.assign({}, DEFAULT_PARAMS, params);
    const errors = [], warnings = [], lines = [];
    const isA = v.usage === 'A';
    const vn = parseAmount(v.vn), vv = parseAmount(v.vv), glass = parseAmount(v.glass);
    const crm = v.crm === '' || v.crm == null ? 1 : parseAmount(v.crm);
    const age = ageAt(v.mec, effectDate);
    const g = v.g || {};
    const damage = isA ? v.damage || '' : '';
    const err = (field, msg) => errors.push({ field, msg });

    // Contrôles de saisie
    if (!USAGES[v.usage]) err('usage', 'Usage inconnu.');
    for (const [k, x, n] of [['vn', vn, 'Valeur à neuf'], ['vv', vv, 'Valeur vénale'], ['glass', glass, 'Valeur des glaces']])
      if (isA && !(x >= 0)) err(k, `${n} : montant invalide.`);
    if (!(crm >= 0.5 && crm <= 3.5)) err('crm', 'Le CRM doit être compris entre 0,50 et 3,50.');
    if (!parseDate(effectDate)) err('effect', 'Date d’effet manquante ou invalide.');
    if (age !== null && age < 0) err('mec', 'La mise en circulation est postérieure à la date d’effet.');
    if (isA && vn > 0 && vv > vn) err('vv', 'La valeur vénale dépasse la valeur à neuf.');

    // Responsabilité civile
    const base = baseRC(v);
    if (base === null && USAGES[v.usage])
      err(RC_POWER[v.usage] ? 'power' : 'rcClass', RC_POWER[v.usage] ? 'Puissance fiscale requise pour la RC.' : 'Classe requise pour la RC.');
    const rc = base === null ? 0 : round2(base * (1 + p.rcUplift / 100) * crm);

    // Garanties annexes
    const add = (code, label, amount, ded, limit) => lines.push({ code, label, amount: round2(amount), ded, limit });
    const need = (x, field, what, label) => { if (x > 0) return true; err(field, `${what} requise pour « ${label} ».`); return false; };

    if (isA || v.usage === 'E') add('DR', 'Défense et recours', 0, 'Sans', isA ? '10\u202f000 DH' : '5\u202f000 DH');
    if (isA) {
      if (g.inc) add('INC', 'Incendie', 0, 'Sans', 'Valeur vénale');
      if (g.vol && need(vv, 'vv', 'Valeur vénale', 'Vol')) add('VOL', 'Vol', vv * RATES.vol, '5 % des dommages', 'Valeur vénale');
      if (g.bdg) {
        if (glass >= BDG_MIN) add('BDG', 'Bris de glaces', glass * RATES.bdg, '5 % des dommages (min 300 DH)', `${dh(Math.round(glass))} DH`);
        else err('glass', 'Bris de glaces : valeur déclarée minimale de 5\u202f000 DH.');
      }

      const tierce = damage[0] === 'T' ? TIERCE.find((f) => 'T' + f.id === damage) : null;
      const coll = damage[0] === 'C' ? COLLISION.find((f) => 'C' + f.id === damage) : null;
      if (damage && !tierce && !coll && damage !== 'DTA') err('damage', 'Formule de dommages inconnue.');
      if (tierce) {
        if (age === null) err('mec', 'Date de mise en circulation requise pour la Tierce.');
        else if (age >= MAX_AGE) err('damage', `Tierce réservée aux véhicules de moins de 7 ans (âge : ${age} ans).`);
        if (need(vn, 'vn', 'Valeur à neuf', 'Tierce')) add('TIERCE', `Tierce – formule ${tierce.id}`, vn * tierce.rate, dedText(tierce), 'Valeur à neuf');
      }
      if (damage === 'DTA' && need(vv, 'vv', 'Valeur vénale', 'Dommages collision déplafonnée'))
        add('DTA', 'Dommages collision déplafonnée', vv * DTA.rate, dedText(DTA), 'Valeur vénale');
      if (coll) add('DC', `Dommages collision – formule ${coll.id}`, coll.prime, '5 % des dommages (min 500 DH)', `${dh(coll.limit)} DH`);

      for (const [k, code, label, ded] of [
        ['inond', 'INOND', 'Inondations', 'tierce'], ['vaneuf', 'VANEUF', 'Valeur à neuf', 'tierce'],
        ['rachat', 'RACHAT', 'Rachat de vétusté', 'Sans'], ['perte', 'PERTE', 'Perte financière', 'Sans']
      ]) {
        if (!g[k]) continue;
        if (ded === 'tierce' && !tierce) { err(k, `« ${label} » reprend la franchise de la Tierce : choisissez une formule Tierce.`); continue; }
        if (ded === 'Sans' && age === null) { err('mec', `Date de mise en circulation requise pour « ${label} ».`); continue; }
        if (ded === 'Sans' && age >= MAX_AGE) { err(k, `« ${label} » : véhicules de moins de 7 ans (âge : ${age} ans).`); continue; }
        if (need(vn, 'vn', 'Valeur à neuf', label)) add(code, label, vn * RATES[k], ded === 'tierce' ? dedText(tierce) : ded, 'Valeur à neuf');
      }
      if (g.passengers) {
        const f = PASSENGERS.find((x) => x.id === Number(g.passengers));
        if (f) add('PASS', `Protection des passagers – formule ${f.id}`, f.prime, '—', `Décès ${dh(f.death)} · IPP ${dh(f.disability)} · FM ${dh(f.medical)} DH`);
        else err('passengers', 'Formule passagers inconnue.');
      }
    } else if (v.usage === 'C1' || v.usage === 'C2') {
      warnings.push('L’Annexe 1 ne tarifie aucune garantie annexe pour cet usage : RC seule.');
    }
    if (crm < 0.9 || crm > 2.5) warnings.push('CRM inhabituel : à vérifier sur le relevé FMSAR.');

    // Assemblage : chaque poste est arrondi au centime, les totaux additionnent les postes affichés.
    const ga = sum(lines.map((l) => l.amount));
    const evRC = round2(rc * p.evRC / 100), evGA = round2(ga * p.evGA / 100), ev = round2(evRC + evGA);
    const net = sum([rc, ga, ev]);
    const taxRC = round2(rc * p.taxRC / 100), taxGA = round2((ga + ev) * p.taxGA / 100), tax = round2(taxRC + taxGA);
    const assistance = g.assistance ? round2(p.assistance) : 0, fee = round2(p.fee);
    const ttc = sum([net, tax, fee, assistance]);

    const ok = errors.length === 0;
    return { ok, errors, warnings, lines, age, base, crm, rc, ga, evRC, evGA, ev, net, taxRC, taxGA, tax, fee, assistance, ttc: ok ? ttc : null };
  }

  /** Les véhicules en erreur sont exclus des totaux et comptés dans `invalid`. */
  function computeFleet(vehicles, effectDate, params) {
    const items = vehicles.map((v) => computeVehicle(v, effectDate, params));
    const good = items.filter((r) => r.ok), t = {};
    for (const k of ['rc', 'ga', 'ev', 'net', 'tax', 'fee', 'assistance', 'ttc']) t[k] = sum(good.map((r) => r[k]));
    return { items, totals: t, valid: good.length, invalid: items.length - good.length };
  }

  /**
   * Compare les 5 formules Tierce pour un sinistre de montant `damage`.
   * breakEven : probabilité annuelle de sinistre au-delà de laquelle la formule 1
   * revient moins cher que la formule comparée (écart de prime / écart de franchise).
   */
  function compareTierce(v, effectDate, params, damage) {
    const rows = TIERCE.map((f) => {
      const r = computeVehicle(Object.assign({}, v, { damage: 'T' + f.id }), effectDate, params);
      return { id: f.id, rate: f.rate, dedLabel: dedText(f), ok: r.ok, errors: r.errors, ttc: r.ttc, ded: round2(deductible(f, damage)) };
    });
    const ref = rows[0];
    rows.forEach((r) => {
      r.saving = r.ok && ref.ok ? round2(ref.ttc - r.ttc) : null;
      r.extraDed = round2(r.ded - ref.ded);
      r.breakEven = r.saving !== null && r.extraDed > 0 ? r.saving / r.extraDed : null;
    });
    return rows;
  }

  return {
    USAGES, RC_POWER, RC_CLASS, TIERCE, DTA, COLLISION, PASSENGERS, RATES, BDG_MIN, MAX_AGE, DEFAULT_PARAMS,
    round2, parseAmount, parseDate, ageAt, baseRC, deductible, dedText, computeVehicle, computeFleet, compareTierce
  };
});
