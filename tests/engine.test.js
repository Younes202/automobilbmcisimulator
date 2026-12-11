// Lancer : node --test tests/engine.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const D = '2026-12-11';
const car = (o = {}, g = {}) => ({ usage: 'A', fuel: 'diesel', power: 12, mec: '2024-01-16', vn: 700000, vv: 700000, glass: 20000, crm: 1, damage: '', ...o, g });
const run = (o, g, p) => E.computeVehicle(car(o, g), D, p);
const amt = (r, c) => r.lines.find((l) => l.code === c)?.amount;
const bad = (r, f) => { assert.equal(r.ok, false); assert.equal(r.ttc, null); assert.ok(r.errors.some((e) => e.field === f), JSON.stringify(r.errors)); };

test('grille RC : bornes de chaque tranche', () => {
  const rc = (usage, fuel, power) => E.baseRC({ usage, fuel, power });
  assert.deepEqual([6, 7, 8, 9, 10, 11].map((c) => rc('A', 'essence', c)), [1840, 2238, 2238, 2429, 2429, 3490]);
  assert.deepEqual([4, 5, 6, 7, 8].map((c) => rc('A', 'diesel', c)), [1840, 2238, 2429, 2429, 3490]);
  assert.deepEqual([7, 8, 10, 11].map((c) => rc('C1', 'essence', c)), [2704, 4146, 4146, 4172]);
  assert.deepEqual([5, 6, 7, 8].map((c) => rc('C1', 'diesel', c)), [2704, 4146, 4146, 4172]);
  assert.equal(rc('A', 'diesel', 0), null);
});
test('garanties : chaque taux de l’Annexe 1', () => {
  const r = run({ damage: 'T1' }, { inc: 1, vol: 1, bdg: 1, inond: 1, vaneuf: 1, rachat: 1, perte: 1, passengers: 5 });
  assert.ok(r.ok);
  assert.deepEqual(r.lines.map((l) => [l.code, l.amount]), [['DR', 0], ['INC', 0], ['VOL', 350], ['BDG', 200], ['TIERCE', 3780], ['INOND', 700], ['VANEUF', 700], ['RACHAT', 1050], ['PERTE', 1050], ['PASS', 185]]);
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => amt(run({ damage: 'T' + i }), 'TIERCE')), [3780, 3220, 2800, 2240, 1540]);
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => amt(run({ damage: 'C' + i }), 'DC')), [117, 175.5, 195, 251.2, 320]);
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => amt(run({}, { passengers: i }), 'PASS')), [0, 95, 115, 150, 185]);
  assert.equal(amt(run({ vv: 500000, damage: 'DTA' }), 'DTA'), 2400);
});
test('assemblage calculé à la main', () => {
  const r = run({ damage: 'DTA' }, { assistance: 1 });
  // RC 3490 ; GA 3360 ; EV 122,15 + 50,40 ; taxes 575,85 + 15 % × 3532,55
  assert.deepEqual([r.rc, r.ga, r.ev, r.net, r.taxRC, r.taxGA, r.ttc], [3490, 3360, 172.55, 7022.55, 575.85, 529.88, 8281.46]);
});
test('CRM et majoration RC', () => {
  assert.equal(run({ crm: 0.9 }).rc, 3141);
  assert.equal(run({ crm: 0.9 }, {}, { rcUplift: 4.9 }).rc, 3294.91);
  bad(run({ crm: 0 }), 'crm'); bad(run({ crm: -1 }), 'crm');
});
test('Tierce : âge à la date d’effet', () => {
  assert.ok(run({ damage: 'T1', mec: '2019-12-12' }).ok);
  bad(run({ damage: 'T1', mec: '2019-12-11' }), 'damage');
  bad(run({ damage: 'T1', mec: '' }), 'mec');
  bad(run({ mec: '2027-01-01' }), 'mec');
});
test('Rachat de vétusté et Perte financière : moins de 7 ans', () => {
  for (const k of ['rachat', 'perte']) {
    assert.ok(run({ mec: '2019-12-12' }, { [k]: 1 }).ok);
    bad(run({ mec: '2019-12-11' }, { [k]: 1 }), k);
    bad(run({ mec: '' }, { [k]: 1 }), 'mec');
  }
  assert.ok(run({ mec: '2015-01-01', damage: 'DTA' }, { vol: 1, bdg: 1, inc: 1, passengers: 2 }).ok);
});
test('une saisie invalide ne produit jamais de prime', () => {
  bad(run({ power: '' }), 'power'); bad(run({ vv: 800000 }), 'vv'); bad(run({ vn: -5 }), 'vn'); bad(run({ vn: 'abc' }), 'vn');
  bad(run({ vv: 0 }, { vol: 1 }), 'vv'); bad(run({ glass: 4999 }, { bdg: 1 }), 'glass');
  bad(run({ damage: 'DTA' }, { vaneuf: 1 }), 'vaneuf'); bad(run({}, { inond: 1 }), 'inond');
});
test('usages hors tourisme : RC sans garantie annexe', () => {
  const e = E.computeVehicle({ usage: 'E', rcClass: '2', crm: 1, damage: 'T1', g: { vol: 1 } }, D);
  assert.deepEqual([e.ok, e.rc, e.ga, e.lines.length], [true, 1217, 0, 1]);
  const c = E.computeVehicle({ usage: 'C2', rcClass: '2', crm: 1, g: {} }, D);
  assert.deepEqual([c.ok, c.rc, c.warnings.length], [true, 6162, 1]);
});
test('flotte : total = somme des lignes, erreurs exclues', () => {
  const f = E.computeFleet([car({ damage: 'T3' }), car({ power: 6 }), car({ power: '' })], D);
  assert.deepEqual([f.valid, f.invalid], [2, 1]);
  assert.equal(f.totals.ttc, E.round2(f.items[0].ttc + f.items[1].ttc));
  const t = f.totals;
  assert.equal(E.round2(t.rc + t.ga + t.ev + t.tax + t.fee + t.assistance), t.ttc);
});
test('lecture des montants et des dates', () => {
  for (const [s, n] of [['250 000,50', 250000.5], ['250.000,50', 250000.5], ['250,000.50', 250000.5], ['250.000', 250000], ['250\u202f000 DH', 250000], ['0,90', 0.9], ['0.900', 0.9], ['1234.5', 1234.5], ['', 0]]) assert.equal(E.parseAmount(s), n, s);
  assert.ok(Number.isNaN(E.parseAmount('12a')));
  assert.deepEqual(E.parseDate('16/01/2024'), [2024, 1, 16]);
  assert.equal(E.parseDate('2024-02-31'), null);
});
test('comparateur Tierce', () => {
  const r = E.compareTierce(car(), D, {}, 50000);
  assert.deepEqual(r.map((x) => x.ded), [2500, 2500, 5000, 7500, 10000]);
  assert.equal(r[0].breakEven, null); assert.equal(r[1].breakEven, null);
  assert.ok(Math.abs(r[2].breakEven - (r[0].ttc - r[2].ttc) / 2500) < 1e-9);
  assert.equal(E.deductible(E.TIERCE[0], 1000), 1000);
});
