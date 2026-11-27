/* TIVA Sim — расчётное ядро (ФК/ФД модели и газовая модель). Без зависимостей. */
(function (root) {
  'use strict';
  var E = {};

  /* ---------- антропометрия ---------- */
  E.lbmJames = function (p) {
    var r = p.weight / p.height;
    return p.sex === 'f' ? 1.07 * p.weight - 148 * r * r : 1.1 * p.weight - 128 * r * r;
  };
  E.bmi = function (p) { var h = p.height / 100; return p.weight / (h * h); };
  /* массы для дозирования */
  E.ibw = function (p) { if (p.age < 16) return p.weight; return Math.max(30, (p.sex === 'f' ? 45.5 : 50) + 0.91 * (p.height - 152.4)); };
  E.abw = function (p) { var i = E.ibw(p); return p.weight > i ? i + 0.4 * (p.weight - i) : p.weight; };
  E.lbmJanma = function (p) { var b = E.bmi(p); return p.sex === 'f' ? 9270 * p.weight / (8780 + 244 * b) : 9270 * p.weight / (6680 + 216 * b); };
  E.DOSEMASS = { tbw: 'фактическая', ibw: 'идеальная', abw: 'скорректированная', lbm: 'тощая' };
  E.doseMass = function (p) { var m = p.dm || 'tbw'; if (m === 'tbw' || p.age < 16) return p.weight; return m === 'ibw' ? Math.min(p.weight, E.ibw(p)) : m === 'abw' ? E.abw(p) : Math.min(p.weight, E.lbmJanma(p)); };
  /* предупреждения при ожирении для модели */
  E.obesityNote = function (m, p) {
    var b = E.bmi(p); if (b < 30 || p.age < 16) return '';
    if (m.id === 'schnider' || m.id === 'minto') { var lim = p.sex === 'f' ? 35 : 42; return b > lim ? 'ИМТ ' + b.toFixed(0) + ' — выше предела формулы тощей массы James (≈' + lim + '): модель недостоверна, лучше Eleveld.' : b > 35 ? 'ИМТ > 35: точность модели снижена, предпочтительнее Eleveld.' : ''; }
    if (m.V1kg != null && b >= 35) return 'ИМТ ' + b.toFixed(0) + ': модель масштабируется по фактической массе — объёмы и рассчитанные дозы при ожирении завышены.';
    return '';
  };
  E.ffmAlSallami = function (p) {
    var bmi = E.bmi(p), a = p.age;
    if (p.sex === 'f') return (1.11 + (1 - 1.11) / (1 + Math.pow(a / 7.1, -1.1))) * (9270 * p.weight / (8780 + 244 * bmi));
    return (0.88 + (1 - 0.88) / (1 + Math.pow(a / 13.4, -12.7))) * (9270 * p.weight / (6680 + 216 * bmi));
  };

  /* клиренс креатинина (Cockcroft–Gault), мл/мин; креатинин в мкмоль/л */
  E.crcl = function (p) {
    if (p.cr > 0) return Math.max(5, (140 - p.age) * p.weight * (p.sex === 'f' ? 0.85 : 1) / (0.815 * p.cr));
    return { mod: 45, sev: 15 }[p.renal] || 100;
  };
  E.renalCat = function (p) { if (p.renal && p.renal !== 'auto') return p.renal; if (!(p.cr > 0)) return 'norm'; var c = E.crcl(p); return c < 30 ? 'sev' : c < 60 ? 'mod' : 'norm'; };
  /* снижение клиренса миорелаксантов при тяжёлой почечной недостаточности (≈ терминальная/диализ) */
  E.RENAL = {
    Pipecuronium: { f: 0.9, src: 'Caldwell 1989: t½ 2,3 → 4,4 ч, но средняя длительность блока 98 → 103 мин при большем разбросе' },
    Pancuronium: { f: 0.45, src: 't½ 1,7–2,2 → 4,3–8,2 ч (McLeod 1976)' },
    Rocuronium: { f: 0.61, src: 'клиренс −39 % (Cooper/Robertson 2005)' },
    Vecuronium: { f: 0.6, src: 'клиренс ≈ −40 %, блок дольше (Lynam 1988)' }
  };
  E.renalFactor = function (drug, p) { var r = E.RENAL[drug], c = E.renalCat(p); if (!r || c === 'norm') return 1; return c === 'sev' ? r.f : 1 - (1 - r.f) * 0.5; };
  /* ke0, при котором пик Ce после болюса наступает через tpeak минут */
  E.ke0FromTpeak = function (q, tpeak) {
    var peakAt = function (ke0) {
      var a1 = 1, a2 = 0, a3 = 0, ce = 0, dt = 1 / 120, best = 0, bt = 0;
      for (var i = 1; i <= 2400; i++) {
        var d1 = -(q.k10 + q.k12 + q.k13) * a1 + q.k21 * a2 + q.k31 * a3, d2 = q.k12 * a1 - q.k21 * a2, d3 = q.k13 * a1 - q.k31 * a3, de = ke0 * (a1 / q.V1 - ce);
        a1 += d1 * dt; a2 += d2 * dt; a3 += d3 * dt; ce += de * dt; if (ce > best) { best = ce; bt = i * dt; }
      }
      return bt;
    };
    var lo = 0.01, hi = 5;
    for (var it = 0; it < 30; it++) { var mid = Math.sqrt(lo * hi); if (peakAt(mid) > tpeak) lo = mid; else hi = mid; }
    return Math.sqrt(lo * hi);
  };

  /* объёмы и клиренсы -> константы скорости */
  function fromVCl(V1, V2, V3, Cl1, Cl2, Cl3, ke0) {
    return { V1: V1, k10: Cl1 / V1, k12: Cl2 / V1, k21: V2 ? Cl2 / V2 : 0, k13: Cl3 / V1, k31: V3 ? Cl3 / V3 : 0, ke0: ke0 || 0 };
  }

  /* ---------- модели с ковариатами ---------- */
  var COV = [
    { id: 'schnider', drug: 'Propofol', author: 'Schnider T.W.', year: 1998, grp: 0, u: 1, awake: 1.0, trLo: 1.5, trHi: 5, step: 10, age: [18, 90],
      fn: function (p) {
        var lbm = E.lbmJames(p);
        return fromVCl(4.27, 18.9 - 0.391 * (p.age - 53), 238,
          1.89 + 0.0456 * (p.weight - 77) - 0.0681 * (lbm - 59) + 0.0264 * (p.height - 177),
          1.29 - 0.024 * (p.age - 53), 0.836, 0.456);
      } },
    { id: 'eleveld', isNew: true, drug: 'Propofol', author: 'Eleveld D.J.', year: 2018, grp: 0, u: 1, awake: 1.0, trLo: 1.5, trHi: 5, step: 10, age: [0.1, 100],
      note: 'Артериальная модель, вариант «с опиоидами».',
      fn: function (p) {
        var sig = function (x, e50, l) { return Math.pow(x, l) / (Math.pow(x, l) + Math.pow(e50, l)); };
        var cen = function (x) { return sig(x, 33.6, 1); };
        var pma = p.age * 52 + 40, pmaRef = 35 * 52 + 40;
        var clMat = function (x) { return sig(x, 42.3, 9.06); };
        var q3Mat = function (x) { return sig(x, 68.3, 1); };
        var opi = function (x) { return Math.exp(x * p.age); };
        var ffm = E.ffmAlSallami(p), ffmRef = E.ffmAlSallami({ age: 35, weight: 70, height: 170, sex: 'm' });
        var V1 = 6.28 * cen(p.weight) / cen(70);
        var V2 = 25.5 * (p.weight / 70) * Math.exp(-0.0156 * (p.age - 35));
        var V3 = 273 * (ffm / ffmRef) * opi(-0.0138);
        var CL = (p.sex === 'f' ? 2.10 : 1.79) * Math.pow(p.weight / 70, 0.75) * (clMat(pma) / clMat(pmaRef)) * opi(-0.00286);
        var Q2 = 1.75 * Math.pow(V2 / 25.5, 0.75) * (1 + 1.30 * (1 - q3Mat(pma)));
        var Q3 = 1.11 * Math.pow(V3 / 273, 0.75) * (q3Mat(pma) / q3Mat(pmaRef));
        return fromVCl(V1, V2, V3, CL, Q2, Q3, 0.146 * Math.pow(p.weight / 70, -0.25));
      } },
    { id: 'paedfusor', drug: 'Propofol', author: 'Paedfusor (Absalom)', year: 2003, grp: 0, u: 1, awake: 1.0, trLo: 1.5, trHi: 5, step: 5, age: [1, 16],
      note: 'ke0 — возрастная формула Jeleazcov 2008 (до 13 лет), как в SimTIVA.',
      fn: function (p) {
        var a = p.age, w = p.weight, V1kg = 0.4584, k10 = 0.1527 * Math.pow(w, -0.3), ke0 = 0.0351 * Math.log(w) + 0.7751 * Math.exp(-0.099 * a);
        if (a >= 13 && a < 14) { V1kg = 0.4; k10 = 0.0678; ke0 = 0.319; } else if (a >= 14 && a < 15) { V1kg = 0.342; k10 = 0.0792; ke0 = 0.286; }
        else if (a >= 15 && a < 16) { V1kg = 0.284; k10 = 0.0954; ke0 = 0.251; } else if (a >= 16) { V1kg = 0.229; k10 = 0.119; ke0 = 1.21; }
        return { V1: V1kg * w, k10: k10, k12: 0.114, k21: 0.055, k13: 0.0419, k31: 0.0033, ke0: ke0 };
      } },
    { id: 'kataria', drug: 'Propofol', author: 'Kataria B.K.', year: 1994, grp: 0, u: 1, awake: 1.0, trLo: 1.5, trHi: 5, step: 5, age: [3, 11],
      note: 'ke0 0,41 мин⁻¹ по Muñoz (2004).',
      fn: function (p) {
        var w = p.weight;
        return fromVCl(0.41 * w, Math.max(0.78 * w + 3.1 * p.age - 16, 0.1 * w), 6.9 * w, 0.035 * w, 0.077 * w, 0.026 * w, 0.41);
      } },
    { id: 'minto', drug: 'Remifentanil', author: 'Minto C.F.', year: 1997, grp: 2, u: 2, awake: 1.0, trLo: 2, trHi: 8, step: 10, age: [20, 85],
      fn: function (p) {
        var lbm = E.lbmJames(p), a = p.age - 40, l = lbm - 55;
        return fromVCl(5.1 - 0.0201 * a + 0.072 * l, 9.82 - 0.0811 * a + 0.108 * l, 5.42,
          2.6 - 0.0162 * a + 0.0191 * l, 2.05 - 0.0301 * a, 0.076 - 0.00113 * a, 0.595 - 0.007 * a);
      } },
    { id: 'eleveldR', isNew: true, drug: 'Remifentanil', author: 'Eleveld D.J.', year: 2017, grp: 2, u: 2, awake: 1.0, trLo: 2, trHi: 8, step: 10, age: [0.1, 90],
      note: 'Аллометрическая модель для детей и взрослых.',
      fn: function (p) {
        var sig = function (x, e50, l) { return Math.pow(x, l) / (Math.pow(x, l) + Math.pow(e50, l)); };
        var ag = function (x) { return Math.exp(x * (p.age - 35)); };
        var size = E.ffmAlSallami(p) / E.ffmAlSallami({ age: 35, weight: 70, height: 170, sex: 'm' });
        var ksex = p.sex === 'f' ? 1 + 0.47 * sig(p.age, 12, 6) * (1 - sig(p.age, 45, 6)) : 1;
        var kmat = function (w) { return w * w / (w * w + 2.88 * 2.88); };
        var V1 = 5.81 * size * ag(-0.00554), V2 = 8.82 * size * ag(-0.00327) * ksex, V3 = 5.03 * size * ag(-0.0315) * Math.exp(-0.026 * (p.weight - 70));
        var CL = 2.58 * Math.pow(size, 0.75) * (kmat(p.weight) / kmat(70)) * ksex * ag(-0.00327);
        return fromVCl(V1, V2, V3, CL, 1.72 * Math.pow(V2 / 8.82, 0.75) * ag(-0.00554) * ksex, 0.124 * Math.pow(V3 / 5.03, 0.75) * ag(-0.00554), 1.09 * ag(-0.0289));
      } },
    { id: 'bae', isNew: true, drug: 'Fentanyl', author: 'Bae J.', year: 2020, grp: 2, u: 2, step: 10, age: [18, 85], copy: 'f1001',
      note: 'Аллометрическая ФК-модель (BJA 2020): объёмы × (масса/70)^1,23, клиренсы × (масса/70)^0,313. ke0 в модели нет — подобран под время пика эффекта фентанила 3,6 мин.',
      fn: function (p) { var s = Math.pow(p.weight / 70, 1.23), c = Math.pow(p.weight / 70, 0.313), q = fromVCl(10.1 * s, 26.5 * s, 206 * s, 0.704 * c, 2.38 * c, 1.49 * c, 0); q.ke0 = E.ke0FromTpeak(q, 3.6); return q; } },
    { id: 'kleijn', isNew: true, drug: 'Rocuronium', author: 'Kleijn H.J.', year: 2011, grp: 3, u: 1, step: 5, age: [18, 85], copy: 'f2401',
      tof: { ec50: 0.86, g: 7.52, e0: 104 },
      note: 'Популяционная ФК/ФД-модель с прогнозом TOF ratio; клиренс креатинина влияет на V1 (из данных пациента).',
      fn: function (p) { var s = p.weight / 70, c = Math.pow(s, 0.75); return fromVCl(Math.exp(-0.00143 * (E.crcl(p) - 118.9)) * 4.73 * s, Math.exp(0.00613 * (p.age - 43)) * 6.76 * s, 0, Math.max(0.05, 1 - 0.00678 * (p.age - 43)) * 0.269 * c, 0.279 * c, 0, 0.134 * Math.pow(p.weight / 70, -0.25)); } },
    { id: 'sorooshian', drug: 'Cisatracurium', author: 'Sorooshian S.S.', year: 1996, grp: 3, u: 1, step: 2, age: [18, 90], awake: 0, trLo: 0, trHi: 0,
      note: 'Популяционная модель (молодые и пожилые); клиренс 0,319 л/мин без масштабирования по массе, V2 больше у пожилых.',
      fn: function (p) { var el = Math.min(Math.max((p.age - 50) / 15, 0), 1); return fromVCl(4.76, 4.94 * (1 + 0.37 * el), 0, 0.319, 0.297, 0, 0.071 + (0.060 - 0.071) * el); } },
    { id: 'maitre', drug: 'Alfentanil', author: 'Maitre P.O.', year: 1987, grp: 2, u: 1, awake: 0.2, trLo: 0.05, trHi: 0.4, step: 0.5, age: [19, 91],
      fn: function (p) {
        var V1 = 0.111 * p.weight * (p.sex === 'f' ? 1.15 : 1);
        var cl = p.age <= 40 ? 0.356 : 0.356 - 0.00269 * (p.age - 40);
        var k31 = p.age <= 40 ? 0.0126 : 0.0126 - 0.000113 * (p.age - 40);
        return { V1: V1, k10: cl / V1, k12: 0.104, k21: 0.0673, k13: 0.017, k31: k31, ke0: 0.77 };
      } },
    { id: 'gepts', drug: 'Sufentanil', author: 'Gepts E.', year: 1995, grp: 2, u: 2, awake: 0.25, trLo: 0.25, trHi: 3, step: 5, age: [14, 68],
      note: 'Параметры не масштабируются по массе тела.',
      fn: function () { return fromVCl(14.3, 63.1, 261.6, 0.92, 1.55, 0.33, 0); } },
    { id: 'hannivoort', isNew: true, drug: 'Dexmedetomidine', author: 'Hannivoort L.N.', year: 2015, grp: 1, u: 2, awake: 0.3, trLo: 0.4, trHi: 1.2, step: 10, age: [18, 80],
      note: 'Ce — по седации (MOAA/S), ke0 0,0428 мин⁻¹ (Colin 2017); пик эффекта болюса ≈ 15 мин.',
      fn: function (p) {
        var s = p.weight / 70, V2 = 30.3 * s, V3 = 52 * s;
        return fromVCl(1.78 * s, V2, V3, 0.686 * Math.pow(s, 0.75), 2.98 * Math.pow(V2 / 30.3, 0.75), 0.602 * Math.pow(V3 / 52, 0.75), 0.0428);
      } }
  ];

  var FIXED = /*FIXED_MODELS*/[];
  var SYRINGE = { Propofol: 10, Thiopental: 25, Midazolam: 1, Diazepam: 5, Ketamine: 10, Fentanyl: 50, Alfentanil: 0.5, Sufentanil: 5,
    Remifentanil: 50, Dexmedetomidine: 4, Pipecuronium: 2, Atracurium: 10, Cisatracurium: 2, Pancuronium: 2, Rocuronium: 10, Vecuronium: 2 };
  var RU = { Propofol: 'Пропофол', Thiopental: 'Тиопентал', Midazolam: 'Мидазолам', Diazepam: 'Диазепам', Ketamine: 'Кетамин', Fentanyl: 'Фентанил',
    Alfentanil: 'Алфентанил', Sufentanil: 'Суфентанил', Remifentanil: 'Ремифентанил', Dexmedetomidine: 'Дексмедетомидин', Pipecuronium: 'Пипекуроний',
    Atracurium: 'Атракурий', Cisatracurium: 'Цисатракурий', Pancuronium: 'Панкуроний', Rocuronium: 'Рокуроний', Vecuronium: 'Векуроний' };

  E.MODELS = [];
  (function build() {
    var order = { schnider: 0, eleveld: 1, minto: 0, eleveldR: 1, bae: 6, kleijn: 6, pipWierda: 0, sorooshian: 0, marshM: 6, f102: 5 };
    var all = COV.concat(FIXED.map(function (m) {
      var o = {}; for (var k in m) o[k] = m[k];
      
      o.fn = function (p) { return { V1: m.V1kg * p.weight, k10: m.k10, k12: m.k12, k21: m.k21, k13: m.k13, k31: m.k31, ke0: o.ke0 }; };
      return o;
    }));
    all.forEach(function (m) {
      var TP = { f1002: 3.6, maitre: 1.4, gepts: 5.6, f1202: 5.6, f301: 3.0, f303: 3.0, f304: 3.0, f201: 1.6, f101: 1.6 };
      if (TP[m.id]) { (function (m, tp, fn0) { m.tpeak = tp; m.fn = function (p) { var q = fn0(p); q.ke0 = E.ke0FromTpeak(q, tp); return q; }; m.note = (m.note ? m.note + ' ' : '') + 'ke0 подобран под время пика эффекта ' + String(tp).replace('.', ',') + ' мин (как в STANPUMP).'; })(m, TP[m.id], m.fn); }
      if (m.id === 'f401') { m.author = 'Hung O.R. / Greenblatt'; m.note = 'Параметры из STANPUMP (артериальная кинетика Hung, клиренс 0,4 мл/кг/мин); исходная таблица TIVAManager давала клиренс в 12 раз выше опубликованного. ke0 — по времени пика 2,6 мин (Buhrer 1990).'; m.fn = function (p) { var s = p.weight / 70, c = Math.pow(s, 0.75), q = fromVCl(3.43 * s, 8.47 * s, 87.51 * s, 0.027 * c, 1.103 * c, 0.335 * c, 0); q.ke0 = E.ke0FromTpeak(q, 2.63); return q; }; }
      if (m.id === 'f2001') m.note = 'Табличная модель: клиренс 1,2 мл/кг/мин — ниже опубликованных 1,8–2,4 (Wierda 1990, Caldwell 1988), поэтому выведение медленнее реального. Предпочтительнее Wierda 1990. В исходной таблице V1 был завышен в 10 раз — исправлено.';
      if (m.id === 'f2201') m.note = 'Клиренс 3,9 мл/кг/мин — ниже значений из инструкции (4,5–5,7); предпочтительнее Sorooshian 1996.';
      if (m.id === 'f102') m.note = 'ke0 0,26 мин⁻¹ — как в Diprifusor; пик эффекта ≈ 4 мин. Вариант с ke0 1,21 (пик ≈ 1,6 мин) — «Marsh (ke0 1,21)».';
      if (m.id === 'f1002') { m.note = 'Параметры Shafer 1990 не масштабируются по массе (V1 6,09 л), как в оригинале и STANPUMP; ke0 подобран под время пика эффекта 3,6 мин.'; m.fn = function () { var q = { V1: 6.09, k10: m.k10, k12: m.k12, k21: m.k21, k13: m.k13, k31: m.k31, ke0: 0 }; q.ke0 = E.ke0FromTpeak(q, 3.6); return q; }; }
      if (m.copy) all.forEach(function (x) { if (x.id === m.copy) { m.awake = x.awake; m.trLo = x.trLo; m.trHi = x.trHi; } });
      m.ru = RU[m.drug] || m.drug;
      m.label = m.author + ' ' + m.year;
      m.doseUnit = m.u === 2 ? 'мкг' : 'мг';
      m.concUnit = m.u === 2 ? 'нг/мл' : 'мкг/мл';
      m.syr = SYRINGE[m.drug] || 1;
      E.MODELS.push(m);
    });
    var mm = E.MODELS.filter(function (x) { return x.id === 'f102'; })[0];
    if (mm) { var mk = {}; for (var k in mm) mk[k] = mm[k]; mk.id = 'marshM'; mk.author = 'Marsh (ke0 1,21)'; mk.year = 2000; mk.label = 'Marsh (ke0 1,21) — Struys 2000'; mk.note = 'Модель Marsh с ke0 1,21 мин⁻¹ (Struys 2000, «modified Marsh»): пик эффекта ≈ 1,6 мин.'; mk.fn = function (p) { var q = mm.fn(p); q.ke0 = 1.21; return q; }; E.MODELS.push(mk); }
    E.MODELS.sort(function (a, b) {
      if (a.grp !== b.grp) return a.grp - b.grp;
      if (a.drug !== b.drug) return a.drug < b.drug ? -1 : 1;
      var oa = a.id in order ? order[a.id] : 5, ob = b.id in order ? order[b.id] : 5;
      return oa - ob;
    });
  })();
  E.modelById = function (id) { for (var i = 0; i < E.MODELS.length; i++) if (E.MODELS[i].id === id) return E.MODELS[i]; return null; };
  E.GROUPS = ['Гипнотики', 'Седативные', 'Опиоиды', 'Миорелаксанты'];

  /* ---------- матричная экспонента (точный шаг линейной системы) ---------- */
  function mmul(A, B, n) {
    var C = new Float64Array(n * n);
    for (var i = 0; i < n; i++) for (var k = 0; k < n; k++) { var a = A[i * n + k]; if (a === 0) continue; for (var j = 0; j < n; j++) C[i * n + j] += a * B[k * n + j]; }
    return C;
  }
  function expm(M, n) {
    var norm = 0, i, s = 0;
    for (i = 0; i < n * n; i++) norm = Math.max(norm, Math.abs(M[i]));
    norm *= n;
    while (norm > 0.25) { norm /= 2; s++; }
    var A = new Float64Array(n * n), sc = 1 / Math.pow(2, s);
    for (i = 0; i < n * n; i++) A[i] = M[i] * sc;
    var R = new Float64Array(n * n), T = new Float64Array(n * n);
    for (i = 0; i < n; i++) { R[i * n + i] = 1; T[i * n + i] = 1; }
    for (var k = 1; k <= 16; k++) { T = mmul(T, A, n); for (i = 0; i < n * n; i++) { T[i] /= k; R[i] += T[i]; } }
    for (i = 0; i < s; i++) R = mmul(R, R, n);
    return R;
  }
  /* состояние x = [A1, A2, A3, Ce], вход u — количество/мин */
  E.compile = function (model, patient) {
    var p = model.fn(patient), rf = E.renalFactor(model.drug, patient); if (rf !== 1) { p.k10 *= rf; p.renal = rf; }
    var dT = E.tempDelta(patient), tc = dT > 0 ? E.TEMPK[model.drug] : null;
    if (tc) { var f = Math.max(0.3, 1 - tc.cl * dT); p.k10 *= f; if (tc.ke0 && p.ke0 > 0) p.ke0 = Math.max(p.ke0 * 0.3, p.ke0 - tc.ke0 * dT * (tc.rel ? p.ke0 : 1)); p.temp = { dT: dT, f: f }; }
    var c = { p: p, hasCe: p.ke0 > 0 };
    var M = new Float64Array(25);
    M[0] = -(p.k10 + p.k12 + p.k13); M[1] = p.k21; M[2] = p.k31; M[4] = 1;
    M[5] = p.k12; M[6] = -p.k21;
    M[10] = p.k13; M[12] = -p.k31;
    M[15] = p.ke0 / p.V1; M[18] = -p.ke0;
    var mk = function (dtMin) { var S = new Float64Array(25); for (var i = 0; i < 25; i++) S[i] = M[i] * dtMin; return expm(S, 5); };
    c.P1 = mk(1 / 60); c.P10 = mk(10 / 60);
    c.valid = isFinite(p.V1) && p.V1 > 0 && p.k10 > 0 && p.k12 >= 0 && p.k13 >= 0 && p.k21 >= 0 && p.k31 >= 0;
    /* отклик Ce на единичную 10-секундную инфузию (для таргетирования по эффекту) */
    if (c.hasCe) {
      var H = 360, U = new Float64Array(H + 1), x = [0, 0, 0, 0], jp = 0;
      stepInto(c.P10, x, 1); U[1] = x[3];
      for (var j = 2; j <= H; j++) { stepInto(c.P10, x, 0); U[j] = x[3]; if (U[j] > U[jp]) jp = j; }
      c.U = U; c.H = Math.min(H, jp * 3 + 30);
    }
    return c;
  };
  function stepInto(P, x, u) {
    var a = x[0], b = x[1], d = x[2], e = x[3];
    x[0] = P[0] * a + P[1] * b + P[2] * d + P[3] * e + P[4] * u;
    x[1] = P[5] * a + P[6] * b + P[7] * d + P[8] * e + P[9] * u;
    x[2] = P[10] * a + P[11] * b + P[12] * d + P[13] * e + P[14] * u;
    x[3] = P[15] * a + P[16] * b + P[17] * d + P[18] * e + P[19] * u;
  }
  E._step = stepInto;

  /* события: {t (с), type:'bolus'|'rate'|'target', v, mode:'p'|'e'}; количества — в единицах дозы, концентрации — доза/л */
  E.simulate = function (c, events, tEnd, maxRate) {
    var N = Math.max(1, Math.ceil(tEnd)), P = c.P1, P10 = c.P10, V1 = c.p.V1;
    var out = { N: N, Cp: new Float32Array(N + 1), Ce: new Float32Array(N + 1), rate: new Float32Array(N + 1), total: new Float32Array(N + 1), X: new Float64Array(4 * (N + 1)) };
    var ev = events.slice().sort(function (a, b) { return a.t - b.t; }), ei = 0;
    var x = [0, 0, 0, 0], u = 0, tgt = null, total = 0, Z = c.hasCe ? new Float64Array(c.H + 1) : null, z = [0, 0, 0, 0];
    maxRate = maxRate || Infinity;
    for (var i = 0; i <= N; i++) {
      while (ei < ev.length && ev[ei].t <= i) {
        var e = ev[ei++];
        if (e.type === 'bolus') { x[0] += e.v; total += e.v; }
        else if (e.type === 'rate') { u = e.v; tgt = null; }
        else if (e.type === 'sug') { var am = x[0] + x[1] + x[2], fr = am > 0 ? Math.min(1, e.v / ((E.SUG.ratio[e.drug] || E.SUG.ratio.Rocuronium) * am)) : 1; x[0] *= 1 - fr; x[1] *= 1 - fr; x[2] *= 1 - fr; x[3] *= 1 - fr; u = 0; tgt = null; out.sug = { t: i, fr: fr }; }
        else if (e.type === 'target') { tgt = e.v > 0 ? { v: e.v, mode: (e.mode === 'e' && c.hasCe) ? 'e' : 'p', k: i } : null; if (!tgt) u = 0; }
      }
      if (tgt && (i - tgt.k) % 10 === 0) {
        if (tgt.mode === 'p') {
          var z0 = P10[0] * x[0] + P10[1] * x[1] + P10[2] * x[2] + P10[3] * x[3];
          u = (tgt.v * V1 - z0) / P10[4];
        } else {
          var rel = Math.abs(x[3] - tgt.v) / tgt.v;
          if (tgt.hold && rel > 0.05) tgt.hold = false;
          if (!tgt.hold && rel <= 0.01) tgt.hold = true;
          if (tgt.hold) {
            u = (tgt.v * V1 - (P10[0] * x[0] + P10[1] * x[1] + P10[2] * x[2] + P10[3] * x[3])) / P10[4];
          } else if (x[3] > tgt.v) u = 0;
          else {
            var H = c.H, U = c.U, jp = 0, j;
            z[0] = x[0]; z[1] = x[1]; z[2] = x[2]; z[3] = x[3]; Z[0] = x[3];
            for (j = 1; j <= H; j++) { stepInto(P10, z, 0); Z[j] = z[3]; if (Z[j] > Z[jp]) jp = j; }
            if (Z[jp] >= tgt.v) u = 0;
            else {
              if (jp === 0) jp = 1;
              for (var it = 0; it < 12; it++) {
                u = (tgt.v - Z[jp]) / U[jp];
                var best = 1, bv = -1;
                for (j = 1; j <= H; j++) { var v = Z[j] + u * U[j]; if (v > bv) { bv = v; best = j; } }
                if (best === jp) break; jp = best;
              }
            }
          }
        }
        if (!(u > 0)) u = 0; if (u > maxRate) u = maxRate;
      }
      out.Cp[i] = x[0] / V1; out.Ce[i] = x[3]; out.rate[i] = u; out.total[i] = total;
      out.X[4 * i] = x[0]; out.X[4 * i + 1] = x[1]; out.X[4 * i + 2] = x[2]; out.X[4 * i + 3] = x[3];
      if (i < N) { stepInto(P, x, u); total += u / 60; }
    }
    return out;
  };
  /* подбор болюса: из состояния в момент i достичь target (Ce, либо Cp если ke0 нет) — к пику (atMin=null) или через atMin минут */
  E.bolusFor = function (c, sim, i, target, atMin) {
    i = Math.max(0, Math.min(sim.N, Math.round(i)));
    var P = c.P10, V1 = c.p.V1, H = 360, Z = new Float64Array(H + 1), U = new Float64Array(H + 1);
    var val = function (x) { return c.hasCe ? x[3] : x[0] / V1; };
    var x = [sim.X[4 * i], sim.X[4 * i + 1], sim.X[4 * i + 2], sim.X[4 * i + 3]], u = [1, 0, 0, 0], j;
    Z[0] = val(x); U[0] = val(u);
    for (j = 1; j <= H; j++) { stepInto(P, x, 0); stepInto(P, u, 0); Z[j] = val(x); U[j] = val(u); }
    var res = { dose: 0, at: 0, peak: 0, now: Z[0] };
    if (atMin != null) {
      var k = Math.max(1, Math.min(H, Math.round(atMin * 6)));
      res.dose = (target - Z[k]) / U[k]; res.at = k * 10;
    } else {
      var jp = 0; for (j = 1; j <= H; j++) if (U[j] > U[jp]) jp = j;
      for (var it = 0; it < 15; it++) {
        res.dose = (target - Z[jp]) / U[jp];
        var best = 0, bv = -1; for (j = 0; j <= H; j++) { var v = Z[j] + res.dose * U[j]; if (v > bv) { bv = v; best = j; } }
        if (best === jp) break; jp = best;
      }
      res.at = jp * 10;
    }
    if (res.dose < 0) res.dose = 0;
    var pk = 0, pt = 0; for (j = 0; j <= H; j++) { var w = Z[j] + res.dose * U[j]; if (w > pk) { pk = w; pt = j * 10; } }
    res.peak = pk; res.peakT = pt; res.atVal = Z[Math.round(res.at / 10)] + res.dose * U[Math.round(res.at / 10)];
    return res;
  };
  /* время (с) до снижения level·P(t) до порога при остановке введения в момент i; P — функция потенцирования от времени (с) */
  E.timeToBelowP = function (c, sim, i, thr, P) {
    i = Math.max(0, Math.min(sim.N, Math.round(i)));
    var x = [sim.X[4 * i], sim.X[4 * i + 1], sim.X[4 * i + 2], sim.X[4 * i + 3]], V1 = c.p.V1, Q = c.P10;
    var val = function (t) { return (c.hasCe ? x[3] : x[0] / V1) * (P ? P(t) : 1); };
    if (val(i) <= thr) return 0;
    for (var j = 1; j <= 4320; j++) { stepInto(Q, x, 0); if (val(i + j * 10) <= thr) return j * 10; }
    return -1;
  };
  /* потенцирование миорелаксантов ингаляционным анестетиком: P = 1 + k · (парц. давление в мышцах / МАК) */
  /* ---------- гипотермия ---------- */
  /* dT — на сколько °C центральная температура ниже 36,6 (0…5). Выше 36,6 поправки нет. */
  E.TEMP_REF = 36.6;
  E.tempDelta = function (p) { var t = p && +p.temp; if (!(t > 25)) return 0; return Math.max(0, Math.min(5, E.TEMP_REF - t)); };
  /* cl — снижение клиренса (k10) на 1 °C; ke0 — снижение ke0 на 1 °C (мин⁻¹, rel — в долях от ke0).
     Векуроний: Caldwell 2000 — клиренс −11,3 %/°C, ke0 −0,023 мин⁻¹/°C, чувствительность не меняется.
     Рокуроний, панкуроний, пипекуроний — как векуроний (допущение; рокуроний: при гипотермии блок удлиняется, Smeulers 1995).
     Атракурий, цисатракурий (элиминация Хофмана зависит от температуры): Leslie 1995 — −3 °C удлиняет атракурий на ≈60 %.
     Пропофол: Leslie 1995 — при 34 °C концентрации на 28 % выше (−3 °C) → клиренс −9,5 %/°C (подобрано под +28 % при инфузии). */
  E.TEMPK = { Vecuronium: { cl: 0.113, ke0: 0.023 }, Rocuronium: { cl: 0.113, ke0: 0.14, rel: 1 }, Pancuronium: { cl: 0.113, ke0: 0.14, rel: 1 },
    Pipecuronium: { cl: 0.113, ke0: 0.14, rel: 1 }, Atracurium: { cl: 0.11, ke0: 0.08, rel: 1 }, Cisatracurium: { cl: 0.11, ke0: 0.08, rel: 1 },
    Propofol: { cl: 0.095 } };
  /* МАК при гипотермии ниже ≈5 % на 1 °C (Eger 2001; Vitez 1974) */
  /* PK-изменений мало, чтобы объяснить клиническое удлинение (векуроний: 34,5 °C — 28 → 62 мин, Heier 1991; Caldwell 2000 — «удваивает»).
     Остаток учитывается множителем эффекта 1 + kT · dT, подобранным (tools/tempcal2.js) до: стероидные ×2,0 при 34,5 °C
     (для рокурония, панкурония, пипекурония — допущение по векуронию), атракурий и цисатракурий ×1,55 при 33,6 °C (Leslie 1995). */
  E.TEMPPOT = { f2101: 0.033, sorooshian: 0.005, f2201: 0.017, f2301: 0.15, f2302: 0.145, pipWierda: 0.088, f2001: 0.189,
    f2401: 0.387, f2402: 0.387, f2404: 0.39, f2405: 0.39, f2406: 0.391, kleijn: 0.239, f2501: 0.342, f2502: 0.21, f2503: 0.577 };
  E.macTemp = 1;
  E.setTemp = function (p) { E.macTemp = 1 - 0.05 * E.tempDelta(p); };

  /* ---------- магния сульфат ---------- */
  /* MgSO₄·7H₂O содержит 9,86 % элементарного Mg; Vd ≈ 0,3 л/кг, клиренс ≈ 4,6 л/ч (4,3–5,0 в обзоре Okusanya 2016), почечный.
     ΔMg — прирост над исходным (ммоль/л). Потенцирование: множитель 1 + k · ΔMg. */
  E.MG = { el: 0.0986, vkg: 0.3, cl: 4.6, mw: 24.3 };
  E.mgSeries = function (marks, N, p) {
    var doses = (marks || []).filter(function (m) { return m.mg > 0; }); if (!doses.length) return null;
    var V = E.MG.vkg * p.weight, cl = E.MG.cl * p.weight / 70 * Math.max(0.15, Math.min(1, E.crcl(p) / 100)), k = cl / V / 3600, a = new Float32Array(N + 1);
    doses.forEach(function (d) { var c0 = d.mg * E.MG.el / V / E.MG.mw, t0 = Math.max(0, Math.round(d.t)); for (var i = t0; i <= N; i++) a[i] += c0 * Math.exp(-k * (i - t0)); });
    return a;
  };
  /* k (на 1 ммоль/л ΔMg) подобраны tools/magcal.js: рокуроний — Czarnetzki 2010 (MgSO₄ 60 мг/кг за 15 мин до 0,6 мг/кг: T1 25 % 33 → 45 мин, +35 %);
     векуроний — Fuchs-Buder 1995 (40 мг/кг: 25 → 43 мин, +72 %); остальные — как рокуроний (+35 % при 60 мг/кг; допущение). */
  E.MGPOT = { f2101: 1.65, sorooshian: 0.92, f2201: 1.22, f2301: 0.63, f2302: 0.58, pipWierda: 0.34, f2001: 0.55,
    f2401: 0.85, f2402: 0.85, f2404: 0.95, f2405: 0.95, f2406: 0.95, kleijn: 0.68, f2501: 3.11, f2502: 2.42, f2503: 4.64 };
  E.MGDUR = { Rocuronium: [60, 35], Vecuronium: [40, 72] };

  /* ---------- сугаммадекс ---------- */
  /* связывание 1:1 (моль): мг сугаммадекса на 1 мг релаксанта = M(сугаммадекс 2178) / M(релаксант): рокуроний 610, векуроний 558.
     Аффинность к векуронию в ≈2,5 раза ниже — связывание ограничено долей 0,85 (допущение). Дозы — по инструкции, по фактической массе. */
  E.SUG = { ratio: { Rocuronium: 2178 / 610, Vecuronium: 2178 / 558 / 0.85 }, drugs: { Rocuronium: 1, Vecuronium: 1 } };
  /* глубина блока по уровню L относительно порога прозерина. По моделям рокурония и векурония после 0,6 / 0,1 мг/кг:
     к середине длительности блока (≈ появление PTC) L ≈ 2,2–2,5 порога, к 85 % длительности (≈ появление T2) — ≈ 1,2–1,3 порога. */
  E.sugAdvice = function (drug, L, thr, sinceBolusMin, lastBolusPerKg) {
    if (!(thr > 0)) return null; var q = L / thr, a = 1.25, b = 2.3;
    if (q <= a) return { dose: 2, lvl: 'TOF 2+', txt: 'умеренный/поверхностный блок (по модели TOF ≥ 2)' };
    if (q <= b) return { dose: 4, lvl: 'PTC 1–2+', txt: 'глубокий блок (по модели TOF 0–1, PTC ≥ 1)' };
    if (drug === 'Rocuronium' && sinceBolusMin <= 15 && lastBolusPerKg >= 1.0) return { dose: 16, lvl: 'экстренно', txt: 'интенсивный блок после 1,2 мг/кг — 16 мг/кг только для экстренного устранения' };
    return { dose: 4, lvl: 'PTC 0', txt: 'интенсивный блок (PTC 0) — 4 мг/кг может не хватить; по инструкции — ждать PTC 1–2', warn: true };
  };

  /* Сила потенцирования по модели: множитель = 1 + k · (уравновешенная доля МАК летучего анестетика).
     k подобраны (tools/potcal.js) так, чтобы при 1 МАК севофлурана в равновесии длительность блока
     (от пика до порога прозерина) росла на: рокуроний +20 % (Kleijn 2011 EC50 −40 %; клинически +15 %),
     векуроний +30 % (47 vs 36 мин; при долгой экспозиции больше), цисатракурий +20 % (инструкция: до +15 % изо/энфлуран),
     атракурий +35 % (инструкция), пипекуроний +50 % (Wierda 1989: +72 % с изофлураном; другие работы — без эффекта; компромисс),
     панкуроний +30 % (прямых данных с севофлураном нет — допущение). */
  E.VOLPOT = { kleijn: 0.23, f2401: 0.28, f2402: 0.28, f2404: 0.33, f2405: 0.33, f2406: 0.33,
    sorooshian: 0.29, f2201: 0.35, f2501: 0.45, f2502: 0.38, f2503: 0.62, f2101: 0.98,
    pipWierda: 0.24, f2001: 0.39, f2301: 0.23, f2302: 0.21 };
  /* ожидаемое удлинение блока при 1 МАК в равновесии, % (для подсказок) */
  E.VOLDUR = { kleijn: 20, f2401: 20, f2402: 20, f2404: 20, f2405: 20, f2406: 20, sorooshian: 20, f2201: 20,
    f2501: 30, f2502: 30, f2503: 30, f2101: 35, pipWierda: 50, f2001: 50, f2301: 30, f2302: 30 };
  E.POT_T12 = 20; /* мин: полупериод нарастания потенцирования (по данным об экспозиции севофлурана) */
  /* ряд уравновешенной доли МАК по газовой симуляции (шаг 1 с) */
  E.potSeries = function (gsim, agent, age) {
    var mac = E.macAge(agent, age), k = Math.log(2) / (E.POT_T12 * 60), a = new Float32Array(gsim.N + 1), ce = 0;
    for (var i = 0; i <= gsim.N; i++) { a[i] = ce / mac; ce += k * (gsim.alv[i] - ce); }
    return a;
  };
  /* время (с) до снижения до порога при остановке введения в момент i; -1 если > 12 ч, 0 если уже ниже */
  E.timeToBelow = function (c, sim, i, thr) {
    i = Math.max(0, Math.min(sim.N, Math.round(i)));
    var x = [sim.X[4 * i], sim.X[4 * i + 1], sim.X[4 * i + 2], sim.X[4 * i + 3]], V1 = c.p.V1, P = c.P10;
    var val = function () { return c.hasCe ? x[3] : x[0] / V1; };
    if (val() <= thr) return 0;
    for (var j = 1; j <= 4320; j++) { stepInto(P, x, 0); if (val() <= thr) return j * 10; }
    return -1;
  };

  /* ---------- окно декураризации: порог по клинической длительности (T1 25 %) ---------- */
  E.REV = {
    Rocuronium: { dose: 0.6, t: 31, cap: 1.03, src: '0,6 мг/кг → T1 25 % через 31 мин (инструкция)' },
    Vecuronium: { dose: 0.1, t: 35, cap: 0.12, src: '0,1 мг/кг → T1 25 % через ~35 мин (инструкция FDA: 25–40 мин)' },
    Atracurium: { dose: 0.5, t: 40, cap: 0.58, src: '0,5 мг/кг → T1 25 % через ~40 мин (инструкция: первая поддерживающая доза через 20–45 мин)' },
    Cisatracurium: { dose: 0.1, t: 42, cap: 0.18, src: '0,1 мг/кг → T1 25 % через 42 мин (инструкция FDA; в британской — 45 мин)' },
    Pancuronium: { dose: 0.1, t: 117, src: '0,1 мг/кг → T1 25 % через 117 мин (Caldwell 1988)' },
    Pipecuronium: { dose: 0.07, t: 98, src: '0,07 мг/кг → T1 25 % через 98 мин (Caldwell 1988)' }
  };
  E.revThreshold = function (c, model, patient) {
    if (model.tof && c.valid) return model.tof.ec50 * Math.pow(0.6 / 0.4, 1 / model.tof.g);
    var r = E.REV[model.drug]; if (!r || !c.valid || model.age[1] < 16) return 0;
    if (c.p.renal || c.p.temp) { var pn = {}; for (var kk in patient) pn[kk] = patient[kk]; pn.renal = 'norm'; pn.cr = 0; pn.temp = 0; c = E.compile(model, pn); }  /* порог — по норме, длительность удлинится за счёт клиренса */
    var x = [r.dose * patient.weight, 0, 0, 0];
    for (var i = 0; i < r.t * 6; i++) stepInto(c.P10, x, 0);
    var v = c.hasCe ? x[3] : x[0] / c.p.V1;
    return c.hasCe && r.cap ? Math.min(v, r.cap) : v;
  };

  /* ---------- суммарный эффект: Hannivoort 2016 (севофлуран + пропофол + опиоид) ---------- */
  E.OPI = { Remifentanil: 1, Fentanyl: 1.37 / 1.67, Sufentanil: 1.37 / 0.145, Alfentanil: 1000 * 1.37 / 28.8 };
  E.ptol = function (sevoEq, ceProp, remiEq) {
    var U = (sevoEq / 2.59 + ceProp / 7.58) * (1 + remiEq / 1.36), g = Math.pow(U, 5.22);
    return g / (1 + g);
  };
  E.tofRatio = function (model, ce) { var t = model.tof, x = Math.pow(ce / t.ec50, t.g); return Math.min(100, t.e0 * (1 - x / (1 + x))); };
  E.bisEst = function (prop, sevoEq, age) {
    var U = prop / (3.08 * Math.exp(-0.00635 * (age - 35))) + sevoEq / 1.12, g = U <= 1 ? 1.47 : 1.89, x = Math.pow(U, g);
    return 93 * (1 - x / (1 + x));
  };
  E.MACAWAKE = 0.34;
  E.fentMacRed = function (c) { return c > 0 ? 0.867 * c / (1.336 + c) : 0; };

  /* ---------- ингаляционные анестетики: поглощение и распределение ---------- */
  E.AGENTS = {
    sevo: { name: 'Севофлуран', short: 'Sevo', bg: 0.65, vrg: 1.7, mus: 3.1, fat: 48, mac40: 1.8, max: 8, vap: 182, color: '#f5c400' },
    des: { name: 'Десфлуран', short: 'Des', bg: 0.42, vrg: 1.3, mus: 2.0, fat: 27, mac40: 6.6, max: 18, vap: 209, color: '#3b9dff' },
    iso: { name: 'Изофлуран', short: 'Iso', bg: 1.4, vrg: 1.6, mus: 2.9, fat: 45, mac40: 1.17, max: 5, vap: 195, color: '#b07cff' }
  };
  E.N2O = { name: 'N₂O', bg: 0.47, vrg: 1.1, mus: 1.2, fat: 2.3, mac40: 104, color: '#2f6bff' };
  E.macAge = function (agent, age) { return (agent === 'n2o' ? E.N2O : E.AGENTS[agent]).mac40 * Math.pow(10, -0.00269 * (Math.max(1, age) - 40)) * E.macTemp; };
  E.gasBody = function (p) {
    var s = p.weight / 70, f = Math.pow(s, 0.75);
    var co = 5 * f * (p.age > 30 ? Math.max(0.5, 1 - 0.008 * (p.age - 30)) : 1);
    return { ckt: 8, frc: 2.5 * s, vVrg: 6 * s, vMus: 33 * s, vFat: 14.5 * s, fVrg: 0.76, fMus: 0.18, fFat: 0.06, co: co, vd: 2.2 * p.weight, vo2: 0.01 * Math.pow(p.weight, 0.75) };
  };
  E.alvVent = function (mv, vt, vd) { return vt > vd ? mv * (1 - vd / vt) : 0; };
  /* события: {t, agent, del, n2o (% в свежем газе), fgf, mv, vt (мл), coK, closed}; шаг записи 1 с */
  E.gasSim = function (events, tEnd, body) {
    var N = Math.max(1, Math.ceil(tEnd)), mk = function () { return new Float32Array(N + 1); };
    var o = { N: N, del: mk(), ckt: mk(), alv: mk(), vrg: mk(), mus: mk(), fat: mk(), ven: mk(), nCkt: mk(), nAlv: mk(), nVrg: mk(), up: mk(), used: mk(), taken: mk(), fgf: mk(), va: mk(), co: mk() };
    var ev = events.slice().sort(function (a, b) { return a.t - b.t; }), ei = 0, set = null, ag = E.AGENTS.sevo, n = E.N2O;
    var a = { ckt: 0, alv: 0, vrg: 0, mus: 0, fat: 0 }, b = { ckt: 0, alv: 0, vrg: 0, mus: 0, fat: 0 }, used = 0, taken = 0, dt = 0.5 / 60;
    for (var i = 0; i <= N; i++) {
      while (ei < ev.length && ev[ei].t <= i) { set = ev[ei++]; ag = E.AGENTS[set.agent] || ag; }
      var VA = 0, CO = body.co, FGF = 0, del = 0, dn = 0, upA = 0, venA = 0;
      if (set) { VA = E.alvVent(set.mv, set.vt, body.vd); CO = body.co * (set.coK || 1); del = set.del; dn = set.n2o || 0; FGF = set.fgf; }
      var qV = CO * body.fVrg, qM = CO * body.fMus, qF = CO * body.fFat;
      if (set && set.closed) FGF = Math.max(0.15, body.vo2 + Math.max(0, o.up[Math.max(0, i - 1)]));
      for (var k = 0; k < 2 && i < N; k++) {
        venA = (qV * a.vrg + qM * a.mus + qF * a.fat) / CO; var venN = (qV * b.vrg + qM * b.mus + qF * b.fat) / CO;
        upA = CO * ag.bg * (a.alv - venA) / 100; var upN = CO * n.bg * (b.alv - venN) / 100, tot = upA + upN;
        if (set && set.closed) FGF = Math.max(0.15, body.vo2 + Math.max(0, tot));
        var VAin = Math.max(0, VA + tot);
        var dAc = (FGF * (del - a.ckt) + VA * (a.alv - a.ckt)) / body.ckt, dNc = (FGF * (dn - b.ckt) + VA * (b.alv - b.ckt)) / body.ckt;
        var dAa = (VAin * a.ckt - VA * a.alv - 100 * upA) / body.frc, dNa = (VAin * b.ckt - VA * b.alv - 100 * upN) / body.frc;
        a.vrg += qV * (a.alv - a.vrg) / (body.vVrg * ag.vrg) * dt; a.mus += qM * (a.alv - a.mus) / (body.vMus * ag.mus) * dt; a.fat += qF * (a.alv - a.fat) / (body.vFat * ag.fat) * dt;
        b.vrg += qV * (b.alv - b.vrg) / (body.vVrg * n.vrg) * dt; b.mus += qM * (b.alv - b.mus) / (body.vMus * n.mus) * dt; b.fat += qF * (b.alv - b.fat) / (body.vFat * n.fat) * dt;
        a.ckt = Math.max(0, a.ckt + dAc * dt); b.ckt = Math.max(0, b.ckt + dNc * dt); a.alv = Math.max(0, a.alv + dAa * dt); b.alv = Math.max(0, b.alv + dNa * dt);
        used += FGF * del / 100 * dt; taken += upA * dt;
      }
      o.del[i] = del; o.ckt[i] = a.ckt; o.alv[i] = a.alv; o.vrg[i] = a.vrg; o.mus[i] = a.mus; o.fat[i] = a.fat; o.ven[i] = (qV * a.vrg + qM * a.mus + qF * a.fat) / CO;
      o.nCkt[i] = b.ckt; o.nAlv[i] = b.alv; o.nVrg[i] = b.vrg; o.up[i] = upA; o.used[i] = used; o.taken[i] = taken; o.fgf[i] = FGF; o.va[i] = VA; o.co[i] = CO;
    }
    return o;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = E; else root.TIVA = E;
})(typeof self !== 'undefined' ? self : this);
