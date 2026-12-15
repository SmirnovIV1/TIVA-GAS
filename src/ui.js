(function () {
  'use strict';
  var E = self.TIVA, KEY = 'tivasim_v2';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var GC = ['#f5c400', '#ff8a3d', '#4aa8ff', '#ff5d5d'], FONT = '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif';
  var GRID = 'rgba(255,255,255,.07)', MUT = '#8b93a1';

  /* ---------- состояние ---------- */
  function def() {
    return { patient: { age: 40, weight: 70, height: 170, sex: 'm' }, drugs: [], marks: [], sel: null, caseId: null, caseLabel: '', caseOp: '', clock: { run: false, base: 0, wall: 0, speed: 1 }, startWall: null,
      win: 1800, sound: false, uid: 1, defModel: {}, fxMetric: 'ptol', sim: false, wkStop: 0, wkFgf: 6, gas: { cur: { agent: 'sevo', del: 0, n2o: 0, fgf: 4, mv: 5.9, vt: 490, coK: 1, closed: false }, events: [], et: null } };
  }
  var recovery = false, unreadSession = null;
  function object(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function events(v) { return Array.isArray(v) && v.every(function (ev) { return object(ev) && typeof ev.t === 'number' && isFinite(ev.t) && ev.t >= 0; }); }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw === null) return def();
      unreadSession = raw;
      var s = JSON.parse(raw);
      if (!object(s) || !object(s.patient) || !Array.isArray(s.drugs) || !object(s.gas) || !object(s.gas.cur)) throw Error('session');
      var d = def(); for (var k in d) if (Object.prototype.hasOwnProperty.call(s, k)) d[k] = s[k];
      if (!object(d.clock) || !isFinite(d.clock.base) || !isFinite(d.clock.wall) || ![1, 10, 60].includes(d.clock.speed) ||
          !object(d.defModel) || !events(d.marks) || !events(d.gas.events) ||
          !Object.prototype.hasOwnProperty.call(E.AGENTS, d.gas.cur.agent) ||
          !d.drugs.every(function (x) { return object(x) && events(x.events) && E.modelById(x.model); })) throw Error('session');
      if (s.sim == null) d.sim = d.startWall ? (d.clock.speed !== 1 || !d.clock.run) : false;
      return d;
    } catch (e) { recovery = true; return def(); }
  }
  var S = load(), R = {}, G = { sim: null, tEnd: 0, dirty: true, body: null, lastWall: 0, lastT: -1 }, tab = 'tiva', hover = null;
  var VER = 0; E.setTemp(S.patient);
  function save() { VER++; if (recovery) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
  function real() { return !!S.startWall && !S.sim; }
  function now() { if (real()) return Math.max(0, (Date.now() - S.startWall) / 1000); var c = S.clock; return c.run ? c.base + (Date.now() - c.wall) / 1000 * c.speed : c.base; }
  function rebase() { var t = now(); S.clock.base = t; S.clock.wall = Date.now(); }
  function toSim(run, speed) { var t = now(); S.sim = true; S.clock = { run: run, base: t, wall: Date.now(), speed: speed || 1 }; }
  function started() { return real() || S.clock.run || S.clock.base > 0.5; }
  function ensureStarted() { if (!started() && !S.sim) { S.startWall = Date.now(); S.sim = false; S.clock = { run: true, base: 0, wall: Date.now(), speed: 1 }; paintClock(); } }
  function wallHM(ms) { var d = new Date(ms); return p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  function clk(t) { return real() ? wallHM(S.startWall + t * 1000) : hms(t); }
  /* сдвиг начала анестезии раньше на sec секунд с сохранением реального времени всех записей */
  function shiftStart(sec) {
    sec = Math.round(sec); if (!(sec > 0)) return;
    S.startWall -= sec * 1000;
    S.drugs.forEach(function (d) { d.events.forEach(function (e) { e.t += sec; }); d.volT = (d.volT || 0) + sec; if (R[d.uid]) R[d.uid].dirty = true; });
    S.marks.forEach(function (m) { m.t += sec; }); S.gas.events.forEach(function (e) { e.t += sec; }); G.dirty = true; G.lastT = -1;
    note('Начало анестезии перенесено на ' + wallHM(S.startWall)); paintClock();
  }
  var noteT = null;
  function note(msg) { var n = $('#note'); n.textContent = msg; n.classList.add('show'); clearTimeout(noteT); noteT = setTimeout(function () { n.classList.remove('show'); }, 4000); }

  /* ---------- формат ---------- */
  function num(v) { var x = parseFloat(String(v).replace(',', '.').replace(/\s/g, '')); return isFinite(x) ? x : NaN; }
  function fx(x, d) { return isFinite(x) ? x.toFixed(d).replace('.', ',') : '—'; }
  function fa(x) { var a = Math.abs(x); if (a < 0.0005) return '0'; return fx(x, a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3); }
  function fs(x) { return isFinite(x) ? String(+x.toPrecision(3)).replace('.', ',') : '—'; }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function hms(t) { t = Math.max(0, Math.floor(t)); return Math.floor(t / 3600) + ':' + p2(Math.floor(t / 60) % 60) + ':' + p2(t % 60); }
  function dur(t) { t = Math.round(t); return t < 3600 ? Math.floor(t / 60) + ':' + p2(t % 60) : Math.floor(t / 3600) + ' ч ' + p2(Math.floor(t / 60) % 60) + ' м'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function nice125(x) { if (!(x > 0)) return 1; var p = Math.pow(10, Math.floor(Math.log10(x))), r = x / p; return (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * p; }
  function niceMax(v) { if (!(v > 0)) return 1; var p = Math.pow(10, Math.floor(Math.log10(v))), c = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]; for (var k = 0; k < c.length; k++) if (c[k] * p >= v) return c[k] * p; return 10 * p; }
  function isFlow(e) { return e.type === 'rate' || e.type === 'target'; }
  function drugById(uid) { for (var i = 0; i < S.drugs.length; i++) if (S.drugs[i].uid === uid) return S.drugs[i]; return null; }
  function selDrug() { return drugById(S.sel) || S.drugs[0] || null; }
  function lastEventT() { var l = 0; S.drugs.forEach(function (d) { d.events.forEach(function (e) { if (e.t > l) l = e.t; }); }); S.gas.events.forEach(function (e) { if (e.t > l) l = e.t; }); S.marks.forEach(function (e) { if (e.t > l) l = e.t; }); return l; }
  function needEnd() { var t = now(); return Math.max(t + 7200, t * 1.25 + 900, lastEventT() + 1800); }

  /* ---------- расчёт ---------- */
  function getR(d) {
    var r = R[d.uid];
    if (!r || r.dirty) { var m = E.modelById(d.model); r = R[d.uid] = { m: m, c: E.compile(m, S.patient), sim: null, tEnd: 0 }; r.thr = m.grp === 3 ? (d.thrUser > 0 ? d.thrUser : E.revThreshold(r.c, m, S.patient)) : d.awake; }
    var need = needEnd();
    if (r.c.valid && (!r.sim || r.tEnd < need)) { r.tEnd = Math.ceil((need + 3600) / 1800) * 1800; r.sim = E.simulate(r.c, d.events, r.tEnd, d.maxRate * d.conc / 60); }
    return r;
  }
  function getG() {
    var need = needEnd();
    if (G.dirty || !G.body || G.tEnd < need) {
      G.body = E.gasBody(S.patient); G.tEnd = Math.ceil((need + 3600) / 1800) * 1800; G.dirty = false;
      G.sim = S.gas.events.length ? E.gasSim(S.gas.events, G.tEnd, G.body) : null;
    }
    return G;
  }
  /* ---------- потенцирование миорелаксантов ингаляционным анестетиком ---------- */
  var POT = { key: null, arr: null };
  /* ряды потенцирования: vol — уравновешенная доля МАК летучего анестетика, mg — прирост Mg²⁺ (ммоль/л) */
  function potArr() {
    var g = getG(), mk = S.marks.filter(function (m) { return m.mg > 0; }).map(function (m) { return m.t + ':' + m.mg; }).join(','),
      key = (g.sim ? VER + '|' + g.tEnd + '|' + S.gas.cur.agent : 'none') + '|' + mk + '|' + G.tEnd + '|' + S.patient.weight + '|' + E.crcl(S.patient);
    if (POT.key !== key) POT = { key: key, arr: { vol: g.sim ? E.potSeries(g.sim, S.gas.cur.agent, S.patient.age) : null, mg: E.mgSeries(S.marks, G.tEnd, S.patient) } };
    return POT.arr;
  }
  function potK(d) { return E.VOLPOT[d.model] || 0; }
  function potParts(d, t, arr) {
    arr = arr || potArr(); var i = Math.max(0, Math.round(t)), o = { v: 1, mg: 1, tp: 1 }, kv = E.VOLPOT[d.model], km = E.MGPOT[d.model], kt = E.TEMPPOT[d.model], dT = E.tempDelta(S.patient);
    if (kv && arr.vol) o.v = 1 + kv * arr.vol[Math.min(arr.vol.length - 1, i)];
    if (km && arr.mg) o.mg = 1 + km * arr.mg[Math.min(arr.mg.length - 1, i)];
    if (kt && dT) o.tp = 1 + kt * dT;
    return o;
  }
  function hasPot(d) { var a = potArr(); return !!((E.VOLPOT[d.model] && a.vol) || (E.MGPOT[d.model] && a.mg) || (E.TEMPPOT[d.model] && E.tempDelta(S.patient))); }
  /* множитель эффекта миорелаксанта в момент t (с) */
  function potAt(d, t, arr) { var o = potParts(d, t, arr); return o.v * o.mg * o.tp; }
  function potNow(d) { return potAt(d, now()); }
  function potTxt(d, t) { var o = potParts(d, t), a = [], f = function (x) { return '×' + fx(x, 2); }; if (o.v > 1.02) a.push(E.AGENTS[S.gas.cur.agent].short + ' ' + f(o.v)); if (o.mg > 1.02) a.push('Mg ' + f(o.mg)); if (o.tp > 1.02) a.push('t° ' + f(o.tp)); return a.join(', '); }
  function lastSug(d, t) { var ls = null, lb = -1; d.events.forEach(function (e) { if (e.t > t + 1) return; if (e.type === 'sug' && (!ls || e.t >= ls.t)) ls = e; if (e.type === 'bolus') lb = Math.max(lb, e.t); }); return ls && ls.t >= lb ? ls : null; }

  function changed(d) { if (d && R[d.uid]) R[d.uid].dirty = true; save(); renderAll(); }
  function dmTag(p) { p = p || S.patient; var k = p.dm || 'tbw'; return k === 'tbw' || p.age < 16 ? '' : ' ' + { ibw: 'ИдМТ', abw: 'СкМТ', lbm: 'ТМТ' }[k]; }
  function rateTxt(m, ratePerMin, W) { return m.u === 2 ? fa(ratePerMin / W) + ' мкг/кг/мин' : fa(ratePerMin * 60 / W) + ' мг/кг/ч'; }
  function fxAt(i, manual) {
    var g = getG(), p = S.patient, ag = S.gas.cur.agent, A = E.AGENTS[ag], et = 0, n2 = 0;
    if (g.sim) { var j = Math.min(g.sim.N, Math.max(0, Math.round(i))); et = g.sim.alv[j]; n2 = g.sim.nAlv[j]; }
    if (manual && S.gas.et != null) et = S.gas.et;
    var o = { et: et, n2: n2, macV: et / E.macAge(ag, p.age), macN: n2 / E.macAge('n2o', p.age), prop: 0, opi: 0, fent: 0 };
    S.drugs.forEach(function (d) {
      var r = getR(d); if (!r.sim) return; var k = Math.min(r.sim.N, Math.max(0, Math.round(i))), c = r.c.hasCe ? r.sim.Ce[k] : r.sim.Cp[k];
      if (r.m.drug === 'Propofol') o.prop += c; if (E.OPI[r.m.drug]) o.opi += c * E.OPI[r.m.drug]; if (r.m.drug === 'Fentanyl') o.fent += c;
    });
    o.mac = o.macV + o.macN; o.ptol = E.ptol((et / A.mac40 + n2 / 104) * 1.8, o.prop, o.opi);
    var br = g.sim && !(manual && S.gas.et != null) ? g.sim.vrg[Math.min(g.sim.N, Math.max(0, Math.round(i)))] : et;
    o.bis = E.bisEst(o.prop, br / A.mac40 * 1.8, p.age); o.macEq = o.mac / (1 - E.fentMacRed(o.opi / E.OPI.Fentanyl));
    return o;
  }

  /* ---------- плашки и панель выбранного препарата ---------- */
  var alarms = {};
  function renderStruct() {
    paintCaseBar();
    var has = S.drugs.length > 0; if (!drugById(S.sel)) S.sel = has ? S.drugs[0].uid : null;
    $('#tEmpty').style.display = has ? 'none' : ''; $('#chartCard').style.display = has ? '' : 'none'; $('#sel').style.display = has ? '' : 'none';
    $('#chips').innerHTML = S.drugs.map(function (d) { var m = E.modelById(d.model); return '<button class="chip g' + m.grp + (d.uid === S.sel ? ' sel' : '') + '" data-uid="' + d.uid + '"><i></i><span><span class="n">' + m.ru + '</span><br><span class="v" data-v>—</span></span><span data-al></span></button>'; }).join('') + '<button class="chip add" id="tAdd">+ Препарат</button>';
    var d = selDrug(), box = $('#sel');
    if (d) {
      var m = E.modelById(d.model), rel = m.grp === 3;
      var opts = E.MODELS.filter(function (x) { return x.drug === m.drug; }).map(function (x) { return '<option value="' + x.id + '"' + (x.id === m.id ? ' selected' : '') + '>' + esc(x.label) + (x.isNew ? ' · НОВАЯ' : '') + ' · ' + fs(x.age[0]) + '–' + fs(x.age[1]) + ' лет</option>'; }).join('');
      box.className = 'card g' + m.grp;
      box.innerHTML = '<div class="dhead"><div class="dname">' + m.ru + '</div>' + (m.isNew ? '<span class="new">НОВАЯ</span>' : '') + '<select class="msel" aria-label="Модель">' + opts + '</select></div><div class="dwarn" hidden></div>' +
        '<div class="stats"><div class="stat main"><div class="l" data-k="l1"></div><div class="v" data-k="v1">—</div><div class="s" data-k="s1"></div></div>' +
        '<div class="stat"><div class="l" data-k="l2">Скорость, мл/ч</div><div class="v" data-k="v2">—</div><div class="s" data-k="s2"></div></div>' +
        '<div class="stat" data-k="b3"><div class="l">Введено, ' + m.doseUnit + '</div><div class="v" data-k="v3">—</div><div class="s" data-k="s3"></div></div>' +
        '<div class="stat" data-k="b4"><div class="l">' + (rel ? 'Окно прозерина' : 'Пробуждение через') + '</div><div class="v" data-k="v4">—</div><div class="s" data-k="s4"></div></div></div>' +
        '<div class="quick"><button class="btn pri" data-a="bolus">Болюс…</button>' + (d.plan > 0 && !d.events.some(function (e) { return e.type === 'bolus'; }) ? '<button class="btn planq" data-q="' + d.plan + '">План: ' + fs(d.plan) + ' ' + m.doseUnit + '</button>' : '') + quickDoses(d, m).filter(function (v) { return !(d.plan > 0 && Math.abs(v - d.plan) < 1e-9 && !d.events.some(function (e) { return e.type === 'bolus'; })); }).map(function (v) { return '<button class="btn" data-q="' + v + '">' + fs(v) + ' ' + m.doseUnit + '</button>'; }).join('') + '</div>' +
        '<div class="when" id="qWhen"><span>Когда:</span><button data-wo="0">сейчас</button><button data-wo="5">−5</button><button data-wo="10">−10</button><button data-wo="15">−15</button><button data-wo="30">−30</button><button data-wo="hm" id="qHM">⏱ время…</button></div><div class="whenTxt" id="qTxt"></div>' +
        '<div class="acts2"><button class="btn sm on" data-a="adv">🎯 Подобрать дозу</button><button class="btn sm" data-a="rate">Инфузия</button><button class="btn sm" data-a="target">Цель (TCI)</button><button class="btn sm" data-a="stop">Стоп инфузии</button>' + (rel ? (E.SUG.drugs[m.drug] ? '<button class="btn sm" data-a="sug">💊 Сугаммадекс</button>' : '') : '<button class="btn sm" data-a="wake">План пробуждения</button>') + '<button class="btn sm" data-a="cfg">Настройки</button>' +
        '<button class="btn sm' + (S.defModel[m.drug] === m.id ? ' on' : '') + '" data-a="def">' + (S.defModel[m.drug] === m.id ? '★ модель по умолчанию' : '☆ сделать моделью по умолчанию') + '</button><span class="grow"></span><button class="btn sm bad" data-a="del">Убрать</button></div>';
      $('.msel', box).onchange = function () { var nm = E.modelById(this.value); d.model = nm.id; d.awake = nm.awake; d.trLo = nm.trLo; d.trHi = nm.trHi; if (R[d.uid]) R[d.uid].dirty = true; save(); renderStruct(); };
    }
    paintQWhen(); renderAll();
  }
  var PRE = { Propofol: [20, 50, 100, 150, 200], Fentanyl: [50, 100, 200], Sufentanil: [5, 10, 20], Remifentanil: [25, 50, 100], Alfentanil: [0.5, 1], Ketamine: [10, 25, 50], Midazolam: [1, 2, 5], Diazepam: [5, 10], Thiopental: [100, 250, 500], Dexmedetomidine: [10, 20, 50],
    Rocuronium: [10, 20, 50], Pipecuronium: [1, 2, 4], Pancuronium: [1, 2, 4], Vecuronium: [1, 2, 5], Atracurium: [10, 25, 50], Cisatracurium: [2, 5, 10] };
  function quickDoses(d, m) { var out = (d.rec || []).slice(0, 3); (PRE[m.drug] || [m.step, m.step * 2, m.step * 5]).forEach(function (v) { if (out.indexOf(v) < 0 && out.length < 6) out.push(v); }); return out.sort(function (a, b) { return a - b; }); }
  var qWhen = { off: 0 };
  function paintQWhen() {
    var box = $('#qWhen'); if (!box) return;
    $$('button', box).forEach(function (b) { var v = b.dataset.wo; b.classList.toggle('active', v === 'hm' ? qWhen.wall != null : qWhen.wall == null && +v === qWhen.off); });
    $('#qHM').textContent = qWhen.wall != null ? '⏱ ' + wallHM(qWhen.wall) : '⏱ время…';
    var tx = $('#qTxt'); if (qWhen.wall == null && !qWhen.off) { tx.textContent = ''; return; }
    var w = qWhen.wall != null ? qWhen.wall : Date.now() - qWhen.off * 60000;
    tx.textContent = real() || !started() ? 'Следующий болюс запишется на ' + wallHM(w) + ' (' + Math.round((Date.now() - w) / 60000) + ' мин назад)' : 'Следующий болюс запишется на ' + qWhen.off + ' мин раньше';
  }
  function qResolve() { var w = qWhen.wall != null ? { wall: qWhen.wall } : (real() || !started() ? { wall: Date.now() - qWhen.off * 60000 } : { t: Math.max(0, now() - qWhen.off * 60) }); qWhen = { off: 0 }; return resolveWhen(w); }
  function hmSheet() {
    var sh = openSheet('<h3>Время болюса</h3><div class="field"><label>По часам</label><div class="ui"><input id="hmI" type="time" value="' + wallHM(qWhen.wall || Date.now()) + '"></div></div><div class="hint" style="margin:-4px 0 12px">Затем нажмите нужную дозу — она запишется на это время.</div>' + FOOT('Выбрать'));
    $('#shX', sh).addEventListener('click', closeSheet);
    $('#shOk', sh).addEventListener('click', function () { var v = $('#hmI', sh).value; if (!v) return; qWhen = { wall: hmToWall(v) }; closeSheet(); paintQWhen(); });
  }
  function noteBolus(d, v) { v = +v.toPrecision(4); d.rec = [v].concat((d.rec || []).filter(function (x) { return x !== v; })).slice(0, 3); }
  $('#chips').addEventListener('click', function (e) { var b = e.target.closest('.chip'); if (!b) return; if (b.id === 'tAdd') return addSheet(); S.sel = +b.dataset.uid; save(); renderStruct(); });
  $('#sel').addEventListener('click', function (ev) {
    var d = selDrug(), wb = ev.target.closest('[data-wo]');
    if (wb) { if (wb.dataset.wo === 'hm') { if (real() || !started()) hmSheet(); else note('Точное время по часам доступно в режиме реального времени'); } else qWhen = { off: +wb.dataset.wo }; paintQWhen(); return; }
    var qb = ev.target.closest('[data-q]');
    if (qb && d) { if (qb.disabled) return; qb.disabled = true; var mm = E.modelById(d.model), t = qResolve(); noteBolus(d, +qb.dataset.q); addEvent(d, { t: t, type: 'bolus', v: +qb.dataset.q }); renderStruct(); note(mm.ru + ' ' + fs(+qb.dataset.q) + ' ' + mm.doseUnit + ' — записано на ' + clk(t)); return; }
    var b = ev.target.closest('[data-a]'); if (!b || !d) return; var a = b.dataset.a;
    if (a === 'def') { var mm = E.modelById(d.model); if (S.defModel[mm.drug] === mm.id) delete S.defModel[mm.drug]; else S.defModel[mm.drug] = mm.id; save(); renderStruct(); return; }
    if (a === 'adv') return advSheet(d);
    if (a === 'sug') return sugSheet(d);
    if (a === 'bolus' || a === 'rate' || a === 'target') doseSheet(a, d); else if (a === 'cfg') cfgSheet(d); else if (a === 'wake') wakeSheet(d);
    else if (a === 'stop') addEvent(d, { t: Math.round(now()), type: 'rate', v: 0 });
    else if (a === 'del') { if (b.dataset.arm) { S.drugs = S.drugs.filter(function (x) { return x !== d; }); delete R[d.uid]; S.sel = null; save(); renderStruct(); } else { b.dataset.arm = 1; b.textContent = 'Точно убрать?'; setTimeout(function () { delete b.dataset.arm; b.textContent = 'Убрать'; }, 2500); } }
  });
  function modeAt(d, t) { var cur = null, ct = -1; d.events.forEach(function (e) { if (isFlow(e) && e.t <= t && e.t >= ct) { ct = e.t; cur = e; } }); return cur; }
  function updateDrugs() {
    var t = now(), W = E.doseMass(S.patient), sd = selDrug();
    S.drugs.forEach(function (d) {
      var r = getR(d), m = r.m, chip = $('.chip[data-uid="' + d.uid + '"]'), hasCe = r.c.hasCe; alarms[d.uid] = null;
      if (!r.sim) { if (chip) $('[data-v]', chip).textContent = 'н/п'; }
      var sim = r.sim, i = sim ? Math.min(sim.N, Math.max(0, Math.round(t))) : 0, cp = sim ? sim.Cp[i] : 0, ce = sim ? sim.Ce[i] : 0, rate = sim ? sim.rate[i] : 0, tot = sim ? sim.total[i] : 0;
      if (chip && sim) $('[data-v]', chip).innerHTML = fa(hasCe ? ce : cp) + ' <small>' + m.concUnit + '</small>';
      var rem = 0, left = Infinity, al = 0;
      if (sim) { var i0 = Math.min(sim.N, Math.max(0, Math.round(d.volT || 0))); rem = d.vol - Math.max(0, tot - sim.total[i0]) / d.conc; left = rate > 0 ? rem / (rate / d.conc) : Infinity; al = t > i0 && rem <= 0 && rate > 0 ? 2 : (isFinite(left) && left < 5 ? 1 : 0); }
      if (al) alarms[d.uid] = { lvl: al, txt: m.ru + (al === 2 ? ': шприц пуст' : ': шприц закончится через ' + fx(Math.max(0, left), 0) + ' мин') };
      /* напоминание о повторной дозе */
      var rm = null, rs = REM[d.uid] || (REM[d.uid] = { armed: false, ack: false });
      if (sim && remOn(d, m) && !(rate > 0) && d.events.length && !(m.grp === 3 && lastSug(d, t))) {
        var thr = remThr(d, r), lvlNow = hasCe ? ce : cp;
        if (thr > 0) {
          if (m.grp === 3) lvlNow *= potNow(d);
          if (lvlNow >= thr * 1.03) { if (!rs.armed) rs.ack = false; rs.armed = true; }
          if (rs.armed) {
            var pa2 = m.grp === 3 ? potArr() : null, pf = pa2 ? function (t) { return potAt(d, t, pa2); } : null;
            var tbR = lvlNow > thr ? E.timeToBelowP(r.c, sim, i, thr, pf) : 0, nm = (hasCe ? 'Ce ' : 'Cp ') + 'ниже ' + fs(thr) + ' ' + m.concUnit;
            var what2 = m.grp === 3 ? 'блок уходит (≈ T1 25 %) — добавьте дозу, если операция продолжается' : nm + ' — повторная доза?';
            if (tbR === 0) rm = { lvl: 2, txt: m.ru + ': ' + what2 };
            else if (tbR > 0 && tbR <= 120) rm = { lvl: 1, txt: m.ru + ': через ' + dur(tbR) + ' ' + (m.grp === 3 ? 'блок начнёт уходить' : nm) };
          }
        }
      } else if (rate > 0) rs.armed = false;
      if (rm && rs.ack) rm = null;
      REM[d.uid].cur = rm;
      if (chip) $('[data-al]', chip).innerHTML = al ? '<span class="al"></span>' : rm ? '<span class="al amb"></span>' : '';
      if (d !== sd) return;
      var el = $('#sel'), set = function (k, v) { var n = $('[data-k=' + k + ']', el); if (n && n.textContent !== v) n.textContent = v; };
      var warn = $('.dwarn', el), wt = [];
      if (!r.c.valid) wt.push('Модель неприменима к этому пациенту (расчётные параметры вне допустимых значений). Выберите другую модель.');
      else if (S.patient.age < m.age[0] || S.patient.age > m.age[1]) wt.push('Возраст вне диапазона модели (' + fs(m.age[0]) + '–' + fs(m.age[1]) + ' лет).');
      if (m.note) wt.push(m.note);
      var ob = E.obesityNote(m, S.patient); if (ob) wt.push(ob);
      if (r.c.p.renal) wt.push('Почки: ' + { mod: 'умеренное', sev: 'тяжёлое' }[E.renalCat(S.patient)] + ' снижение функции — клиренс ×' + fx(r.c.p.renal, 2) + ' (' + E.RENAL[m.drug].src + ').');
      if (r.c.p.temp) wt.push('Гипотермия ' + fx(S.patient.temp, 1) + ' °C: клиренс ×' + fx(r.c.p.temp.f, 2) + (E.TEMPPOT[d.model] ? ', эффект ×' + fx(1 + E.TEMPPOT[d.model] * r.c.p.temp.dT, 2) + ' (Caldwell 2000, Heier 1991, Leslie 1995)' : ' (Leslie 1995)') + '.');
      warn.hidden = !wt.length; warn.textContent = wt.join(' '); warn.classList.toggle('err', !r.c.valid);
      if (!sim) { ['v1', 'v2', 'v3', 'v4'].forEach(function (k) { set(k, '—'); }); return; }
      set('l1', (hasCe ? 'Ce, ' : 'Cp, ') + m.concUnit); set('v1', fa(hasCe ? ce : cp)); set('s1', hasCe ? 'Cp ' + fa(cp) : 'эффект. зона не задана');
      var md = modeAt(d, t), mtxt = md && md.type === 'target' && md.v > 0 ? 'TCI ' + (md.mode === 'e' && hasCe ? 'Ce ' : 'Cp ') + fs(md.v) : '';
      var inf = rate > 0 || d.events.some(isFlow), lb = null; d.events.forEach(function (e) { if (e.type === 'bolus' && e.t <= t && (!lb || e.t >= lb.t)) lb = e; });
      if (inf || !lb) { set('l2', 'Скорость, мл/ч'); set('v2', fa(rate * 60 / d.conc)); set('s2', rate > 0 ? rateTxt(m, rate, W) + (mtxt ? ' · ' + mtxt : '') : (mtxt || (inf ? 'инфузия остановлена' : 'болюсов ещё не было'))); }
      else { var tl = m.grp !== 3 && d.trLo > 0 ? E.timeToBelow(r.c, sim, i, d.trLo) : null; set('l2', 'Последний болюс'); set('v2', fa(lb.v) + ' ' + m.doseUnit); set('s2', dur(t - lb.t) + ' назад' + (tl == null ? '' : tl === 0 ? ' · ниже зелёной зоны' : tl > 0 ? ' · до низа зоны ' + dur(tl) : '')); }
      var b3 = $('[data-k=b3]', el); set('v3', fa(tot)); set('s3', rem <= 0 ? 'шприц пуст' : 'шприц ' + fx(rem, 1) + ' мл' + (isFinite(left) ? ' · ' + fx(left, 0) + ' мин' : ''));
      b3.classList.toggle('alarm', al === 2); b3.classList.toggle('soon', al === 1);
      var b4 = $('[data-k=b4]', el), rel = m.grp === 3, nm = hasCe ? 'Ce ' : 'Cp '; b4.classList.remove('open');
      if (r.thr > 0) {
        var tb = E.timeToBelow(r.c, sim, i, r.thr), given = tot > 0;
        if (rel) {
          var pa = potArr(), lvlP = function (k) { return (hasCe ? sim.Ce[k] : sim.Cp[k]) * potAt(d, k, pa); };
          var k = i; while (k < sim.N && lvlP(k) > r.thr) k++;
          var pn = potAt(d, i, pa), tofTxt = m.tof ? 'TOF ≈ ' + fx(E.tofRatio(m, ce * pn), 0) + ' % · ' : '';
          var ptx = potTxt(d, i), pTxt = ptx ? ' · эффект усилен: ' + ptx : '', sgE = lastSug(d, t);
          if (sgE && given) { b4.classList.add('open'); set('v4', 'устранён'); set('s4', 'сугаммадекс ' + clk(sgE.t) + ' ' + fs(sgE.v) + ' мг' + (sim.Ce && (hasCe ? sim.Ce[i] : sim.Cp[i]) * pn > r.thr * 0.5 ? ' · остаток блока по модели — контроль TOF' : ' · TOF ≥ 0,9 обычно через 2–3 мин')); }
          else if (k === i && given) { b4.classList.add('open'); set('v4', 'открыто'); set('s4', tofTxt + 'по модели — проверьте TOF'); }
          else { set('v4', !given ? '—' : k >= sim.N ? '>2 ч' : 'через ' + dur(k - i)); set('s4', tofTxt + 'порог ' + nm + fs(r.thr) + (m.tof ? ' (TOF 0,4)' : ' (T1≈25 %)') + pTxt); }
        }
        else { set('v4', tb < 0 ? '>12 ч' : tb === 0 ? '—' : dur(tb)); set('s4', tb === 0 ? 'ниже порога ' + fs(r.thr) : 'до ' + nm + fs(r.thr) + ', если остановить'); }
      } else { set('v4', '—'); set('s4', rel ? 'нет данных — только TOF' : 'порог не задан'); }
    });
    var msgs = [], lvl = 0, fresh = false;
    S.drugs.forEach(function (d) { var a = alarms[d.uid]; if (a) { msgs.push(a.txt); lvl = Math.max(lvl, a.lvl); if (alarmSeen[d.uid] !== a.lvl) fresh = true; alarmSeen[d.uid] = a.lvl; } else alarmSeen[d.uid] = 0; });
    var rmsgs = [], rfresh = false;
    S.drugs.forEach(function (d) { var q = REM[d.uid] && REM[d.uid].cur; if (q) { rmsgs.push(q.txt); var key = q.lvl; if (remSeen[d.uid] !== key) { rfresh = true; remSeen[d.uid] = key; } } else remSeen[d.uid] = 0; });
    var toast = $('#toast'), all = msgs.concat(rmsgs); toast.classList.toggle('show', all.length > 0); toast.classList.toggle('amber', !msgs.length && rmsgs.length > 0);
    toast.innerHTML = all.map(esc).join('<br>') + (rmsgs.length ? '<div class="tsub">нажмите, чтобы скрыть напоминание</div>' : '');
    if (rmsgs.length && rfresh && (S.clock.run || real())) beep(1);
    if (msgs.length && S.clock.run && (fresh || (lvl === 2 && Date.now() - lastBeep > 15000))) { beep(lvl === 2 ? 3 : 1); lastBeep = Date.now(); }
  }
  var alarmSeen = {}, lastBeep = 0, REM = {}, remSeen = {};
  function remOn(d, m) { return d.remOn != null ? d.remOn : (m.grp === 2 || m.grp === 3); }
  function remThr(d, r) { return d.remThr > 0 ? d.remThr : r.m.grp === 3 ? r.thr : d.trLo; }

  /* ---------- прогноз пробуждения: всё остановлено в tStop ---------- */
  var FC = { key: null, res: null }, WK_H = 4 * 3600, WK_DT = 10;
  function forecast(tStop, tNow) {
    tStop = Math.max(0, Math.round(tStop / WK_DT) * WK_DT); tNow = Math.min(tStop, Math.max(0, Math.round((tNow == null ? tStop : tNow) / WK_DT) * WK_DT));
    var key = VER + '|' + tStop + '|' + tNow + '|' + S.wkFgf + '|' + (POT.key || ''); if (FC.key === key) return FC.res;
    var p = S.patient, N = WK_H / WK_DT, res = { tStop: tStop, hyp: new Float32Array(N + 1), parts: [], wake: null, breath: null, breathN: '', nmb: null, nmbN: '', any: false, gas: false, red: 0 };
    var opi = new Float32Array(N + 1), k, fcRelax = [];
    var gev = S.gas.events.filter(function (e) { return e.t < tStop; }).sort(function (a, b) { return a.t - b.t; }), gpot = null;
    if (gev.length) {
      var last = gev[gev.length - 1], e2 = {}; for (var q in last) e2[q] = last[q];
      e2.t = tStop; e2.del = 0; e2.n2o = 0; e2.closed = false; e2.fgf = Math.max(last.closed ? 0 : last.fgf, S.wkFgf); gev.push(e2);
      var g = E.gasSim(gev, tStop + WK_H, E.gasBody(p)); gpot = E.potSeries(g, last.agent, p.age);
      var mA = E.macAge(last.agent, p.age) * E.MACAWAKE, mN = E.macAge('n2o', p.age) * 0.87, ga = new Float32Array(N + 1);
      for (k = 0; k <= N; k++) { var i = Math.min(g.N, tStop + k * WK_DT); ga[k] = g.vrg[i] / mA + g.nVrg[i] / mN; res.hyp[k] += ga[k]; }
      res.parts.push({ n: E.AGENTS[last.agent].short + (g.nVrg[Math.min(g.N, tStop)] > 1 ? ' + N₂O' : ''), c: E.AGENTS[last.agent].color, a: ga }); if (ga[0] > 0.02) { res.any = true; res.gas = true; }
    }
    S.drugs.forEach(function (d) {
      var r = getR(d); if (!r.c.valid) return; var m = r.m;
      var isH = (m.grp === 0 || m.grp === 1) && d.awake > 0, isO = !!E.OPI[m.drug], isR = m.grp === 3;
      var ev = d.events.filter(function (e) { return e.t < tStop; }); if (!ev.length || (!isH && !isO && !isR)) return;
      ev.push({ t: tStop, type: 'rate', v: 0 });
      var sim = E.simulate(r.c, ev, tStop + WK_H, d.maxRate * d.conc / 60);
      var at = function (k) { var i = Math.min(sim.N, tStop + k * WK_DT); return r.c.hasCe ? sim.Ce[i] : sim.Cp[i]; };
      var firstBelow = function (thr) { for (var i = tNow; i <= sim.N; i += WK_DT) if ((r.c.hasCe ? sim.Ce[i] : sim.Cp[i]) <= thr) return i; return Infinity; };
      if (isH) { var arr = new Float32Array(N + 1); for (k = 0; k <= N; k++) { arr[k] = at(k) / d.awake; res.hyp[k] += arr[k]; } res.parts.push({ n: m.ru, c: GC[m.grp], a: arr }); if (arr[0] > 0.02) res.any = true; }
      if (isO) { for (k = 0; k <= N; k++) opi[k] += at(k) * E.OPI[m.drug]; if (d.awake > 0) { var tb = firstBelow(d.awake); if (res.breath == null || tb > res.breath) { res.breath = tb; res.breathN = m.ru; } } }
      if (isR && r.thr > 0) fcRelax.push({ d: d, r: r, m: m, sim: sim });
    });
    if (fcRelax.length) {
      var paF = potArr();
      fcRelax.forEach(function (q) {
        var kk = potK(q.d), pp = function (i2) { var o = potParts(q.d, i2, { vol: null, mg: paF.mg }); return o.mg * o.tp * (gpot && kk ? 1 + kk * gpot[Math.min(gpot.length - 1, i2)] : 1); },
          lv = function (i2) { return (q.r.c.hasCe ? q.sim.Ce[i2] : q.sim.Cp[i2]) * pp(i2); };
        var i2 = tNow; while (i2 <= q.sim.N && lv(i2) > q.r.thr) i2 += WK_DT;
        var tn2 = i2 > q.sim.N ? Infinity : i2;
        if (res.nmb == null || tn2 > res.nmb) { res.nmb = tn2; res.nmbN = q.m.ru; }
      });
    }
    for (k = 0; k <= N; k++) { var f = opi[k] / E.OPI.Fentanyl, red = 0.35 * f / (1 + f); if (k === 0) res.red = red; res.hyp[k] /= (1 - red); }
    for (k = 0; k <= N && res.hyp[k] > 1; k++);
    res.wake = k > N ? Infinity : tStop + k * WK_DT;
    FC = { key: key, res: res }; return res;
  }
  function mins(dt) { var m = Math.round(dt / 60); return m < 60 ? m + ' мин' : Math.floor(m / 60) + ' ч ' + p2(m % 60) + ' мин'; }
  function inTxt(tt) { var dt = tt - now(); return dt <= 30 ? 'уже сейчас' : 'через ' + mins(dt); }
  function drawWake(t) {
    var stopT = t + S.wkStop * 60, f = forecast(stopT, t);
    $('#wk').style.display = f.any ? '' : 'none'; if (!f.any) return;
    $('#wkFgfF').style.display = f.gas ? '' : 'none';
    var wk = f.wake, h0 = f.hyp[0];
    var wTile = '<div class="stat main" style="--gc:#fbbf24"><div class="l">Откроет глаза ≈</div><div class="v">' + (wk === Infinity ? '> 4 ч' : clk(wk)) + '</div><div class="s">' + (wk === Infinity ? 'после остановки' : inTxt(wk) + (S.wkStop ? ' · остановка в ' + clk(stopT) : '')) + '</div></div>';
    var parts = f.parts.map(function (q) { return q.n + ' ' + fx(q.a[0], 2); }).join(' + ');
    $('#wkStats').innerHTML = wTile +
      tile('Гипнотический индекс', fx(h0, 2), '', (parts || '—') + (f.red > 0.01 ? ' · опиоид −' + fx(f.red * 100, 0) + ' % к порогу' : '') + ' · проснётся при ≤ 1') +
      (f.breath != null ? tile('Дыхание (' + f.breathN + ')', f.breath === Infinity ? '> 4 ч' : clk(f.breath), '', f.breath === Infinity ? 'после остановки' : (f.breath <= t + 30 ? 'опиоид уже ниже порога' : inTxt(f.breath))) : '') +
      (f.nmb != null ? tile('Окно прозерина (' + f.nmbN + ')', f.nmb === Infinity ? '> 4 ч' : clk(f.nmb), '', f.nmb <= t + 30 ? 'по модели открыто — проверьте TOF' : inTxt(f.nmb)) : '');
    var q = prep($('#wkChart')); if (!q) return; var g = q.g, W = q.w, H = q.h, L = 38, T = 14, B = 18, pw = W - L - 10, ph = H - T - B;
    var t0 = stopT, end = Math.min(f.tStop + WK_H, Math.max(t0 + 1800, (wk === Infinity ? t0 + 3600 : wk) + 900)), n = Math.round((end - f.tStop) / WK_DT);
    var ym = 1.5; for (var k = 0; k <= n; k++) ym = Math.max(ym, f.hyp[k]); ym = niceMax(ym * 1.05);
    var X = function (tt) { return L + (tt - t0) / (end - t0) * pw; }, Y = function (v) { return T + ph - Math.min(v, ym) / ym * ph; };
    yAxis(g, ym, Y, L, L + pw); tAxis(g, t0, end, X, H - B + 4, T, T + ph);
    g.fillStyle = 'rgba(52,211,153,.10)'; g.fillRect(L, Y(1), pw, T + ph - Y(1));
    g.strokeStyle = 'rgba(251,191,36,.9)'; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(L, Y(1)); g.lineTo(L + pw, Y(1)); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#fbbf24'; g.textAlign = 'left'; g.textBaseline = 'bottom'; g.font = '10px ' + FONT; g.fillText('порог пробуждения', L + 4, Y(1) - 2);
    f.parts.forEach(function (pp) { g.beginPath(); for (var k = 0; k <= n; k++) { var x = X(f.tStop + k * WK_DT), y = Y(pp.a[k] / (1 - (k ? 0 : 0))); if (k) g.lineTo(x, y); else g.moveTo(x, y); } g.strokeStyle = pp.c; g.globalAlpha = 0.7; g.lineWidth = 1.4; g.stroke(); g.globalAlpha = 1; });
    g.beginPath(); for (k = 0; k <= n; k++) { var x = X(f.tStop + k * WK_DT), y = Y(f.hyp[k]); if (k) g.lineTo(x, y); else g.moveTo(x, y); } g.strokeStyle = '#f2f4f7'; g.lineWidth = 2.6; g.stroke();
    if (wk !== Infinity && wk <= end) { var xw = X(wk); g.strokeStyle = '#fbbf24'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(xw, T); g.lineTo(xw, T + ph); g.stroke(); g.fillStyle = '#fbbf24'; g.textAlign = xw > L + pw - 80 ? 'right' : 'left'; g.textBaseline = 'top'; g.fillText('глаза ≈ ' + clk(wk), xw + (xw > L + pw - 80 ? -4 : 4), T); }
    var lx = L + 6; g.textBaseline = 'top'; g.textAlign = 'left'; g.font = '600 10px ' + FONT; [{ n: 'сумма', c: '#f2f4f7' }].concat(f.parts).forEach(function (pp) { g.fillStyle = pp.c; g.fillText(pp.n, lx, T + ph - 12); lx += g.measureText(pp.n).width + 10; });
  }

  /* ---------- графика ---------- */
  function prep(cv) {
    var dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return null;
    var pw = Math.round(w * dpr), ph = Math.round(h * dpr); if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    var g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.fillStyle = '#0e1013'; g.fillRect(0, 0, w, h); g.font = '10px ' + FONT;
    return { g: g, w: w, h: h };
  }
  function viewRange(t) { if (!S.win) return [0, Math.max(1800, t * 1.25 + 300, lastEventT() + 900)]; var t1 = Math.max(S.win, t + S.win * 0.3); return [t1 - S.win, t1]; }
  function tAxis(g, t0, t1, X, y, top, bottom) {
    var steps = [60, 120, 300, 600, 900, 1800, 3600, 7200, 14400], st = steps[steps.length - 1];
    for (var k = 0; k < steps.length; k++) if ((t1 - t0) / steps[k] <= 7) { st = steps[k]; break; }
    g.textAlign = 'center'; g.textBaseline = 'top'; g.font = '10px ' + FONT;
    var off = 0; if (real()) { var sd0 = new Date(S.startWall); off = sd0.getHours() * 3600 + sd0.getMinutes() * 60 + sd0.getSeconds(); }
    for (var tt = Math.ceil((t0 + off) / st) * st - off; tt <= t1 + 1; tt += st) { var x = X(tt), lab = real() ? wallHM(S.startWall + tt * 1000) : Math.floor(tt / 3600) + ':' + p2(Math.floor(tt / 60) % 60); g.strokeStyle = GRID; g.lineWidth = 1; g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke(); g.fillStyle = MUT; g.fillText(lab, x, y); }
  }
  function yAxis(g, ymax, Y, L, right, suffix) {
    var st = nice125(ymax / 4); g.textAlign = 'right'; g.textBaseline = 'middle'; g.font = '10px ' + FONT;
    for (var v = 0; v <= ymax * 1.001; v += st) { var y = Y(v); g.strokeStyle = GRID; g.lineWidth = 1; g.beginPath(); g.moveTo(L, y); g.lineTo(right, y); g.stroke(); g.fillStyle = MUT; g.fillText(String(+v.toPrecision(3)).replace('.', ',') + (suffix || ''), L - 5, y); }
  }
  function sample(d, r, t0, t1, n) {
    var sim = r.sim, cp = new Float32Array(n + 1), ce = new Float32Array(n + 1), rt = new Float32Array(n + 1), mCe = 0, mCp = 0, mR = 0;
    for (var k = 0; k <= n; k++) {
      var i0 = Math.min(sim.N, Math.round(t0 + (t1 - t0) * k / n)), i1 = Math.max(i0, Math.min(sim.N, Math.round(t0 + (t1 - t0) * (k + 1) / n) - 1)), mc = 0, mr = 0;
      for (var i = i0; i <= i1; i++) { if (sim.Cp[i] > mc) mc = sim.Cp[i]; if (sim.rate[i] > mr) mr = sim.rate[i]; }
      cp[k] = mc; ce[k] = sim.Ce[i0]; rt[k] = mr; if (mc > mCp) mCp = mc; if (ce[k] > mCe) mCe = ce[k]; if (mr > mR) mR = mr;
    }
    var hasCe = r.c.hasCe, band = r.m.grp === 3 ? r.thr * 1.7 : (d.trHi || 0), base = Math.max(hasCe ? mCe : mCp, band);
    var ymax = hasCe ? Math.max(base * 1.15, Math.min(mCp * 1.05, base * 2.5)) : base * 1.12; if (!(ymax > 0)) ymax = 1;
    return { cp: cp, ce: ce, rt: rt, mR: mR, ymax: ymax, main: hasCe ? ce : cp };
  }
  function strokeSplit(g, n, L, pw, T, ph, xn, fy, col, lw, alpha) {
    for (var pass = 0; pass < 2; pass++) {
      g.save(); g.beginPath(); if (pass === 0) g.rect(L, T - 4, xn - L, ph + 4); else g.rect(xn, T - 4, L + pw - xn, ph + 4); g.clip(); g.beginPath();
      for (var k = 0; k <= n; k++) { var x = L + k / n * pw, y = fy(k); if (k) g.lineTo(x, y); else g.moveTo(x, y); }
      g.strokeStyle = col; g.lineWidth = lw; g.lineJoin = 'round'; g.globalAlpha = alpha * (pass ? 0.6 : 1); if (pass) g.setLineDash([5, 4]); g.stroke(); g.restore();
    }
  }
  function drawTiva(t) {
    var cv = $('#tChart'), q = prep(cv); if (!q) return; var g = q.g, W = q.w, H = q.h, sd = selDrug(); if (!sd) return;
    var hasRate = sd.events.some(isFlow), L = 38, Rm = 10, T = 12, B = 18, SH = hasRate ? 38 : 20, pw = W - L - Rm, ph = H - T - B - SH, sTop = T + ph + 8, sh = SH - 10;
    var vr = viewRange(t), t0 = vr[0], t1 = vr[1], n = Math.max(2, Math.floor(pw)), X = function (tt) { return L + (tt - t0) / (t1 - t0) * pw; }, xn = Math.max(L, Math.min(L + pw, X(t)));
    var rs = getR(sd), ms = rs.m, col = GC[ms.grp];
    if (!rs.sim) { g.fillStyle = MUT; g.textAlign = 'center'; g.fillText('Модель неприменима к пациенту', W / 2, H / 2); return; }
    var ss = sample(sd, rs, t0, t1, n), ymax = ss.ymax, Y = function (v) { return T + ph - Math.min(v, ymax * 1.05) / ymax * ph; }, hasCe = rs.c.hasCe;
    yAxis(g, ymax, Y, L, L + pw); tAxis(g, t0, t1, X, H - B + 4, T, T + ph);
    if (ms.grp === 3) {
      var paC = potArr();
      if (rs.thr > 0 && hasPot(sd)) {
        g.beginPath(); g.moveTo(L, T);
        for (var kk = 0; kk <= n; kk++) { var tt = t0 + (t1 - t0) * kk / n; g.lineTo(L + kk / n * pw, Y(Math.min(rs.thr / potAt(sd, tt, paC), ymax))); }
        g.lineTo(L + pw, T); g.closePath(); g.fillStyle = 'rgba(248,113,113,.10)'; g.fill();
        g.beginPath(); g.moveTo(L, T + ph);
        for (kk = 0; kk <= n; kk++) { tt = t0 + (t1 - t0) * kk / n; g.lineTo(L + kk / n * pw, Y(Math.min(rs.thr / potAt(sd, tt, paC), ymax))); }
        g.lineTo(L + pw, T + ph); g.closePath(); g.fillStyle = 'rgba(52,211,153,.12)'; g.fill();
        var ytc = Y(Math.min(rs.thr / potAt(sd, t, paC), ymax));
        g.fillStyle = '#fca5a5'; g.textAlign = 'left'; g.textBaseline = 'bottom'; g.font = '10px ' + FONT; g.fillText((ms.tof ? 'TOF ratio < 0,4' : 'блок глубже T1 25 %') + ' — прозерин рано', L + 6, ytc - 3);
        g.fillStyle = '#6ee7b7'; g.textBaseline = 'top'; g.fillText('окно декураризации (с учётом ' + (potTxt(sd, t) || 'потенцирования').replace(/ ×[\d,]+/g, '') + ') — решать по TOF', L + 6, ytc + 3);
      } else if (rs.thr > 0 && rs.thr < ymax) { var yt = Y(rs.thr); g.fillStyle = 'rgba(248,113,113,.10)'; g.fillRect(L, T, pw, yt - T); g.fillStyle = 'rgba(52,211,153,.12)'; g.fillRect(L, yt, pw, T + ph - yt);
        g.fillStyle = '#fca5a5'; g.textAlign = 'left'; g.textBaseline = 'bottom'; g.fillText((ms.tof ? 'TOF ratio < 0,4' : 'блок глубже T1 25 %') + ' — прозерин рано', L + 6, yt - 3); g.fillStyle = '#6ee7b7'; g.textBaseline = 'top'; g.fillText('окно декураризации (оценка) — решать по TOF', L + 6, yt + 3); }
    } else {
      if (sd.trHi > 0) { var yh = Y(Math.min(sd.trHi, ymax)), yl = Y(Math.min(sd.trLo || 0, ymax)); g.fillStyle = 'rgba(52,211,153,.12)'; g.fillRect(L, yh, pw, yl - yh); }
      if (rs.thr > 0 && rs.thr < ymax) { g.strokeStyle = 'rgba(251,191,36,.85)'; g.lineWidth = 1; g.setLineDash([3, 5]); g.beginPath(); g.moveTo(L, Y(rs.thr)); g.lineTo(L + pw, Y(rs.thr)); g.stroke(); g.setLineDash([]); }
    }
    /* остальные препараты — в собственном масштабе */
    S.drugs.forEach(function (d) {
      if (d === sd) return; var r = getR(d); if (!r.sim) return; var s = sample(d, r, t0, t1, n), c = GC[r.m.grp];
      strokeSplit(g, n, L, pw, T, ph, xn, function (k) { return T + ph - Math.min(s.main[k], s.ymax) / s.ymax * ph; }, c, 1.4, 0.5);
      var ye = T + ph - Math.min(s.main[n], s.ymax) / s.ymax * ph; g.globalAlpha = 0.75; g.fillStyle = c; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.font = '10px ' + FONT; g.fillText(r.m.ru, L + pw - 2, Math.max(T + 10, ye - 2)); g.globalAlpha = 1;
    });
    if (hasCe) strokeSplit(g, n, L, pw, T, ph, xn, function (k) { return Y(ss.cp[k]); }, col, 1.2, 0.6);
    strokeSplit(g, n, L, pw, T, ph, xn, function (k) { return Y(ss.main[k]); }, col, 2.8, 1);
    /* полоса скорости */
    g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 1; g.beginPath(); g.moveTo(L, sTop + sh); g.lineTo(L + pw, sTop + sh); g.stroke();
    if (ss.mR > 0) { g.beginPath(); g.moveTo(L, sTop + sh); for (var k = 0; k <= n; k++) g.lineTo(L + k / n * pw, sTop + sh - ss.rt[k] / ss.mR * sh); g.lineTo(L + pw, sTop + sh); g.closePath(); g.globalAlpha = 0.3; g.fillStyle = col; g.fill(); g.globalAlpha = 1;
      g.fillStyle = MUT; g.textAlign = 'right'; g.textBaseline = 'top'; g.font = '10px ' + FONT; g.fillText(fa(ss.mR * 60 / sd.conc), L - 5, sTop - 2); }
    if (hasRate) { g.fillStyle = MUT; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.font = '10px ' + FONT; g.fillText('мл/ч', L - 5, sTop + sh + 3); }
    sd.events.forEach(function (e) { if (e.type === 'sug' && e.t >= t0 && e.t <= t1) { var xs = X(e.t); g.strokeStyle = '#34d399'; g.lineWidth = 1.5; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(xs, T); g.lineTo(xs, T + ph); g.stroke(); g.setLineDash([]); g.lineWidth = 1; g.fillStyle = '#6ee7b7'; g.textAlign = 'left'; g.textBaseline = 'top'; g.font = '10px ' + FONT; g.fillText('сугаммадекс', xs + 3, T + 34); } if (e.type !== 'bolus' || e.t < t0 || e.t > t1) return; var x = X(e.t); g.fillStyle = col; g.beginPath(); g.moveTo(x, sTop + sh); g.lineTo(x - 5, sTop + sh - 10); g.lineTo(x + 5, sTop + sh - 10); g.closePath(); g.fill(); });
    S.marks.forEach(function (mk) { if (mk.t < t0 || mk.t > t1) return; var x = X(mk.t), rt = x > L + pw - 70; g.strokeStyle = 'rgba(255,255,255,.5)'; g.setLineDash([1, 3]); g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke(); g.setLineDash([]); g.fillStyle = '#cfd5df'; g.textAlign = rt ? 'right' : 'left'; g.textBaseline = 'top'; g.fillText(mk.text.slice(0, 16), x + (rt ? -3 : 3), T + 20); });
    if (t >= t0 && t <= t1) { g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1; g.beginPath(); g.moveTo(xn, T - 4); g.lineTo(xn, sTop + sh); g.stroke(); }
    var fw = forecast(t, t); if (fw.any && fw.wake !== Infinity && fw.wake > t + 30 && fw.wake <= t1) { var xw = X(fw.wake); g.strokeStyle = 'rgba(251,191,36,.8)'; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(xw, T + 14); g.lineTo(xw, T + ph); g.stroke(); g.setLineDash([]); g.fillStyle = '#fbbf24'; g.font = '10px ' + FONT; g.textAlign = xw > L + pw - 110 ? 'right' : 'left'; g.textBaseline = 'top'; g.fillText('пробуждение, если всё остановить', xw + (xw > L + pw - 110 ? -3 : 3), T + 30); }
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = '600 11px ' + FONT; g.fillStyle = col; g.fillText(ms.ru + ' · ' + (hasCe ? 'Ce (жирная) и Cp' : 'Cp') + ', ' + ms.concUnit, L + 8, T + 7);
    if (hover != null && hover >= t0 && hover <= t1) {
      var hx = X(hover), lines = [clk(hover) + (real() ? '  (' + hms(hover) + ')' : '')]; g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1; g.beginPath(); g.moveTo(hx, T); g.lineTo(hx, sTop + sh); g.stroke();
      S.drugs.forEach(function (d) { var r = getR(d); if (!r.sim) return; var hi = Math.min(r.sim.N, Math.round(hover)); lines.push(r.m.ru + ': ' + (r.c.hasCe ? 'Ce ' + fa(r.sim.Ce[hi]) + ' · ' : '') + 'Cp ' + fa(r.sim.Cp[hi]) + (d === sd ? ' · ' + fa(r.sim.rate[hi] * 60 / d.conc) + ' мл/ч' : '')); });
      var tw = 0; lines.forEach(function (l) { tw = Math.max(tw, g.measureText(l).width); }); tw += 16; var bh = lines.length * 15 + 8, bx = Math.max(L, Math.min(L + pw - tw, hx + 8)), by = T + 34;
      g.fillStyle = 'rgba(27,30,35,.96)'; g.strokeStyle = '#3a3f49'; g.beginPath(); g.rect(bx, by, tw, bh); g.fill(); g.stroke(); g.textAlign = 'left'; g.textBaseline = 'top';
      lines.forEach(function (l, k) { g.fillStyle = k ? '#f2f4f7' : MUT; g.fillText(l, bx + 8, by + 5 + k * 15); });
    }
  }
  (function () {
    var clr = null, cv = $('#tChart');
    var hov = function (ev) { var rc = cv.getBoundingClientRect(), vr = viewRange(now()), L = 38, pw = rc.width - L - 10; hover = Math.max(vr[0], Math.min(vr[1], vr[0] + (ev.clientX - rc.left - L) / pw * (vr[1] - vr[0]))); clearTimeout(clr); drawTiva(now()); };
    var out = function () { clearTimeout(clr); clr = setTimeout(function () { hover = null; drawTiva(now()); }, 3000); };
    cv.addEventListener('pointerdown', hov); cv.addEventListener('pointermove', function (ev) { if (ev.pointerType !== 'mouse' || ev.buttons) hov(ev); });
    cv.addEventListener('pointerup', out); cv.addEventListener('pointercancel', out); cv.addEventListener('pointerleave', out);
  })();
  function tile(l, v, u, s) { return '<div class="stat"><div class="l">' + l + '</div><div class="v">' + v + (u ? ' <small>' + u + '</small>' : '') + '</div>' + (s ? '<div class="s">' + s + '</div>' : '') + '</div>'; }
  function drawFx(t) {
    var show = S.gas.events.length > 0 || S.drugs.some(function (d) { var m = E.modelById(d.model); return m.drug === 'Propofol' || E.OPI[m.drug]; });
    $('#fx').style.display = show ? '' : 'none'; if (!show) return;
    var f = fxAt(t, true), A = E.AGENTS[S.gas.cur.agent];
    $('#fxStats').innerHTML = tile('PTOL', fx(f.ptol * 100, 0), '%', 'нет движения на ларингоскопию') + tile('BIS (оценка)', fx(f.bis, 0), '', 'пропофол + ингаляционный') + tile('МАК суммарно', fx(f.mac, 2), '', A.short + ' ' + fx(f.macV, 2) + (f.macN > 0.005 ? ' + N₂O ' + fx(f.macN, 2) : '') + (S.gas.et != null ? ' · Et с монитора' : '')) +
      tile('МАК-экв. с опиоидом', fx(f.macEq, 2), '', 'опиоид снижает МАК на ' + fx((1 - f.mac / (f.macEq || 1)) * 100, 0) + ' %') + tile('Опиоид', fa(f.opi), 'нг/мл', 'в экв. ремифентанила') + tile('Пропофол Ce', fa(f.prop), 'мкг/мл', 'аддитивен с газом');
    var M = { ptol: { n: 'PTOL, %', max: 100, f: function (o) { return o.ptol * 100; } }, bis: { n: 'BIS (оценка)', max: 100, f: function (o) { return o.bis; } }, mac: { n: 'МАК-экв. с опиоидом', max: 0, f: function (o) { return o.macEq; } } }[S.fxMetric] || null; if (!M) { S.fxMetric = 'ptol'; return drawFx(t); }
    var q = prep($('#fxChart')); if (!q) return; var g = q.g, W = q.w, H = q.h, L = 38, T = 10, B = 18, pw = W - L - 10, ph = H - T - B, vr = viewRange(t), t0 = vr[0], t1 = vr[1];
    var n = Math.max(2, Math.floor(pw / 3)), arr = [], ym = M.max, k; for (k = 0; k <= n; k++) arr.push(M.f(fxAt(t0 + (t1 - t0) * k / n, false)));
    if (!ym) { ym = 1.5; arr.forEach(function (v) { if (v > ym) ym = v; }); ym = niceMax(ym * 1.05); }
    var X = function (tt) { return L + (tt - t0) / (t1 - t0) * pw; }, Y = function (v) { return T + ph - Math.min(v, ym) / ym * ph; };
    yAxis(g, ym, Y, L, L + pw); tAxis(g, t0, t1, X, H - B + 4, T, T + ph);
    if (S.fxMetric === 'bis') { g.fillStyle = 'rgba(52,211,153,.14)'; g.fillRect(L, Y(60), pw, Y(40) - Y(60)); g.fillStyle = '#6ee7b7'; g.textAlign = 'right'; g.textBaseline = 'top'; g.fillText('40–60', L + pw - 3, Y(60) + 2); }
    else { var gl = S.fxMetric === 'ptol' ? 90 : 1; g.strokeStyle = 'rgba(52,211,153,.7)'; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(L, Y(gl)); g.lineTo(L + pw, Y(gl)); g.stroke(); g.setLineDash([]); g.fillStyle = '#6ee7b7'; g.textAlign = 'right'; g.textBaseline = 'top'; g.fillText(S.fxMetric === 'ptol' ? '90 %' : '1 МАК', L + pw - 3, Y(gl) + 2); }
    var xn = Math.max(L, Math.min(L + pw, X(t))); strokeSplit(g, n, L, pw, T, ph, xn, function (k) { return Y(arr[k]); }, '#f2f4f7', 2.2, 1);
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1; g.beginPath(); g.moveTo(xn, T); g.lineTo(xn, T + ph); g.stroke(); g.fillStyle = MUT; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(M.n, L + 6, T);
  }

  /* ---------- листы ввода ---------- */
  function openSheet(html) { var o = $('#sheet'), n = document.createElement('div'); n.className = 'sheet'; n.id = 'sheet'; n.innerHTML = html; o.parentNode.replaceChild(n, o); $('#sheetBg').classList.add('open'); return n; }
  function closeSheet() { $('#sheetBg').classList.remove('open'); $('#sheet').innerHTML = ''; }
  $('#sheetBg').addEventListener('click', function (e) { if (e.target === this) closeSheet(); });
  /* выбор времени события: «сейчас», «−N мин» или точное время по часам */
  function whenField(label) {
    return '<div class="field"><label>' + (label || 'Когда') + '</label><div class="seg wide" id="wOff"><button data-v="0">Сейчас</button><button data-v="5">−5</button><button data-v="10">−10</button><button data-v="15">−15</button><button data-v="30">−30 мин</button></div>' +
      (real() || !started() ? '<div class="ui" style="margin-top:8px"><span class="u">или точно в</span><input id="wHM" type="time"></div>' : '<div class="ui" style="margin-top:8px"><span class="u">или на минуте</span><input id="wMin" inputmode="decimal" placeholder="от начала"><span class="u">мин</span></div>') +
      '<div class="hint" id="wTxt"></div></div>';
  }
  function hmToWall(v) { var a = v.split(':'), d = new Date(); d.setHours(+a[0], +a[1], 0, 0); var ms = d.getTime(), n = Date.now(); if (ms - n > 12 * 3600e3) ms -= 864e5; else if (n - ms > 12 * 3600e3) ms += 864e5; return ms; }
  function initWhen(sh, t0) {
    var st = { off: 0 }, seg = $('#wOff', sh), hm = $('#wHM', sh), mn = $('#wMin', sh);
    var readWhen = function () {
      if (hm && hm.value) return { wall: hmToWall(hm.value) };
      if (mn && mn.value.trim()) { var x = num(mn.value); return { t: isFinite(x) ? Math.max(0, x * 60) : now() }; }
      var off = st.off || 0; return real() || !started() ? { wall: Date.now() - off * 60000 } : { t: Math.max(0, now() - off * 60) };
    };
    var paint = function () {
      $$('button', seg).forEach(function (b) { b.classList.toggle('active', st.off != null && +b.dataset.v === st.off); });
      var w = readWhen(), txt = '';
      if (w.wall != null) { var ago = Math.round((Date.now() - w.wall) / 60000); txt = 'Запись на ' + wallHM(w.wall) + (ago > 0 ? ' (' + ago + ' мин назад)' : ago < 0 ? ' (через ' + (-ago) + ' мин)' : ' (сейчас)') + (real() && w.wall < S.startWall - 30000 ? ' — раньше начала анестезии: начало сдвинется на ' + wallHM(w.wall) : ''); }
      else txt = 'Запись на ' + hms(w.t) + ' от начала';
      $('#wTxt', sh).textContent = txt;
    };
    if (t0 != null) { st.off = null; if (hm) hm.value = wallHM(S.startWall + t0 * 1000); if (mn) mn.value = String(+(t0 / 60).toFixed(1)).replace('.', ','); }
    seg.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; st.off = +b.dataset.v; if (hm) hm.value = ''; if (mn) mn.value = ''; paint(); });
    [hm, mn].forEach(function (el) { if (el) el.addEventListener('input', function () { st.off = el.value ? null : 0; paint(); }); });
    paint(); return readWhen;
  }
  /* перевод выбранного времени в секунды модели; при необходимости запускает часы или сдвигает начало */
  function resolveWhen(w) {
    if (w.t != null) return Math.round(w.t);
    ensureStarted(); if (!real()) return Math.round(now());
    var t = (w.wall - S.startWall) / 1000; if (t < 0) { shiftStart(-t); t = 0; } return Math.round(t);
  }
  function fld(id, label, val, unit, ph) { return '<div class="field"><label>' + label + '</label><div class="ui"><input id="' + id + '" inputmode="decimal" value="' + (val == null ? '' : fs(val)) + '"' + (ph ? ' placeholder="' + ph + '"' : '') + '><span class="u">' + unit + '</span></div></div>'; }
  var FOOT = function (ok) { return '<div class="foot"><button class="btn" id="shX">Отмена</button><button class="btn pri" id="shOk">' + ok + '</button></div>'; };
  function addEvent(d, e) { ensureStarted(); if (REM[d.uid]) { REM[d.uid].ack = false; REM[d.uid].armed = false; } d.events = d.events.filter(function (x) { return !(x.t === e.t && isFlow(x) && isFlow(e)); }); d.events.push(e); changed(d); }
  function doseSheet(kind, d) {
    var r = getR(d), m = r.m, W = E.doseMass(S.patient), u = m.doseUnit, hasCe = r.c.hasCe;
    var units = kind === 'bolus' ? [u, u + '/кг' + dmTag(), 'мл'] : kind === 'rate' ? (m.u === 2 ? ['мл/ч', 'мкг/кг/мин', 'мкг/кг/ч'] : ['мл/ч', 'мг/кг/ч', 'мг/ч']) : (hasCe ? ['Ce', 'Cp'] : ['Cp']);
    d.ui = d.ui || {}; var ui = d.ui[kind] || (d.ui[kind] = { u: 0, v: '' }); if (ui.u >= units.length) ui.u = 0;
    var toBase = function (v, ix) { if (kind === 'bolus') return [v, v * W, v * d.conc][ix]; if (kind === 'rate') return ix === 0 ? v * d.conc / 60 : m.u === 2 ? (ix === 1 ? v * W : v * W / 60) : (ix === 1 ? v * W / 60 : v / 60); return v; };
    var stepOf = function (ix) { if (kind === 'bolus') return [m.step, nice125(m.step / 70), nice125(m.step / d.conc)][ix]; if (kind === 'rate') { if (ix === 0) return 1; var one = 5 * d.conc / 60; return nice125(m.u === 2 ? (ix === 1 ? one / W : one * 60 / W) : (ix === 1 ? one * 60 / W : one * 60)); } return nice125((d.trHi || 4) / 40); };
    var sh = openSheet('<h3>' + { bolus: 'Болюс', rate: 'Скорость инфузии', target: 'Целевая концентрация' }[kind] + ' — ' + m.ru + '</h3><div class="field"><div class="seg wide" id="shU">' + units.map(function (x, i) { return '<button data-v="' + i + '">' + x + '</button>'; }).join('') + '</div></div>' +
      '<div class="field"><div class="ui"><input id="shV" inputmode="decimal" autocomplete="off"><span class="u" id="shUL"></span></div></div><div class="steps" id="shS"></div><div class="conv" id="shC"></div>' + whenField() +
      (kind === 'target' ? '<div class="hint" style="margin:-4px 0 12px">Программа сама рассчитает скорость (макс. ' + fs(d.maxRate) + ' мл/ч). Цель 0 — снять цель и остановить.</div>' : '') + FOOT('Применить'));
    var readW = initWhen(sh), inp = $('#shV', sh), tr = d.trHi && m.grp !== 3 ? 'обычный диапазон ' + fs(d.trLo) + '–' + fs(d.trHi) + ' ' + m.concUnit : '';
    var refresh = function () {
      $$('#shU button', sh).forEach(function (b, i) { b.classList.toggle('active', i === ui.u); }); $('#shUL', sh).textContent = kind === 'target' ? m.concUnit : units[ui.u];
      var st = stepOf(ui.u); $('#shS', sh).innerHTML = [-5, -1, 1, 5].map(function (k) { return '<button class="btn" data-s="' + (k * st) + '">' + (k > 0 ? '+' : '−') + fs(Math.abs(k * st)) + '</button>'; }).join('');
      var v = num(inp.value), c = $('#shC', sh); if (!isFinite(v) || kind === 'target') { c.textContent = kind === 'target' ? tr : ''; return; } var b = toBase(v, ui.u);
      c.textContent = kind === 'bolus' ? '= ' + fa(b) + ' ' + u + ' · ' + fa(b / W) + ' ' + u + '/кг' + dmTag() + ' · ' + fa(b / d.conc) + ' мл' : '= ' + fa(b * 60 / d.conc) + ' мл/ч · ' + rateTxt(m, b, W) + ' · ' + fa(b * 60) + ' ' + u + '/ч';
    };
    inp.value = ui.v; refresh(); inp.addEventListener('input', refresh);
    $('#shU', sh).addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; ui.u = +b.dataset.v; refresh(); });
    $('#shS', sh).addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; var v = num(inp.value); if (!isFinite(v)) v = 0; v = Math.max(0, v + (+b.dataset.s)); inp.value = String(+v.toPrecision(6)).replace('.', ','); refresh(); });
    $('#shX', sh).addEventListener('click', closeSheet);
    $('#shOk', sh).addEventListener('click', function () {
      var v = num(inp.value); if (!isFinite(v) || v < 0 || (kind === 'bolus' && v === 0)) { inp.parentNode.style.borderColor = '#f87171'; return; } var t = resolveWhen(readW());
      ui.v = inp.value; var b = toBase(v, ui.u); closeSheet(); if (kind === 'bolus') { noteBolus(d, b); setTimeout(renderStruct, 0); }
      addEvent(d, kind === 'bolus' ? { t: t, type: 'bolus', v: b } : kind === 'rate' ? { t: t, type: 'rate', v: b } : { t: t, type: 'target', v: b, mode: units[ui.u] === 'Ce' ? 'e' : 'p' });
    });
  }
  function cfgSheet(d) {
    var r = getR(d), m = r.m, q = r.c.p, rel = m.grp === 3, rv = E.REV[m.drug];
    var sh = openSheet('<h3>' + m.ru + ' — настройки</h3><div class="grid2">' + fld('cConc', 'Концентрация в шприце', d.conc, m.doseUnit + '/мл') + fld('cVol', 'Объём шприца', d.vol, 'мл') + fld('cMax', 'Макс. скорость насоса', d.maxRate, 'мл/ч') +
      (rel ? fld('cThr', 'Порог окна прозерина', d.thrUser > 0 ? d.thrUser : null, m.concUnit, 'авто ' + fs(E.revThreshold(r.c, m, S.patient))) : fld('cAw', 'Порог пробуждения', d.awake, m.concUnit) + fld('cLo', 'Зелёная зона: низ', d.trLo, m.concUnit) + fld('cHi', 'Зелёная зона: верх', d.trHi, m.concUnit)) + '</div>' +
      (rel && potK(d) ? '<div class="hint" style="margin:0 0 10px">Потенцирование летучим анестетиком: при 1 МАК в равновесии блок удлиняется примерно на ' + (E.VOLDUR[d.model] || 0) + ' % (эффект сейчас ×' + fx(potNow(d), 2) + ').</div>' : '') +
      (rel && rv ? '<div class="hint" style="margin:0 0 10px">Авто-порог: ' + rv.src + (rv.cap ? '; не выше ' + fs(rv.cap) + ' по EC50 из литературы' : '') + '.</div>' : '') +
      '<div class="hint" style="margin:0 0 12px">' + esc(m.label) + ': V1 ' + fa(q.V1) + ' л · k10 ' + fs(q.k10) + ' · k12 ' + fs(q.k12) + ' · k21 ' + fs(q.k21) + ' · k13 ' + fs(q.k13) + ' · k31 ' + fs(q.k31) + ' · ke0 ' + fs(q.ke0) + ' мин⁻¹</div>' +
      '<div class="field"><label>Напоминание о повторной дозе</label><div class="seg wide" id="cRem"><button data-v="1">Вкл</button><button data-v="0">Выкл</button></div></div>' + fld('cRemT', 'Напоминать, когда ' + (r.c.hasCe ? 'Ce' : 'Cp') + ' ниже', d.remThr > 0 ? d.remThr : null, m.concUnit, 'авто ' + fs(rel ? r.thr : d.trLo)) +
      '<div class="field"><button class="btn" id="cNew" style="width:100%">Новый шприц (обнулить расход)</button></div>' + FOOT('Сохранить'));
    var remV = remOn(d, m); seg('#cRem', remV ? '1' : '0', function (v) { remV = v === '1'; });
    $('#cNew', sh).addEventListener('click', function () { d.volT = Math.round(now()); this.textContent = 'Шприц заменён ✓'; save(); renderAll(); });
    $('#shX', sh).addEventListener('click', closeSheet);
    $('#shOk', sh).addEventListener('click', function () {
      var g = function (id, min) { var e = $('#' + id, sh); if (!e) return 0; var v = num(e.value); return isFinite(v) && v >= min ? v : null; };
      var c = g('cConc', 1e-6), v = g('cVol', 0.1), mx = g('cMax', 1), aw = g('cAw', 0), lo = g('cLo', 0), hi = g('cHi', 0); if (!c || v == null || mx == null || aw == null || lo == null || hi == null) return;
      d.conc = c; d.vol = v; d.maxRate = mx; d.remOn = remV; var rt = num($('#cRemT', sh).value); d.remThr = rt > 0 ? rt : 0; if (rel) { var th = num($('#cThr', sh).value); d.thrUser = isFinite(th) && th > 0 ? th : 0; } else { d.awake = aw; d.trLo = lo; d.trHi = hi; } closeSheet(); changed(d);
    });
  }
  function wakeSheet(d) {
    var r = getR(d), m = r.m, t = now();
    var sh = openSheet('<h3>План пробуждения — ' + m.ru + '</h3>' + (real() ? '<div class="field"><label>Проснуться к (сейчас ' + wallHM(Date.now()) + ')</label><div class="ui"><input id="wT" type="time"></div></div>' : fld('wT', 'Проснуться к минуте от начала (сейчас ' + fx(t / 60, 1) + ')', null, 'мин')) + '<div class="conv" id="wR">Порог: ' + (r.c.hasCe ? 'Ce ' : 'Cp ') + fs(r.thr) + ' ' + m.concUnit + '. Программа найдёт, когда остановить введение.</div>' + FOOT('Поставить «стоп»'));
    var res = null, calc = function () {
      var wv = $('#wT', sh).value, T = real() ? (wv ? Math.round((hmToWall(wv) - S.startWall) / 1000) : NaN) : Math.round(num(wv) * 60), t0 = Math.round(now()), out = $('#wR', sh); res = null; if (!isFinite(T) || !r.sim || !(r.thr > 0)) return; if (T <= t0) { out.textContent = 'Это время уже прошло.'; return; }
      if (E.timeToBelow(r.c, r.sim, t0, r.thr) === 0) { out.textContent = 'Концентрация уже ниже порога — останавливать нечего.'; return; }
      var best = null; for (var ts = t0; ts <= Math.min(T, r.sim.N); ts += 10) { var tb = E.timeToBelow(r.c, r.sim, ts, r.thr); if (tb >= 0 && ts + tb <= T) best = ts; }
      if (best == null) { var e0 = E.timeToBelow(r.c, r.sim, t0, r.thr); out.textContent = 'Не успеть: даже при остановке сейчас порог будет достигнут ' + (e0 < 0 ? 'позже чем через 12 ч.' : 'в ' + clk(t0 + e0) + '.'); return; }
      res = { stop: best, wake: T }; out.textContent = 'Остановить введение в ' + clk(best) + ' (через ' + dur(best - t0) + ').';
    };
    $('#wT', sh).addEventListener('input', calc); $('#shX', sh).addEventListener('click', closeSheet);
    $('#shOk', sh).addEventListener('click', function () { if (!res) return; d.events = d.events.filter(function (e) { return e.type === 'bolus' || e.t < res.stop; }); d.events.push({ t: res.stop, type: 'rate', v: 0 }); S.marks.push({ t: res.wake, text: 'Пробуждение' }); closeSheet(); changed(d); });
  }
  function addSheet() {
    var html = '<h3>Добавить препарат</h3>', seen = {};
    E.GROUPS.forEach(function (gn, gi) { var items = E.MODELS.filter(function (m) { if (m.grp !== gi || seen[m.drug]) return false; seen[m.drug] = 1; return true; }); if (items.length) html += '<div class="dlg">' + gn + '</div><div class="dl">' + items.map(function (m) { return '<button class="btn g' + gi + '" data-m="' + m.id + '">' + m.ru + '</button>'; }).join('') + '</div>'; });
    var sh = openSheet(html + '<div class="foot" style="grid-template-columns:1fr;margin-top:14px"><button class="btn" id="shX">Закрыть</button></div>');
    $('#shX', sh).addEventListener('click', closeSheet);
    sh.addEventListener('click', function (e) { var b = e.target.closest('[data-m]'); if (!b) return; var m = E.modelById(b.dataset.m), u = S.uid++; m = E.modelById(S.defModel[m.drug]) || m; S.drugs.push({ uid: u, model: m.id, events: [], conc: m.syr, vol: 50, volT: Math.round(now()), maxRate: 1200, awake: m.awake, trLo: m.trLo, trHi: m.trHi, thrUser: 0, ui: {} }); S.sel = u; save(); closeSheet(); renderStruct(); });
  }
  function markSheet() {
    var q = ['Интубация', 'Разрез', 'Травматичный этап', 'Нетравматичный этап', 'Пробуждение', 'Экстубация', 'TOF 4', 'Прозерин', 'Дексаметазон', 'Кетопрофен', 'Лидокаин', 'Магния сульфат'], W = S.patient.weight;
    var mgq = [[2000, '2 г'], [2500, '2,5 г'], [3000, '3 г'], [Math.round(W * 40 / 50) * 50, '40 мг/кг'], [Math.round(W * 60 / 50) * 50, '60 мг/кг']];
    var sh = openSheet('<h3>Метка / запись</h3><div class="field"><label>Текст</label><div class="ui"><input id="mkT" maxlength="24" placeholder="Событие или препарат без модели"></div></div><div class="row" style="margin-bottom:12px">' + q.map(function (x) { return '<button class="btn sm" data-q="' + x + '">' + x + '</button>'; }).join('') + '</div>' +
      '<div id="mkMgBox" hidden><div class="field"><label>Магния сульфат (MgSO₄·7H₂O), мг</label><div class="ui"><input id="mkMg" inputmode="decimal" placeholder="напр. 2500"><span class="u">мг</span></div></div><div class="row" style="margin-bottom:8px">' + mgq.map(function (x) { return '<button class="btn sm" data-mg="' + x[0] + '">' + x[1] + (x[1].indexOf('кг') > 0 ? ' = ' + fx(x[0] / 1000, 2) + ' г' : '') + '</button>'; }).join('') + '</div><div class="hint" style="margin:0 0 12px">25 % раствор: 1 мл = 250 мг. Магний усиливает и удлиняет действие миорелаксантов — это учтётся в окне прозерина и напоминаниях (рокуроний ≈ +35 % при 60 мг/кг, векуроний ≈ +70 % при 40 мг/кг). Записывайте время окончания введения.</div></div>' + whenField() + FOOT('Добавить'));
    var readW = initWhen(sh), box = $('#mkMgBox', sh), isMg = function () { return /^магни/i.test($('#mkT', sh).value.trim()); };
    var upd = function () { box.hidden = !isMg(); };
    sh.addEventListener('click', function (e) { var b = e.target.closest('[data-q]'); if (b) { $('#mkT', sh).value = b.dataset.q; upd(); } var g = e.target.closest('[data-mg]'); if (g) $('#mkMg', sh).value = g.dataset.mg; });
    $('#mkT', sh).addEventListener('input', upd);
    $('#shX', sh).addEventListener('click', closeSheet);
    $('#shOk', sh).addEventListener('click', function () {
      var tx = $('#mkT', sh).value.trim(); if (!tx) return; var t = resolveWhen(readW()), mk = { t: t, text: tx };
      if (isMg()) { var v = num($('#mkMg', sh).value); if (!(v > 0)) { note('Укажите дозу магния сульфата в мг'); return; } mk.mg = v; mk.text = 'MgSO₄ ' + fx(v / 1000, 2).replace(/,?0+$/, '') + ' г (' + fx(v / W, 0) + ' мг/кг)'; }
      S.marks.push(mk); closeSheet(); changed();
    });
  }
  function sugSheet(d) {
    var r = getR(d), m = r.m, t = now(), sim = r.sim; if (!sim) return;
    var i = Math.min(sim.N, Math.max(0, Math.round(t))), W = S.patient.weight, pn = potAt(d, i), L = (r.c.hasCe ? sim.Ce[i] : sim.Cp[i]) * pn;
    var lb = null; d.events.forEach(function (e) { if (e.type === 'bolus' && e.t <= t && (!lb || e.t >= lb.t)) lb = e; });
    var adv = E.sugAdvice(m.drug, L, r.thr, lb ? (t - lb.t) / 60 : 999, lb ? lb.v / W : 0), A = sim.X[4 * i] + sim.X[4 * i + 1] + sim.X[4 * i + 2], need = A * E.SUG.ratio[m.drug];
    var rnd = function (v) { return Math.round(v / 10) * 10; }, dose0 = adv ? rnd(adv.dose * W) : rnd(2 * W), cc = E.crcl(S.patient);
    var opts = [[2, 'T2 появился (TOF ≥ 2)'], [4, 'PTC 1–2, TOF 0'], [16, 'Экстренно: 3 мин после 1,2 мг/кг']].filter(function (o) { return o[0] !== 16 || m.drug === 'Rocuronium'; });
    var sh = openSheet('<h3>Сугаммадекс — ' + m.ru + '</h3>' +
      '<div class="hint" style="margin:-6px 0 10px">' + (adv ? 'По модели сейчас: <b>' + adv.txt + '</b>. Доза по инструкции: <b>' + adv.dose + ' мг/кг × ' + fs(W) + ' кг = ' + rnd(adv.dose * W) + ' мг</b> (по фактической массе).' : 'Порог блока не задан — выберите дозу по TOF/PTC.') +
      (r.thr > 0 && L < r.thr && !m.tof ? ' Блок уже поверхностный — можно и прозерин.' : '') + '</div>' +
      '<div class="hint" style="margin:0 0 10px">По монитору (точнее модели):</div><div class="row" style="margin-bottom:12px">' + opts.map(function (o) { return '<button class="btn sm' + (adv && adv.dose === o[0] ? ' on' : '') + '" data-sg="' + o[0] + '">' + o[1] + ' — ' + o[0] + ' мг/кг</button>'; }).join('') + '</div>' +
      fld('sgV', 'Доза сугаммадекса', dose0, 'мг') +
      '<div class="dwarn" id="sgW"' + (adv && adv.warn || cc < 30 ? '' : ' hidden') + '>' + (adv && adv.warn ? 'По модели блок интенсивный (PTC 0): инструкция советует дождаться PTC 1–2 или (только для рокурония после 1,2 мг/кг) 16 мг/кг. ' : '') + (cc < 30 ? 'КК ' + fx(cc, 0) + ' мл/мин: при КК < 30 сугаммадекс не рекомендуется (инструкция).' : '') + '</div>' +
      '<div class="hint" id="sgN" style="margin:6px 0 12px"></div>' + whenField() + FOOT('Ввести'));
    var readW = initWhen(sh), upd = function () { var v = num($('#sgV', sh).value); $('#sgN', sh).innerHTML = (v > 0 ? fx(v / W, 1) + ' мг/кг · ' : '') + 'для связывания релаксанта в организме нужно ≥ ' + rnd(need) + ' мг (1:1 моль)' + (v > 0 && v < need * 1.2 ? ' — <b style="color:#fca5a5">доза мала, возможна рекураризация</b>' : '') + (m.drug === 'Vecuronium' ? '. К векуронию сродство ниже; экстренного режима для него нет.' : '.') + ' После введения блок на графике снимается; повторно рокуроний — по таблице инструкции (через 5 мин — 1,2 мг/кг).'; };
    upd(); $('#sgV', sh).addEventListener('input', upd);
    sh.addEventListener('click', function (e) { var b = e.target.closest('[data-sg]'); if (!b) return; $('#sgV', sh).value = rnd(+b.dataset.sg * W); $$('[data-sg]', sh).forEach(function (x) { x.classList.toggle('on', x === b); }); upd(); });
    $('#shX', sh).addEventListener('click', closeSheet);
    $('#shOk', sh).addEventListener('click', function () { var v = num($('#sgV', sh).value); if (!(v > 0)) return; var tt = resolveWhen(readW()); closeSheet(); addEvent(d, { t: tt, type: 'sug', v: v, drug: m.drug }); note('Сугаммадекс ' + fs(v) + ' мг — записано на ' + clk(tt)); });
  }
  function clockSheet() {
    var live = real();
    var sh = openSheet('<h3>Часы анестезии</h3>' +
      '<div class="hint" style="margin:-6px 0 12px">' + (live ? 'Реальное время: часы идут, даже если приложение закрыто. Начало ' + wallHM(S.startWall) + ', прошло ' + hms(now()) + '.' : S.sim ? 'Режим тренировки: время модели не связано с часами.' : 'Часы ещё не запущены.') + '</div>' +
      '<div class="field"><label>Анестезия началась в</label><div class="ui"><input id="ckT" type="time" value="' + (S.startWall ? wallHM(S.startWall) : wallHM(Date.now())) + '"></div></div>' +
      '<div class="field"><button class="btn pri" id="ckSet" style="width:100%">' + (live ? 'Исправить время начала' : 'Реальное время с этого начала') + '</button></div>' +
      (live ? '<div class="hint" style="margin:-4px 0 12px">Все записи сохранят своё время по часам.</div>' : '') +
      (S.sim && S.startWall ? '<div class="field"><button class="btn" id="ckBack" style="width:100%">Вернуться к реальному времени (начало ' + wallHM(S.startWall) + ')</button></div>' : '') +
      '<div class="field"><label>Тренировка и планирование (отключает привязку к часам)</label><div class="steps"><button class="btn" data-j="60">+1 мин</button><button class="btn" data-j="300">+5 мин</button><button class="btn" data-j="900">+15 мин</button><button class="btn" data-j="3600">+1 ч</button></div>' +
      (live ? '<button class="btn" id="ckPause" style="width:100%">Пауза (режим тренировки)</button>' : '') + '</div>' +
      '<div class="foot" style="grid-template-columns:1fr"><button class="btn" id="shX">Закрыть</button></div>');
    $('#shX', sh).addEventListener('click', closeSheet);
    $('#ckSet', sh).addEventListener('click', function () {
      var v = $('#ckT', sh).value; if (!v) return; var ms = hmToWall(v); if (ms > Date.now()) ms -= 864e5;
      if (real()) {
        var dsec = Math.round((S.startWall - ms) / 1000);
        if (dsec > 0) shiftStart(dsec);
        else if (dsec < 0) {
          var first = Infinity, sh2 = -dsec; S.drugs.forEach(function (d) { d.events.forEach(function (e) { first = Math.min(first, e.t); }); }); S.marks.forEach(function (e) { first = Math.min(first, e.t); }); S.gas.events.forEach(function (e) { first = Math.min(first, e.t); });
          if (first < sh2) { note('Есть записи раньше ' + v + ' — сначала исправьте их время'); return; }
          S.startWall = ms; S.drugs.forEach(function (d) { d.events.forEach(function (e) { e.t -= sh2; }); d.volT = Math.max(0, (d.volT || 0) - sh2); if (R[d.uid]) R[d.uid].dirty = true; }); S.marks.forEach(function (e) { e.t -= sh2; }); S.gas.events.forEach(function (e) { e.t -= sh2; }); G.dirty = true;
        }
      } else { S.startWall = ms; S.sim = false; S.clock = { run: true, base: 0, wall: Date.now(), speed: 1 }; G.dirty = true; for (var u in R) R[u].dirty = true; }
      closeSheet(); paintClock(); changed();
    });
    var bk = $('#ckBack', sh); if (bk) bk.addEventListener('click', function () { S.sim = false; S.clock.speed = 1; S.clock.run = true; closeSheet(); paintClock(); changed(); });
    var pz = $('#ckPause', sh); if (pz) pz.addEventListener('click', function () { toSim(false, 1); closeSheet(); paintClock(); changed(); });
    sh.addEventListener('click', function (e) { var b = e.target.closest('[data-j]'); if (!b) return; if (real()) toSim(true, 1); rebase(); S.clock.base += +b.dataset.j; save(); paintClock(); renderAll(); });
  }

  $('#toast').addEventListener('click', function () { S.drugs.forEach(function (d) { var q = REM[d.uid]; if (q && q.cur) q.ack = true; }); updateDrugs(); });

  /* ---------- журнал ---------- */
  function evText(d, m, e) {
    var W = E.doseMass(S.patient); if (e.type === 'sug') return 'сугаммадекс ' + fa(e.v) + ' мг (' + fa(e.v / S.patient.weight) + ' мг/кг факт.)';
    if (e.type === 'bolus') return 'болюс ' + fa(e.v) + ' ' + m.doseUnit + ' (' + fa(e.v / W) + ' ' + m.doseUnit + '/кг' + dmTag() + ')';
    if (e.type === 'rate') return e.v > 0 ? 'инфузия ' + fa(e.v * 60 / d.conc) + ' мл/ч (' + rateTxt(m, e.v, W) + ')' : 'стоп';
    return e.v > 0 ? 'цель ' + (e.mode === 'e' ? 'Ce ' : 'Cp ') + fs(e.v) + ' ' + m.concUnit : 'цель снята, стоп';
  }
  function gasText(e) { return E.AGENTS[e.agent].name + ' ' + fx(e.del, 1) + ' %' + (e.n2o ? ' · N₂O ' + e.n2o + ' %' : '') + (e.closed ? ' · закрытый контур' : ' · FGF ' + fx(e.fgf, 1)) + ' · MV ' + fx(e.mv, 1) + ' / VT ' + e.vt; }
  function renderLog() {
    var rows = [], t = now();
    S.drugs.forEach(function (d) { var m = E.modelById(d.model); d.events.forEach(function (e, i) { rows.push({ t: e.t, html: '<b class="g' + m.grp + '">' + m.ru + '</b> — ' + evText(d, m, e), k: 'e:' + d.uid + ':' + i }); }); });
    S.gas.events.forEach(function (e, i) { rows.push({ t: e.t, html: '<b style="color:' + E.AGENTS[e.agent].color + '">Газ</b> — ' + gasText(e), k: 'g:' + i }); });
    S.marks.forEach(function (mk, i) { rows.push({ t: mk.t, html: '<b>Метка:</b> ' + esc(mk.text), k: 'm:' + i }); });
    rows.sort(function (a, b) { return b.t - a.t; });
    $('#log').innerHTML = rows.length ? rows.map(function (r) { return '<li class="' + (r.t > t + 1 ? 'future' : '') + '"><span class="t">' + clk(r.t) + '</span><span class="d" data-ed="' + r.k + '">' + r.html + '</span><button class="x" data-k="' + r.k + '" aria-label="Удалить">✕</button></li>'; }).join('') : '<li class="empty">Пока нет событий.</li>';
  }
  $('#log').addEventListener('click', function (e) {
    var ed = e.target.closest('[data-ed]'); if (ed) return editSheet(ed.dataset.ed);
    var b = e.target.closest('.x'); if (!b) return; var k = b.dataset.k.split(':');
    if (k[0] === 'm') { S.marks.splice(+k[1], 1); changed(); } else if (k[0] === 'g') { S.gas.events.splice(+k[1], 1); G.dirty = true; changed(); } else { var d = drugById(+k[1]); if (d) { d.events.splice(+k[2], 1); changed(d); } }
  });

  function editSheet(key) {
    var k = key.split(':'), obj, d = null, m = null, title;
    if (k[0] === 'm') { obj = S.marks[+k[1]]; title = 'Метка'; }
    else if (k[0] === 'g') { obj = S.gas.events[+k[1]]; title = obj ? 'Газ — ' + gasText(obj) : ''; }
    else { d = drugById(+k[1]); if (!d) return; obj = d.events[+k[2]]; m = E.modelById(d.model); title = obj ? m.ru + ' — ' + evText(d, m, obj) : ''; }
    if (!obj) return;
    var sh = openSheet('<h3>Изменить запись</h3><div class="hint" style="margin:-6px 0 12px">' + esc(title) + '</div>' +
      (k[0] === 'm' ? '<div class="field"><label>Текст</label><div class="ui"><input id="edT" maxlength="24" value="' + esc(obj.text) + '"></div></div>' : '') +
      (obj.type === 'bolus' || obj.type === 'sug' ? fld('edV', 'Доза', obj.v, obj.type === 'sug' ? 'мг' : m.doseUnit) : '') + whenField('Время') +
      '<div class="foot"><button class="btn bad" id="edDel">Удалить</button><button class="btn pri" id="shOk">Сохранить</button></div><div class="foot" style="grid-template-columns:1fr"><button class="btn" id="shX">Отмена</button></div>');
    var readW = initWhen(sh, obj.t);
    $('#shX', sh).addEventListener('click', closeSheet);
    $('#edDel', sh).addEventListener('click', function () {
      if (k[0] === 'm') S.marks.splice(+k[1], 1); else if (k[0] === 'g') { S.gas.events.splice(+k[1], 1); G.dirty = true; } else d.events.splice(+k[2], 1);
      closeSheet(); changed(d);
    });
    $('#shOk', sh).addEventListener('click', function () {
      if (obj.type === 'bolus' || obj.type === 'sug') { var v = num($('#edV', sh).value); if (!(v > 0)) return; obj.v = v; }
      if (k[0] === 'm') { var tx = $('#edT', sh).value.trim(); if (!tx) return; obj.text = tx; }
      var t = resolveWhen(readW()); obj.t = t; if (k[0] === 'g') G.dirty = true;
      closeSheet(); changed(d);
    });
  }

  /* ---------- часы и общие кнопки ---------- */
  function seg(id, val, fn) { var el = $(id), paint = function (v) { $$('button', el).forEach(function (b) { b.classList.toggle('active', b.dataset.v === String(v)); }); }; paint(val); el.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; paint(b.dataset.v); fn(b.dataset.v); }); return paint; }
  function clockSub() { var cc = S.caseId && S.sim ? caseById(S.caseId) : null; if (cc && cc.status === 'done') return 'архив · просмотр'; return real() ? 'сейчас ' + wallHM(Date.now()) + ' · начало ' + wallHM(S.startWall) : S.sim ? 'тренировка' + (S.clock.speed > 1 ? ' ×' + S.clock.speed : '') + (S.clock.run ? '' : ' · пауза') : 'нажмите ▶ или внесите болюс'; }
  function paintClock() {
    var b = $('#run'), live = real(); b.textContent = live ? '●' : S.clock.run ? '❚❚' : '▶'; b.classList.toggle('on', S.clock.run && !live); b.classList.toggle('live', live);
    $('#spd').textContent = live ? 'Реальное' : '×' + S.clock.speed; $('#spd').classList.toggle('live', live); $('#tSub').textContent = clockSub();
  }
  $('#run').addEventListener('click', function () {
    if (real()) return clockSheet();
    if (!started() && !S.sim) { ensureStarted(); save(); renderAll(); return; }
    rebase(); S.clock.run = !S.clock.run; save(); paintClock();
  });
  $('#spd').addEventListener('click', function () {
    if (real()) return clockSheet();
    if (!S.sim) { toSim(true, 10); save(); paintClock(); return; }
    rebase(); S.clock.speed = S.clock.speed === 1 ? 10 : S.clock.speed === 10 ? 60 : 1; save(); paintClock();
  });
  $('#clk').addEventListener('click', clockSheet);
  seg('#fxSel', S.fxMetric, function (v) { S.fxMetric = v; save(); drawFx(now()); });
  seg('#wkStop', S.wkStop, function (v) { S.wkStop = +v; save(); drawWake(now()); });
  seg('#wkFgf', S.wkFgf, function (v) { S.wkFgf = +v; save(); drawWake(now()); });
  seg('#tWin', S.win, function (v) { S.win = +v; save(); renderAll(); });
  $('#tAdd2').addEventListener('click', addSheet); $('#tMark').addEventListener('click', markSheet);
  function paintSound() { var b = $('#tSound'); b.textContent = 'Звук: ' + (S.sound ? 'вкл' : 'выкл'); b.classList.toggle('on', S.sound); }
  $('#tSound').addEventListener('click', function () { S.sound = !S.sound; save(); paintSound(); if (S.sound) beep(1); });
  $('#tReset').addEventListener('click', function () {
    var b = this; if (!b.dataset.arm) { b.dataset.arm = 1; b.textContent = 'Стереть все события?'; setTimeout(function () { delete b.dataset.arm; b.textContent = 'Сброс'; }, 3000); return; }
    delete b.dataset.arm; b.textContent = 'Сброс'; if (real()) archiveCurrent(); S.clock = { run: false, base: 0, wall: 0, speed: 1 }; S.startWall = null; S.sim = false; qWhen = { off: 0 }; S.marks = []; S.gas.events = []; S.gas.cur.del = 0; S.gas.et = null; G.dirty = true;
    S.drugs.forEach(function (d) { d.events = []; d.volT = 0; if (R[d.uid]) R[d.uid].dirty = true; }); alarmSeen = {}; save(); paintClock(); gasPaint(); renderStruct();
  });
  var AC = null;
  function beep(n) {
    if (!S.sound) return;
    try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume();
      for (var i = 0; i < n; i++) { var o = AC.createOscillator(), g = AC.createGain(), t0 = AC.currentTime + i * 0.3; o.frequency.value = 880; o.connect(g); g.connect(AC.destination); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22); o.start(t0); o.stop(t0 + 0.25); }
    } catch (e) {}
  }
  $('#tCsv').addEventListener('click', function () {
    var p = S.patient, L = [], t = now(), end = Math.ceil(Math.max(t, lastEventT()) / 60), q = function (s) { return '"' + String(s).replace(/"/g, '""') + '"'; }, rows = [];
    L.push('TIVA Sim;' + new Date().toLocaleString('ru-RU')); L.push('Пациент;возраст ' + fs(p.age) + ';масса ' + fs(p.weight) + ' кг;рост ' + fs(p.height) + ' см;' + (p.sex === 'f' ? 'жен' : 'муж')); L.push(''); L.push('Время;Препарат;Модель;Событие');
    S.drugs.forEach(function (d) { var m = E.modelById(d.model); d.events.forEach(function (e) { rows.push([e.t, clk(e.t) + ';' + m.ru + ';' + q(m.label) + ';' + q(evText(d, m, e))]); }); });
    S.gas.events.forEach(function (e) { rows.push([e.t, clk(e.t) + ';Газ;;' + q(gasText(e))]); }); S.marks.forEach(function (mk) { rows.push([mk.t, clk(mk.t) + ';;;' + q('Метка: ' + mk.text)]); });
    rows.sort(function (a, b) { return a[0] - b[0]; }).forEach(function (r) { L.push(r[1]); }); L.push('');
    var act = S.drugs.filter(function (d) { return getR(d).sim; }), g = getG();
    L.push(['Время, мин'].concat(act.map(function (d) { var m = E.modelById(d.model); return m.ru + ' Cp, ' + m.concUnit + ';' + m.ru + ' Ce, ' + m.concUnit + ';' + m.ru + ' мл/ч'; })).concat(['Fi, %;Fet, %;Fet N2O, %;МАК сумм.;PTOL, %']).join(';'));
    for (var mn = 0; mn <= end; mn++) { var f = fxAt(mn * 60, false), gi = g.sim ? Math.min(g.sim.N, mn * 60) : 0;
      L.push([mn].concat(act.map(function (d) { var s = R[d.uid].sim, i = Math.min(s.N, mn * 60); return fx(s.Cp[i], 3) + ';' + (R[d.uid].c.hasCe ? fx(s.Ce[i], 3) : '') + ';' + fx(s.rate[i] * 60 / d.conc, 1); })).concat([fx(g.sim ? g.sim.ckt[gi] : 0, 2) + ';' + fx(f.et, 2) + ';' + fx(f.n2, 1) + ';' + fx(f.mac, 2) + ';' + fx(f.ptol * 100, 0)]).join(';')); }
    var dt = new Date(), name = 'tiva-' + dt.getFullYear() + p2(dt.getMonth() + 1) + p2(dt.getDate()) + '-' + p2(dt.getHours()) + p2(dt.getMinutes()) + '.csv', blob = new Blob(['﻿' + L.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    try { var file = new File([blob], name, { type: 'text/csv' }); if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: name }).catch(function () {}); return; } } catch (e) {}
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });

  /* ---------- пациент ---------- */
  function derived() { var p = S.patient, b = E.gasBody(p), rc = E.renalCat(p); $('#pDerived').innerHTML = tile('Функция почек', { norm: 'норма', mod: 'снижена', sev: 'тяжело снижена' }[rc], '', p.cr > 0 ? 'КК ' + fx(E.crcl(p), 0) + ' мл/мин (Кокрофт–Голт)' : (p.renal && p.renal !== 'auto' ? 'задано вручную' : 'креатинин не указан')) + tile('Масса для доз «на кг»', fx(E.doseMass(p), 1), 'кг', E.DOSEMASS[p.dm || 'tbw'] + (p.dm && p.dm !== 'tbw' ? '' : ' (по умолчанию)')) + (E.tempDelta(p) > 0 ? tile('Гипотермия', fx(p.temp, 1), '°C', 'МАК ×' + fx(E.macTemp, 2) + ' · пропофол: клиренс ×' + fx(1 - E.TEMPK.Propofol.cl * E.tempDelta(p), 2) + ' · релаксанты дольше') : '') + tile('ИМТ', fx(E.bmi(p), 1), 'кг/м²') + tile('Идеальная / скорр.', fx(E.ibw(p), 0) + ' / ' + fx(E.abw(p), 0), 'кг', 'Devine; скорр. = ИдМТ + 0,4 × избыток') + tile('Тощая масса (James)', fx(E.lbmJames(p), 1), 'кг') + tile('FFM (Al-Sallami)', fx(E.ffmAlSallami(p), 1), 'кг') + tile('Сердечный выброс (оценка)', fx(b.co, 1), 'л/мин'); }
  function patientChanged() { E.setTemp(S.patient); for (var k in R) R[k].dirty = true; G.dirty = true; save(); derived(); gasPaint(); renderAll(); }
  [['pAge', 'age', 0.1, 110], ['pWeight', 'weight', 2, 300], ['pHeight', 'height', 30, 230]].forEach(function (f) {
    var el = $('#' + f[0]); el.value = fs(S.patient[f[1]]);
    el.addEventListener('input', function () { var v = num(el.value), ok = isFinite(v) && v >= f[2] && v <= f[3]; el.parentNode.style.borderColor = ok ? '' : '#f87171'; if (ok) { S.patient[f[1]] = v; patientChanged(); } });
  });
  var paintSex = seg('#pSex', S.patient.sex, function (v) { S.patient.sex = v; patientChanged(); });
  var paintDm = seg('#pDm', S.patient.dm || 'tbw', function (v) { S.patient.dm = v; patientChanged(); renderStruct(); });
  var paintRenal = seg('#pRenal', S.patient.renal || 'auto', function (v) { S.patient.renal = v; patientChanged(); });
  $('#pCr').addEventListener('input', function () { var v = num(this.value); S.patient.cr = isFinite(v) && v > 10 ? v : 0; patientChanged(); });
  $('#pTemp').addEventListener('input', function () { var v = num(this.value); S.patient.temp = isFinite(v) && v >= 28 && v <= 42 ? v : 0; patientChanged(); });
  $('#pLabel').addEventListener('input', function () { S.caseLabel = this.value; save(); paintCaseBar(); });
  $('#pOp').addEventListener('input', function () { S.caseOp = this.value; save(); paintCaseBar(); });
  function paintPatient() {
    $('#pAge').value = fs(S.patient.age); $('#pWeight').value = fs(S.patient.weight); $('#pHeight').value = fs(S.patient.height);
    $('#pCr').value = S.patient.cr > 0 ? fs(S.patient.cr) : ''; $('#pTemp').value = S.patient.temp > 0 ? fs(S.patient.temp) : ''; $('#pLabel').value = S.caseLabel || ''; $('#pOp').value = S.caseOp || '';
    paintSex(S.patient.sex); paintRenal(S.patient.renal || 'auto'); paintDm(S.patient.dm || 'tbw'); derived();
  }

  /* ---------- газы ---------- */
  function gasCommit() {
    var t = Math.round(now()), w = Date.now(), e = { t: t }; for (var k in S.gas.cur) e[k] = S.gas.cur[k];
    if (w - G.lastWall < 3000 && G.lastT >= 0) { e.t = G.lastT; } else G.lastT = t; G.lastWall = w;
    S.gas.events = S.gas.events.filter(function (x) { return x.t !== e.t; }); S.gas.events.push(e); G.dirty = true; save(); gasPaint(); renderLog();
  }
  function gasPaint() {
    var a = S.gas.cur, ag = E.AGENTS[a.agent], body = E.gasBody(S.patient);
    $('#gAgent').innerHTML = Object.keys(E.AGENTS).map(function (k) { return '<button data-v="' + k + '" style="--ac:' + E.AGENTS[k].color + '" class="' + (k === a.agent ? 'active' : '') + '">' + E.AGENTS[k].name + '</button>'; }).join('');
    $$('#gCkt button').forEach(function (b) { b.classList.toggle('active', (b.dataset.v === '1') === !!a.closed); }); $$('#gCo button').forEach(function (b) { b.classList.toggle('active', +b.dataset.v === a.coK); });
    var del = $('#gDel'); del.max = ag.max; if (a.del > ag.max) a.del = ag.max; del.value = a.del; $('#gN2o').value = a.n2o; $('#gFgf').value = a.fgf; $('#gMv').value = a.mv; $('#gVt').value = a.vt; $('#gFgf').disabled = !!a.closed;
    $('#gDelV').innerHTML = '<span style="color:' + ag.color + '">' + fx(a.del, 1) + ' %</span>'; $('#gN2oV').innerHTML = a.n2o ? '<span style="color:#6f9bff">' + a.n2o + ' % N₂O</span> + O₂ ' + (100 - a.n2o) + ' %' : 'нет';
    $('#gFgfV').textContent = a.closed ? '≈ потребление' : fx(a.fgf, 1) + ' л/мин'; $('#gMvV').textContent = fx(a.mv, 1) + ' л/мин'; $('#gVtV').textContent = a.vt + ' мл';
    var va = E.alvVent(a.mv, a.vt, body.vd);
    $('#gDerived').textContent = 'Расчёт: ЧД ' + fx(a.mv * 1000 / a.vt, 0) + '/мин · VT ' + fx(a.vt / E.ibw(S.patient), 1) + ' мл/кг ИдМТ · альвеолярная вентиляция ' + fx(va, 1) + ' л/мин · сердечный выброс ' + fx(body.co * a.coK, 1) + ' л/мин' + (va <= 0 ? ' — VT меньше мёртвого пространства!' : '');
    $('#gEt').value = S.gas.et == null ? '' : fs(S.gas.et);
    gasDraw();
  }
  function gasDraw() {
    if (tab !== 'gas') return;
    var t = now(), g = getG(), a = S.gas.cur, ag = E.AGENTS[a.agent], col = ag.color, age = S.patient.age, mac = E.macAge(a.agent, age), macN = E.macAge('n2o', age), sim = g.sim, i = sim ? Math.min(sim.N, Math.max(0, Math.round(t))) : 0;
    var v = function (k) { return sim ? sim[k][i] : 0; }, alv = v('alv');
    $('#gTitle').innerHTML = 'Распределение · <span style="color:' + col + '">' + ag.name + '</span>' + (a.n2o ? ' + <span style="color:#6f9bff">N₂O</span>' : '');
    $('#gStats').innerHTML = tile('Fi', fx(v('ckt'), 2), '%', 'контур') + tile('Fet', fx(alv, 2), '%', 'Fet/Fi ' + (v('ckt') > 0.01 ? fx(alv / v('ckt'), 2) : '—')) + tile('МАК суммарно', fx(alv / mac + v('nAlv') / macN, 2), '', ag.short + ' ' + fx(alv / mac, 2) + (v('nAlv') > 0.5 ? ' + N₂O ' + fx(v('nAlv') / macN, 2) : '')) +
      tile('МАК, мозг', fx(v('vrg') / mac + v('nVrg') / macN, 2), '', '1 МАК ' + fx(mac, 2) + ' % · MACawake ' + fx(mac * E.MACAWAKE, 2) + ' %') + tile('Fet N₂O', fx(v('nAlv'), 0), '%', 'Fi ' + fx(v('nCkt'), 0) + ' %') + tile('Поглощение', fx(v('up') * 1000, 0), 'мл/мин', 'пара анестетика') + tile('Расход жидкого', fx(v('used') * 1000 / ag.vap, 1), 'мл', 'поглощено ' + fx(v('taken'), 2) + ' л пара') + tile('FGF', fx(sim ? v('fgf') : a.fgf, 2), 'л/мин', a.closed ? 'закрытый контур' : 'полузакрытый') + (function () { var f = forecast(t, t); return f.any ? tile('Пробуждение ≈', f.wake === Infinity ? '> 4 ч' : clk(f.wake), '', 'если всё выключить сейчас (газ и в/в), FGF ' + S.wkFgf + ' л/мин') : ''; })();
    var vr = viewRange(t), t0 = vr[0], t1 = vr[1], mx = Math.max(a.del, mac * 1.2), k;
    if (sim) for (k = Math.round(t0); k <= Math.min(sim.N, Math.round(t1)); k += 5) mx = Math.max(mx, sim.del[k], sim.ckt[k]);
    var ymax = niceMax(mx * 1.08), q = prep($('#gBars'));
    if (q) {
      var c = q.g, W = q.w, H = q.h, L = 38, T = 20, B = 26, pw = W - L - 10, ph = H - T - B, Y = function (x) { return T + ph - Math.min(x, ymax) / ymax * ph; };
      yAxis(c, ymax, Y, L, L + pw);
      var bars = [['Исп.', a.del, 0.35], ['Fi', v('ckt'), 0.7], ['Fet', alv, 1], ['Мозг', v('vrg'), 0.85], ['Мышцы', v('mus'), 0.6], ['Жир', v('fat'), 0.45], ['Вена', v('ven'), 0.6]], bw = pw / bars.length;
      bars.forEach(function (b, n) { var x = L + n * bw + bw * 0.16, w = bw * 0.68, y = Y(b[1]); c.fillStyle = 'rgba(255,255,255,.04)'; c.fillRect(x, T, w, ph); c.globalAlpha = b[2]; c.fillStyle = col; c.fillRect(x, y, w, T + ph - y); c.globalAlpha = 1;
        c.fillStyle = '#f2f4f7'; c.textAlign = 'center'; c.textBaseline = 'bottom'; c.font = '600 11px ' + FONT; c.fillText(fx(b[1], b[1] >= 10 ? 1 : 2), x + w / 2, Math.max(T + 11, y - 3)); c.fillStyle = '#c9cfd9'; c.textBaseline = 'top'; c.font = '11px ' + FONT; c.fillText(b[0], x + w / 2, T + ph + 6); });
      if (mac < ymax) { c.strokeStyle = 'rgba(255,255,255,.6)'; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(L, Y(mac)); c.lineTo(L + pw, Y(mac)); c.stroke(); c.setLineDash([]); c.fillStyle = '#cfd5df'; c.textAlign = 'right'; c.textBaseline = 'bottom'; c.font = '10px ' + FONT; c.fillText('1 МАК · ' + fx(mac, 2) + ' %', L + pw - 2, Y(mac) - 2); }
      awakeLine(c, L, pw, Y(mac * E.MACAWAKE), 'MACawake · ' + fx(mac * E.MACAWAKE, 2) + ' %', true);
      c.fillStyle = MUT; c.textAlign = 'left'; c.textBaseline = 'top'; c.font = '10px ' + FONT; c.fillText('об. %', 2, 4);
    }
    function awakeLine(c, L, pw, y, txt, left) { c.strokeStyle = 'rgba(251,191,36,.9)'; c.lineWidth = 1; c.setLineDash([2, 4]); c.beginPath(); c.moveTo(L, y); c.lineTo(L + pw, y); c.stroke(); c.setLineDash([]); c.fillStyle = '#fbbf24'; c.textAlign = left ? 'left' : 'right'; c.textBaseline = left ? 'top' : 'bottom'; c.font = '10px ' + FONT; c.fillText(txt, left ? L + 3 : L + pw - 2, left ? y + 2 : y - 2); }
    var chart = function (id, top, series, ym, sfx) {
      var q = prep($(id)); if (!q) return; var c = q.g, W = q.w, H = q.h, L = 38, T = 14, B = 18, pw = W - L - 10, ph = H - T - B, n = Math.max(2, Math.floor(pw / 2)), X = function (tt) { return L + (tt - t0) / (t1 - t0) * pw; }, Y = function (x) { return T + ph - Math.min(x, ym) / ym * ph; }, xn = Math.max(L, Math.min(L + pw, X(t)));
      yAxis(c, ym, Y, L, L + pw, sfx); tAxis(c, t0, t1, X, H - B + 4, T, T + ph);
      series.forEach(function (s) { if (!sim) return; strokeSplit(c, n, L, pw, T, ph, xn, function (k) { return Y(s.f(Math.min(sim.N, Math.round(t0 + (t1 - t0) * k / n)))); }, s.c, s.w, s.a || 1); });
      if (top) top(c, L, T, pw, ph, Y);
      c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1; c.beginPath(); c.moveTo(xn, T - 2); c.lineTo(xn, T + ph); c.stroke();
      var lx = L + 6; c.textBaseline = 'top'; c.textAlign = 'left'; c.font = '600 10px ' + FONT; series.forEach(function (s) { c.globalAlpha = Math.max(0.6, s.a || 1); c.fillStyle = s.c; c.fillText(s.n, lx, 1); lx += c.measureText(s.n).width + 12; }); c.globalAlpha = 1;
    };
    chart('#gChart', function (c, L, T, pw, ph, Y) { awakeLine(c, L, pw, Y(mac * E.MACAWAKE), 'MACawake'); if (mac < ymax) { c.strokeStyle = 'rgba(255,255,255,.5)'; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(L, Y(mac)); c.lineTo(L + pw, Y(mac)); c.stroke(); c.setLineDash([]); c.fillStyle = '#cfd5df'; c.textAlign = 'right'; c.textBaseline = 'bottom'; c.fillText('1 МАК', L + pw - 2, Y(mac) - 2); } }, [{ n: 'Исп.', c: '#8b93a1', w: 1.2, f: function (k) { return sim.del[k]; } }, { n: 'Жир', c: col, w: 1.2, a: 0.35, f: function (k) { return sim.fat[k]; } }, { n: 'Мышцы', c: col, w: 1.4, a: 0.5, f: function (k) { return sim.mus[k]; } }, { n: 'Мозг', c: '#ffffff', w: 1.6, a: 0.75, f: function (k) { return sim.vrg[k]; } }, { n: 'Fi', c: col, w: 1.6, a: 0.7, f: function (k) { return sim.ckt[k]; } }, { n: 'Fet', c: col, w: 3, f: function (k) { return sim.alv[k]; } }], ymax);
    var mm = 1.3; if (sim) for (k = Math.round(t0); k <= Math.min(sim.N, Math.round(t1)); k += 5) mm = Math.max(mm, sim.alv[k] / mac + sim.nAlv[k] / macN);
    chart('#gMac', function (c, L, T, pw, ph, Y) { c.strokeStyle = 'rgba(255,255,255,.5)'; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(L, Y(1)); c.lineTo(L + pw, Y(1)); c.stroke(); c.setLineDash([]); awakeLine(c, L, pw, Y(E.MACAWAKE), 'MACawake · 0,34 МАК'); },
      [{ n: 'МАК ' + ag.short, c: col, w: 1.8, f: function (k) { return sim.alv[k] / mac; } }, { n: 'МАК N₂O', c: '#6f9bff', w: 1.8, f: function (k) { return sim.nAlv[k] / macN; } }, { n: 'Сумма', c: '#ffffff', w: 2.8, f: function (k) { return sim.alv[k] / mac + sim.nAlv[k] / macN; } }], niceMax(mm * 1.1));
  }
  $('#gAgent').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b || b.dataset.v === S.gas.cur.agent) return; S.gas.cur.agent = b.dataset.v; S.gas.cur.del = Math.min(S.gas.cur.del, E.AGENTS[b.dataset.v].max); S.gas.events = []; G.lastT = -1; gasCommit(); });
  $('#gCkt').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; S.gas.cur.closed = b.dataset.v === '1'; gasCommit(); });
  $('#gCo').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; S.gas.cur.coK = +b.dataset.v; gasCommit(); });
  [['gDel', 'del'], ['gN2o', 'n2o'], ['gFgf', 'fgf'], ['gMv', 'mv'], ['gVt', 'vt']].forEach(function (f) { $('#' + f[0]).addEventListener('input', function () { S.gas.cur[f[1]] = +this.value; gasCommit(); }); });
  $('#p-gas').addEventListener('click', function (e) { var b = e.target.closest('[data-n2o]'); if (!b) return; S.gas.cur.n2o = +b.dataset.n2o; gasCommit(); });
  $('#gEt').addEventListener('input', function () { var v = num(this.value); S.gas.et = isFinite(v) && v >= 0 ? v : null; save(); });
  $('#gOff').addEventListener('click', function () { S.gas.cur.del = 0; gasCommit(); });
  $('#gWash').addEventListener('click', function () { S.gas.cur.del = 0; S.gas.cur.n2o = 0; S.gas.cur.closed = false; S.gas.cur.fgf = 10; gasCommit(); });
  $('#gReset').addEventListener('click', function () { S.gas.events = []; S.gas.cur.del = 0; S.gas.et = null; G.dirty = true; G.lastT = -1; save(); gasPaint(); renderLog(); });

  /* ---------- подбор дозы болюса ---------- */
  function advSheet(d) {
    var r = getR(d), m = r.m; if (!r.sim) return note('Модель неприменима к пациенту');
    var W = E.doseMass(S.patient), what = r.c.hasCe ? 'Ce' : 'Cp', mode = d.advMode == null ? 'peak' : d.advMode;
    var defT = d.advT || (m.grp === 3 ? (r.thr > 0 ? +(r.thr * 2.5).toPrecision(2) : null) : d.trHi ? +((d.trLo + d.trHi) / 2).toPrecision(2) : null);
    var sh = openSheet('<h3>Подобрать болюс — ' + m.ru + '</h3><div class="hint" style="margin:-6px 0 12px">Какую ' + what + ' нужно получить? Программа учтёт уже введённое и посчитает дозу на сейчас.</div>' +
      '<div class="field"><label>Целевая ' + what + '</label><div class="ui"><input id="avT" inputmode="decimal" value="' + (defT ? fs(defT) : '') + '"><span class="u">' + m.concUnit + '</span></div></div>' +
      '<div class="steps" id="avS"></div>' +
      '<div class="field"><label>Когда должна быть достигнута</label><div class="seg wide" id="avM"><button data-v="peak">на пике</button><button data-v="2">через 2 мин</button><button data-v="3">3 мин</button><button data-v="5">5 мин</button></div></div>' +
      '<div class="advres" id="avR"></div>' +
      '<div class="foot"><button class="btn" id="shX">Закрыть</button><button class="btn pri" id="shOk">Записать болюс сейчас</button></div>');
    var inp = $('#avT', sh), res = null, st = nice125((d.trHi || defT || 1) / 20);
    $('#avS', sh).innerHTML = [-5, -1, 1, 5].map(function (k) { return '<button class="btn" data-s="' + (k * st) + '">' + (k > 0 ? '+' : '−') + fs(Math.abs(k * st)) + '</button>'; }).join('');
    var calc = function () {
      $$('#avM button', sh).forEach(function (b) { b.classList.toggle('active', b.dataset.v === String(mode)); });
      var T = num(inp.value), out = $('#avR', sh), i = Math.round(now()); res = null;
      if (!(T > 0)) { out.innerHTML = '<div class="hint">Введите целевую концентрацию' + (d.trHi ? ' (обычный диапазон ' + fs(d.trLo) + '–' + fs(d.trHi) + ')' : '') + '.</div>'; return; }
      var b = E.bolusFor(r.c, r.sim, i, T, mode === 'peak' ? null : +mode);
      var cur = 'Сейчас ' + what + ' ' + fa(b.now) + ' ' + m.concUnit;
      if (b.dose <= 0) { out.innerHTML = '<div class="big">Болюс не нужен</div><div class="hint">' + cur + ' — цель будет достигнута и без добавки.</div>'; return; }
      var rd = nice125(m.step / 5), rounded = Math.round(b.dose / rd) * rd;
      res = b.dose;
      out.innerHTML = '<div class="big">' + fa(b.dose) + ' ' + m.doseUnit + '</div><div class="hint">' + fa(b.dose / W) + ' ' + m.doseUnit + '/кг · ' + fa(b.dose / d.conc) + ' мл (' + fs(d.conc) + ' ' + m.doseUnit + '/мл)' + (rounded > 0 && Math.abs(rounded - b.dose) / b.dose > 0.02 ? ' · округлённо ' + fs(rounded) + ' ' + m.doseUnit : '') + '</div>' +
        '<div class="hint">' + cur + ' → пик ' + what + ' ' + fa(b.peak) + ' через ' + mins(b.peakT) + (mode !== 'peak' ? '; через ' + mode + ' мин — ' + fa(b.atVal) : '') + '.</div>' +
        (mode !== 'peak' && b.peak > T * 1.15 ? '<div class="hint" style="color:#fbbf24">Чтобы успеть к ' + mode + '-й минуте, пик окажется выше цели на ' + fx((b.peak / T - 1) * 100, 0) + ' %.</div>' : '');
    };
    inp.addEventListener('input', calc);
    $('#avS', sh).addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; var v = num(inp.value); if (!isFinite(v)) v = 0; v = Math.max(0, v + (+b.dataset.s)); inp.value = String(+v.toPrecision(4)).replace('.', ','); calc(); });
    $('#avM', sh).addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; mode = b.dataset.v; calc(); });
    $('#shX', sh).addEventListener('click', closeSheet);
    $('#shOk', sh).addEventListener('click', function () { if (!(res > 0)) return; d.advT = num(inp.value); d.advMode = mode; var v = +res.toPrecision(3); noteBolus(d, v); closeSheet(); addEvent(d, { t: Math.round(now()), type: 'bolus', v: v }); renderStruct(); note(m.ru + ' ' + fs(v) + ' ' + m.doseUnit + ' — записано на ' + clk(Math.round(now()))); });
    calc();
  }

  /* ---------- итоговая карта анестезии ---------- */
  function summaryText(st, tEnd) {
    var p = st.patient, L = [], at = function (t) { return st.startWall ? wallHM(st.startWall + t * 1000) : hms(t); }, W = E.doseMass(p), first = Infinity, last = 0;
    st.drugs.forEach(function (d) { d.events.forEach(function (e) { first = Math.min(first, e.t); last = Math.max(last, e.t); }); });
    st.gas.events.forEach(function (e) { first = Math.min(first, e.t); last = Math.max(last, e.t); }); st.marks.forEach(function (e) { first = Math.min(first, e.t); last = Math.max(last, e.t); });
    if (!isFinite(first)) first = 0; var end = Math.max(last, tEnd || last);
    var d0 = st.startWall ? new Date(st.startWall) : null;
    L.push('АНЕСТЕЗИЯ' + (st.caseLabel ? ' — ' + st.caseLabel : '')); if (st.caseOp) L.push('Операция: ' + st.caseOp);
    if (d0) L.push('Дата: ' + p2(d0.getDate()) + '.' + p2(d0.getMonth() + 1) + '.' + d0.getFullYear());
    L.push('Пациент: ' + fs(p.age) + ' лет, ' + fs(p.weight) + ' кг, ' + fs(p.height) + ' см, ' + (p.sex === 'f' ? 'жен' : 'муж') + ', ИМТ ' + fx(E.bmi(p), 1) + (p.cr > 0 ? ', КК ' + fx(E.crcl(p), 0) + ' мл/мин' : '') + (p.dm && p.dm !== 'tbw' ? '; дозы на кг — по ' + { ibw: 'идеальной', abw: 'скорректированной', lbm: 'тощей' }[p.dm] + ' массе ' + fx(W, 0) + ' кг' : ''));
    L.push('Время: ' + at(first) + ' – ' + at(end) + ' (' + mins(end - first) + ')'); L.push('');
    L.push('ПРЕПАРАТЫ');
    st.drugs.forEach(function (d) {
      var m = E.modelById(d.model); if (!m) return; var bol = d.events.filter(function (e) { return e.type === 'bolus'; }).sort(function (a, b) { return a.t - b.t; }), inf = d.events.some(isFlow), sug = d.events.filter(function (e) { return e.type === 'sug'; });
      var tot = 0; bol.forEach(function (e) { tot += e.v; });
      if (inf) { var c = E.compile(m, p); if (c.valid) { var sm = E.simulate(c, d.events, Math.ceil(end) + 1, d.maxRate * d.conc / 60); tot = sm.total[Math.min(sm.N, Math.ceil(end))]; } }
      if (!bol.length && !inf) return;
      L.push('• ' + m.ru + ' — всего ' + fs(+tot.toPrecision(3)) + ' ' + m.doseUnit + ' (' + fa(tot / W) + ' ' + m.doseUnit + '/кг' + dmTag(p) + ')' + (inf ? ', в т. ч. инфузия' : ''));
      sug.forEach(function (e) { L.push('   сугаммадекс ' + at(e.t) + ' ' + fs(e.v) + ' мг (' + fa(e.v / p.weight) + ' мг/кг)'); });
      if (bol.length) L.push('   ' + bol.map(function (e) { return at(e.t) + ' ' + fs(+e.v.toPrecision(3)); }).join('; ') + ' ' + m.doseUnit);
    });
    var gev = st.gas.events.slice().sort(function (a, b) { return a.t - b.t; });
    if (gev.length) {
      var g = E.gasSim(gev, Math.ceil(end) + 1, E.gasBody(p)), j = Math.min(g.N, Math.ceil(end)), agents = {}, onT = 0, n2oL = 0;
      for (var k = 0; k < gev.length; k++) { var e = gev[k], t1 = k + 1 < gev.length ? gev[k + 1].t : end, dt = Math.max(0, t1 - e.t); if (e.del > 0) { onT += dt; agents[e.agent] = 1; } if (e.n2o > 0) n2oL += (e.closed ? 0.3 : e.fgf) * e.n2o / 100 * dt / 60; }
      var ag = gev[gev.length - 1].agent, A = E.AGENTS[ag];
      L.push(''); L.push('ИНГАЛЯЦИОННАЯ АНЕСТЕЗИЯ');
      L.push('• ' + Object.keys(agents).map(function (x) { return E.AGENTS[x].name; }).join(', ') + (onT ? ' — ' + mins(onT) : '') + '; расход жидкого ≈ ' + fx(g.used[j] * 1000 / A.vap, 1) + ' мл');
      var maxDel = 0; gev.forEach(function (e) { maxDel = Math.max(maxDel, e.del); }); L.push('   испаритель до ' + fx(maxDel, 1) + ' %' + (n2oL > 0.5 ? '; N₂O ≈ ' + fx(n2oL, 0) + ' л газа' : ''));
      L.push('   изменения: ' + gev.map(function (e) { return at(e.t) + ' ' + fx(e.del, 1) + '%' + (e.n2o ? '+N₂O ' + e.n2o + '%' : '') + (e.closed ? ' закр.' : ' FGF ' + fx(e.fgf, 1)); }).join('; '));
    }
    var mk = st.marks.slice().sort(function (a, b) { return a.t - b.t; });
    if (mk.length) { L.push(''); L.push('ЭТАПЫ'); mk.forEach(function (x) { L.push('• ' + at(x.t) + ' ' + x.text); }); }
    L.push(''); L.push('Расчёт TIVA Sim (популяционные модели), не является медицинским документом.');
    return L.join('\n');
  }
  function summarySheet(st, tEnd) {
    var txt = summaryText(st, tEnd);
    var sh = openSheet('<h3>Итог анестезии</h3><pre class="sum">' + esc(txt) + '</pre><div class="foot"><button class="btn" id="smCopy">Копировать</button><button class="btn pri" id="smShare">Поделиться</button></div><div class="foot" style="grid-template-columns:1fr"><button class="btn" id="shX">Закрыть</button></div>');
    $('#shX', sh).addEventListener('click', closeSheet);
    $('#smCopy', sh).addEventListener('click', function () { var b = this; try { navigator.clipboard.writeText(txt).then(function () { b.textContent = 'Скопировано ✓'; }, function () { b.textContent = 'Выделите текст вручную'; }); } catch (e) { b.textContent = 'Выделите текст вручную'; } });
    $('#smShare', sh).addEventListener('click', function () { if (navigator.share) navigator.share({ title: 'Итог анестезии', text: txt }).catch(function () {}); else note('«Поделиться» недоступно — используйте «Копировать»'); });
  }

  /* ---------- план операций и архив ---------- */
  var CKEY = 'tivasim_cases_v1', CASES = (function () { try { var a = JSON.parse(localStorage.getItem(CKEY)); return Array.isArray(a) ? a : []; } catch (e) { return []; } })();
  function saveCases() { if (recovery) return note('Временный режим: изменения не сохраняются'); try { localStorage.setItem(CKEY, JSON.stringify(CASES)); } catch (e) { note('Не удалось сохранить план: мало памяти на устройстве'); } }
  function isoDate(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function dateRu(iso) { var a = iso.split('-'), d = new Date(+a[0], +a[1] - 1, +a[2]), wd = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][d.getDay()], t = isoDate(new Date()), tm = isoDate(new Date(Date.now() + 864e5)); return (iso === t ? 'Сегодня, ' : iso === tm ? 'Завтра, ' : '') + (+a[2]) + ' ' + ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'][+a[1] - 1] + ', ' + wd; }
  var planDate = isoDate(new Date(Date.now() + (new Date().getHours() >= 14 ? 864e5 : 0)));
  function caseById(id) { for (var i = 0; i < CASES.length; i++) if (CASES[i].id === id) return CASES[i]; return null; }
  function hasContent() { return S.drugs.some(function (d) { return d.events.length; }) || S.gas.events.length > 0 || S.marks.length > 0; }
  function ptLine(p) { var rc = E.renalCat(p); return fs(p.age) + ' лет · ' + fs(p.weight) + ' кг · ' + fs(p.height) + ' см · ' + (p.sex === 'f' ? 'Ж' : 'М') + (rc !== 'norm' ? ' · почки: ' + (rc === 'sev' ? 'тяжело снижена' : 'снижена') : p.cr > 0 ? ' · КК ' + fx(E.crcl(p), 0) : ''); }
  function archiveCurrent() {
    if (!hasContent()) return;
    var snap = JSON.parse(JSON.stringify(S)), c = S.caseId ? caseById(S.caseId) : null, st = S.startWall ? new Date(S.startWall) : new Date();
    if (!c) { c = { id: 'c' + Date.now(), created: Date.now() }; CASES.push(c); }
    c.status = 'done'; c.snap = snap; c.endedAt = Date.now(); c.updated = Date.now(); c.label = S.caseLabel || c.label || 'Без названия'; c.op = S.caseOp || c.op || '';
    c.date = c.date || isoDate(st); c.time = c.time || p2(st.getHours()) + ':' + p2(st.getMinutes()); c.patient = JSON.parse(JSON.stringify(S.patient));
    c.drugs = S.drugs.map(function (d) { var tot = 0; d.events.forEach(function (e) { if (e.type === 'bolus') tot += e.v; }); return { model: d.model, conc: d.conc, total: tot }; });
    S.caseId = c.id; saveCases(); renderPlan();
  }
  function newSession() {
    var keep = { sound: S.sound, win: S.win, defModel: S.defModel, fxMetric: S.fxMetric, wkFgf: S.wkFgf, uid: S.uid }, d = def();
    for (var k in d) S[k] = d[k]; for (k in keep) S[k] = keep[k];
    R = {}; G.dirty = true; G.lastT = -1; qWhen = { off: 0 }; alarmSeen = {};
  }
  function afterLoad(msg) { save(); paintClock(); paintPatient(); gasPaint(); renderStruct(); renderPlan(); showTab('tiva'); if (msg) note(msg); }
  function startCase(c) {
    archiveCurrent(); newSession();
    S.patient = JSON.parse(JSON.stringify(c.patient)); S.caseId = c.id; S.caseLabel = c.label || ''; S.caseOp = c.op || '';
    if (c.gas) { S.gas.cur.agent = c.gas.agent || 'sevo'; S.gas.cur.n2o = c.gas.n2o || 0; }
    S.gas.cur.vt = Math.round(E.ibw(S.patient) * 7 / 10) * 10; S.gas.cur.mv = +(S.gas.cur.vt * 12 / 1000).toFixed(1);
    (c.drugs || []).forEach(function (pd) {
      var m = E.modelById(pd.model); if (!m) return; var dose = planDose(pd, c.patient);
      S.drugs.push({ uid: S.uid++, model: m.id, events: [], conc: pd.conc || m.syr, vol: 50, volT: 0, maxRate: 1200, awake: m.awake, trLo: m.trLo, trHi: m.trHi, thrUser: 0, ui: {}, rec: [], plan: dose > 0 ? +dose.toPrecision(3) : 0 });
    });
    S.sel = S.drugs.length ? S.drugs[0].uid : null; c.status = 'active'; c.updated = Date.now(); saveCases();
    afterLoad((c.label || 'Пациент') + ' — загружен. Часы стартуют с первого болюса.');
  }
  function openArchived(c) {
    if (S.caseId === c.id && hasContent()) { showTab('tiva'); return; }
    archiveCurrent(); newSession(); var snap = JSON.parse(JSON.stringify(c.snap)), keep = { sound: S.sound, win: S.win, defModel: S.defModel, fxMetric: S.fxMetric };
    for (var k in snap) S[k] = snap[k]; for (k in keep) S[k] = keep[k];
    var last = 0; S.drugs.forEach(function (d) { d.events.forEach(function (e) { last = Math.max(last, e.t); }); }); S.marks.forEach(function (e) { last = Math.max(last, e.t); }); S.gas.events.forEach(function (e) { last = Math.max(last, e.t); });
    S.sim = true; S.clock = { run: false, base: last + 600, wall: Date.now(), speed: 1 }; S.caseId = c.id;
    afterLoad('Открыт архивный случай (просмотр, часы на паузе)');
  }
  function planDose(pd, pt) { return pd.dose > 0 ? (pd.perKg ? pd.dose * E.doseMass(pt) : pd.dose) : 0; }
  function planPeak(pd, pt) {
    var m = E.modelById(pd.model), dose = planDose(pd, pt); if (!m || !(dose > 0)) return null;
    var c = E.compile(m, pt); if (!c.valid) return null; var sim = E.simulate(c, [{ t: 0, type: 'bolus', v: dose }], 900), pk = 0, pt2 = 0;
    for (var i = 0; i <= 900; i++) { var v = c.hasCe ? sim.Ce[i] : sim.Cp[i]; if (v > pk) { pk = v; pt2 = i; } }
    return { v: pk, t: pt2, ce: c.hasCe, unit: m.concUnit };
  }
  function paintCaseBar() {
    var bar = $('#caseBar'), show = !!(S.caseLabel || S.caseOp || hasContent());
    bar.style.display = show ? '' : 'none'; if (!show) return;
    bar.innerHTML = '<div class="grow"><b>' + esc(S.caseLabel || 'Текущий случай') + '</b>' + (S.caseOp ? ' · ' + esc(S.caseOp) : '') + '<div class="hint" style="margin:0">' + ptLine(S.patient) + '</div></div><div class="cbBtns"><button class="btn sm" id="cbSum">Итог</button><button class="btn sm" id="cbEnd">Завершить →  в архив</button></div>';
    $('#cbSum').onclick = function () { summarySheet(S, now()); };
    $('#cbEnd').onclick = function () { var b = this; if (!b.dataset.arm) { b.dataset.arm = 1; b.textContent = 'Точно завершить?'; setTimeout(function () { if (b.isConnected) { delete b.dataset.arm; b.textContent = 'Завершить →  в архив'; } }, 3000); return; } archiveCurrent(); newSession(); afterLoad('Случай сохранён в архив'); };
  }
  function renderPlan() {
    $('#plDate').value = planDate; $('#plDateTxt').textContent = dateRu(planDate);
    var list = CASES.filter(function (c) { return c.status !== 'done' && c.date === planDate; }).sort(function (a, b) { return (a.time || '').localeCompare(b.time || ''); });
    $('#plList').innerHTML = list.length ? list.map(function (c) {
      var pt = c.patient, rows = (c.drugs || []).map(function (pd) {
        var m = E.modelById(pd.model); if (!m) return ''; var dose = planDose(pd, pt), pk = planPeak(pd, pt);
        return '<div class="pdrug g' + m.grp + '"><i></i><div class="grow"><b>' + m.ru + '</b> <span class="hint">' + esc(m.label) + (m.isNew ? ' · НОВАЯ' : '') + '</span>' +
          (dose > 0 ? '<div class="hint" style="margin:0">' + (pd.perKg ? fs(pd.dose) + ' ' + m.doseUnit + '/кг' + dmTag(pt) + ' = ' : '') + '<b style="color:var(--tx)">' + fs(+dose.toPrecision(3)) + ' ' + m.doseUnit + '</b> · ' + fa(dose / (pd.conc || m.syr)) + ' мл' + (pk ? ' · пик ' + (pk.ce ? 'Ce ' : 'Cp ') + fa(pk.v) + ' ' + pk.unit + (pk.ce ? ' через ' + mins(pk.t) : '') : '') + '</div>' : '<div class="hint" style="margin:0">доза не задана</div>') + '</div></div>';
      }).join('');
      return '<div class="card case' + (c.status === 'active' ? ' active' : '') + '" data-id="' + c.id + '"><div class="dhead"><div class="ctime">' + (c.time || '—') + '</div><div class="grow"><b>' + esc(c.label || 'Без названия') + '</b>' + (c.op ? '<div class="hint" style="margin:0">' + esc(c.op) + '</div>' : '') + '</div>' + (c.status === 'active' ? '<span class="new" style="background:#4ade80">ИДЁТ</span>' : '') + '</div>' +
        '<div class="hint" style="margin:-4px 0 8px">' + ptLine(pt) + (c.gas && c.gas.n2o ? ' · ' + E.AGENTS[c.gas.agent || 'sevo'].short + ' + N₂O ' + c.gas.n2o + ' %' : c.gas ? ' · ' + E.AGENTS[c.gas.agent || 'sevo'].short : '') + '</div>' + rows +
        (c.note ? '<div class="hint">' + esc(c.note) + '</div>' : '') +
        '<div class="row" style="margin-top:10px"><button class="btn pri sm" data-a="start">' + (c.status === 'active' && S.caseId === c.id ? 'Открыть' : 'Начать анестезию') + '</button><button class="btn sm" data-a="edit">Изменить</button><button class="btn sm" data-a="dup">Копия</button><span class="grow"></span><button class="btn sm bad" data-a="del">Удалить</button></div></div>';
    }).join('') : '<div class="card"><div class="empty">На эту дату пациентов нет. Добавьте пациента — возраст, массу, препараты и дозы на индукцию; утром останется нажать «Начать анестезию».</div></div>';
    var arch = CASES.filter(function (c) { return c.status === 'done'; }).sort(function (a, b) { return (b.endedAt || 0) - (a.endedAt || 0); }).slice(0, 40);
    $('#plArch').innerHTML = arch.length ? arch.map(function (c) { return '<li><span class="t">' + (c.date ? c.date.slice(8) + '.' + c.date.slice(5, 7) : '') + ' ' + (c.time || '') + '</span><span class="d" data-open="' + c.id + '"><b>' + esc(c.label || 'Без названия') + '</b>' + (c.op ? ' · ' + esc(c.op) : '') + '<br><span class="hint">' + (c.drugs || []).map(function (pd) { var m = E.modelById(pd.model); return m ? m.ru + (pd.total ? ' ' + fs(+pd.total.toPrecision(3)) + ' ' + m.doseUnit : '') : ''; }).join(', ') + '</span></span><button class="x sumb" data-sum="' + c.id + '" aria-label="Итог">≡</button><button class="x" data-delc="' + c.id + '" aria-label="Удалить">✕</button></li>'; }).join('') : '<li class="empty">Завершённые случаи появятся здесь.</li>';
  }
  $('#plList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]'), card = e.target.closest('.case'); if (!b || !card) return; var c = caseById(card.dataset.id); if (!c) return;
    var a = b.dataset.a;
    if (a === 'start') { if (S.caseId === c.id && c.status === 'active') return showTab('tiva'); startCase(c); }
    else if (a === 'edit') planSheet(c);
    else if (a === 'dup') { var n = JSON.parse(JSON.stringify(c)); n.id = 'c' + Date.now(); n.status = 'plan'; n.label = (c.label || '') + ' (копия)'; delete n.snap; CASES.push(n); saveCases(); renderPlan(); planSheet(n); }
    else if (a === 'del') { if (!b.dataset.arm) { b.dataset.arm = 1; b.textContent = 'Точно?'; setTimeout(function () { if (b.isConnected) { delete b.dataset.arm; b.textContent = 'Удалить'; } }, 2500); return; } CASES = CASES.filter(function (x) { return x !== c; }); if (S.caseId === c.id) S.caseId = null; saveCases(); save(); renderPlan(); }
  });
  $('#plArch').addEventListener('click', function (e) {
    var sm = e.target.closest('[data-sum]'); if (sm) { var cs = caseById(sm.dataset.sum); if (cs && cs.snap) summarySheet(cs.snap, 0); return; }
    var o = e.target.closest('[data-open]'); if (o) { var c = caseById(o.dataset.open); if (c && c.snap) openArchived(c); return; }
    var x = e.target.closest('[data-delc]'); if (!x) return; if (!x.dataset.arm) { x.dataset.arm = 1; x.textContent = '?'; setTimeout(function () { if (x.isConnected) { delete x.dataset.arm; x.textContent = '✕'; } }, 2500); return; }
    CASES = CASES.filter(function (c) { return c.id !== x.dataset.delc; }); if (S.caseId === x.dataset.delc) S.caseId = null; saveCases(); save(); renderPlan();
  });
  $('#plDate').addEventListener('change', function () { if (this.value) { planDate = this.value; renderPlan(); } });
  $('#p-plan').addEventListener('click', function (e) { var b = e.target.closest('[data-dd]'); if (!b) return; var v = b.dataset.dd, d; if (v === 'today') d = new Date(); else if (v === 'tom') d = new Date(Date.now() + 864e5); else { var a = planDate.split('-'); d = new Date(+a[0], +a[1] - 1, +a[2] + (+v)); } planDate = isoDate(d); renderPlan(); });
  $('#plAdd').addEventListener('click', function () { planSheet(null); });
  $('#plExp').addEventListener('click', function () {
    archiveNote = ''; var data = { app: 'TIVA Sim', format: 1, exported: new Date().toISOString(), cases: CASES, defModel: S.defModel };
    var dt = new Date(), name = 'tiva-plan-' + dt.getFullYear() + p2(dt.getMonth() + 1) + p2(dt.getDate()) + '-' + p2(dt.getHours()) + p2(dt.getMinutes()) + '.json';
    var blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    try { var file = new File([blob], name, { type: 'application/json' }); if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: name }).catch(function () {}); return; } } catch (e) {}
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    note('Файл ' + name + ' сохранён');
  });
  var archiveNote = '';
  $('#plImp').addEventListener('click', function () { $('#plFile').value = ''; $('#plFile').click(); });
  $('#plFile').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f) return; var rd = new FileReader();
    rd.onload = function () {
      var data; try { data = JSON.parse(rd.result); } catch (e) { return note('Не удалось прочитать файл'); }
      if (!data || data.app !== 'TIVA Sim' || !Array.isArray(data.cases)) return note('Это не файл TIVA Sim');
      var add = 0, upd = 0;
      data.cases.forEach(function (c) { if (!c || !c.id || !c.patient) return; var ex = caseById(c.id); if (!ex) { CASES.push(c); add++; } else if ((c.updated || c.endedAt || 0) > (ex.updated || ex.endedAt || 0)) { CASES[CASES.indexOf(ex)] = c; upd++; } });
      if (data.defModel) for (var k in data.defModel) if (!S.defModel[k]) S.defModel[k] = data.defModel[k];
      saveCases(); save(); renderPlan(); note('Импорт: добавлено ' + add + ', обновлено ' + upd + (add + upd === 0 ? ' — всё уже было' : ''));
    };
    rd.readAsText(f);
  });

  function planSheet(c0) {
    var prev = CASES.filter(function (c) { return c.drugs && c.drugs.length && c !== c0; }).sort(function (a, b) { return (b.created || 0) - (a.created || 0); })[0];
    var sameDay = CASES.filter(function (c) { return c.date === planDate && c.status !== 'done'; }).map(function (c) { return c.time || ''; }).sort();
    var nextT = '09:00'; if (sameDay.length) { var lt = sameDay[sameDay.length - 1].split(':'), mm = (+lt[0]) * 60 + (+lt[1]) + 90; nextT = p2(Math.floor(mm / 60) % 24) + ':' + p2(mm % 60); }
    var c = c0 ? JSON.parse(JSON.stringify(c0)) : { id: 'c' + Date.now(), created: Date.now(), status: 'plan', date: planDate, time: nextT, label: '', op: '', note: '', patient: { age: 40, weight: 70, height: 170, sex: 'm', cr: 0, renal: 'auto' }, gas: { agent: 'sevo', n2o: 0 }, drugs: [] };
    if (!c0 && prev) { /* по умолчанию — препараты из последнего плана */ c.drugs = JSON.parse(JSON.stringify(prev.drugs)).map(function (pd) { return { model: pd.model, conc: pd.conc, dose: pd.dose, perKg: pd.perKg }; }); c.gas = prev.gas ? JSON.parse(JSON.stringify(prev.gas)) : c.gas; }
    var pt = c.patient, f = function (id, label, val, unit, attrs) { return '<div class="field"><label>' + label + '</label><div class="ui"><input id="' + id + '" value="' + (val == null ? '' : esc(String(val))) + '" ' + (attrs || 'inputmode="decimal"') + '>' + (unit ? '<span class="u">' + unit + '</span>' : '') + '</div></div>'; };
    var sh = openSheet('<h3>' + (c0 ? 'Изменить план' : 'Пациент в план') + '</h3>' +
      '<div class="grid2">' + f('pcD', 'Дата', c.date, '', 'type="date"') + f('pcT', 'Время', c.time, '', 'type="time"') + '</div>' +
      f('pcL', 'Пациент / палата', c.label, '', 'maxlength="40" placeholder="напр. Палата 5, И. И."') + f('pcO', 'Операция', c.op, '', 'maxlength="60" placeholder="напр. Лапароскопическая холецистэктомия"') +
      '<div class="grid2">' + f('pcA', 'Возраст', fs(pt.age), 'лет') + f('pcW', 'Масса', fs(pt.weight), 'кг') + f('pcH', 'Рост', fs(pt.height), 'см') +
      '<div class="field"><label>Пол</label><div class="seg wide" id="pcS"><button data-v="m">Муж</button><button data-v="f">Жен</button></div></div>' +
      f('pcC', 'Креатинин (необязательно)', pt.cr > 0 ? fs(pt.cr) : '', 'мкмоль/л') +
      '<div class="field"><label>Функция почек</label><div class="seg wide" id="pcR"><button data-v="auto">Авто</button><button data-v="mod">Снижена</button><button data-v="sev">Диализ/тяж.</button></div></div></div>' +
      '<div class="field"><label>Масса для доз «на кг»</label><div class="seg wide" id="pcDm"><button data-v="tbw">Факт.</button><button data-v="ibw">Идеальная</button><button data-v="abw">Скорр.</button><button data-v="lbm">Тощая</button></div></div>' +
      '<div class="hint" id="pcInfo" style="margin:-4px 0 10px"></div>' +
      '<div class="field"><label>Ингаляционный анестетик</label><div class="seg wide" id="pcG"><button data-v="none">нет</button><button data-v="sevo">Sevo</button><button data-v="des">Des</button><button data-v="iso">Iso</button></div>' +
      '<div class="seg wide" id="pcN" style="margin-top:6px"><button data-v="0">без N₂O</button><button data-v="50">N₂O 50 %</button><button data-v="65">N₂O 65 %</button></div></div>' +
      '<div class="dlg">Препараты и дозы на индукцию</div><div id="pcDr"></div>' +
      '<div class="row" style="margin:8px 0 12px"><button class="btn sm" id="pcAdd">+ Препарат</button>' + (!c0 && prev ? '<span class="hint" style="margin:0">препараты взяты из прошлого плана</span>' : '') + '</div><div id="pcPick"></div>' +
      f('pcNote', 'Заметка', c.note, '', 'maxlength="120" placeholder="аллергии, особенности"') +
      '<div class="foot"><button class="btn" id="shX">Отмена</button><button class="btn pri" id="shOk">Сохранить</button></div>');
    var paintS = seg('#pcS', pt.sex, function (v) { pt.sex = v; info(); drugs(); });
    seg('#pcDm', pt.dm || 'tbw', function (v) { pt.dm = v; info(); drugs(); });
    seg('#pcR', pt.renal && pt.renal !== 'norm' ? pt.renal : 'auto', function (v) { pt.renal = v; info(); drugs(); });
    seg('#pcG', c.gas ? c.gas.agent : 'none', function (v) { c.gas = v === 'none' ? null : { agent: v, n2o: c.gas ? c.gas.n2o : 0 }; });
    seg('#pcN', c.gas ? c.gas.n2o || 0 : 0, function (v) { if (!c.gas) c.gas = { agent: 'sevo', n2o: 0 }; c.gas.n2o = +v; });
    var rd = function () { pt.age = num($('#pcA', sh).value) || pt.age; pt.weight = num($('#pcW', sh).value) || pt.weight; pt.height = num($('#pcH', sh).value) || pt.height; var cr = num($('#pcC', sh).value); pt.cr = cr > 10 ? cr : 0; };
    var info = function () { var rc = E.renalCat(pt); $('#pcInfo', sh).textContent = 'ИМТ ' + fx(E.bmi(pt), 1) + ' · масса для доз ' + fx(E.doseMass(pt), 0) + ' кг (' + E.DOSEMASS[pt.dm || 'tbw'] + ') · идеальная ' + fx(E.ibw(pt), 0) + ' · тощая ' + fx(E.lbmJanma(pt), 0) + ' кг' + (pt.cr > 0 ? ' · КК ' + fx(E.crcl(pt), 0) + ' мл/мин' : '') + (rc !== 'norm' ? ' · учтено снижение функции почек для миорелаксантов' : '') + (E.bmi(pt) > 35 ? ' · ИМТ > 35: для пропофола и ремифентанила лучше модели Eleveld' : ''); };
    var drugs = function () {
      $('#pcDr', sh).innerHTML = c.drugs.length ? c.drugs.map(function (pd, i) {
        var m = E.modelById(pd.model); if (!m) return '';
        var opts = E.MODELS.filter(function (x) { return x.drug === m.drug; }).map(function (x) { return '<option value="' + x.id + '"' + (x.id === m.id ? ' selected' : '') + '>' + esc(x.label) + (x.isNew ? ' · НОВАЯ' : '') + '</option>'; }).join('');
        var dose = planDose(pd, pt), pk = planPeak(pd, pt);
        return '<div class="pdrug g' + m.grp + '" data-i="' + i + '"><i></i><div class="grow"><div class="row" style="gap:6px"><b>' + m.ru + '</b><select class="msel" data-f="model">' + opts + '</select><button class="x" data-f="del" aria-label="Убрать">✕</button></div>' +
          '<div class="row" style="gap:6px;margin-top:6px"><div class="ui" style="flex:1 1 90px;min-height:40px"><input data-f="dose" inputmode="decimal" placeholder="доза" value="' + (pd.dose > 0 ? fs(pd.dose) : '') + '"></div>' +
          '<div class="seg"><button data-f="kg" class="' + (pd.perKg ? 'active' : '') + '">' + m.doseUnit + '/кг</button><button data-f="abs" class="' + (!pd.perKg ? 'active' : '') + '">' + m.doseUnit + '</button></div></div>' +
          '<div class="hint" style="margin-top:4px">' + (dose > 0 ? '= ' + fs(+dose.toPrecision(3)) + ' ' + m.doseUnit + ' · ' + fa(dose / (pd.conc || m.syr)) + ' мл (' + fs(pd.conc || m.syr) + ' ' + m.doseUnit + '/мл)' + (pk ? ' · пик ' + (pk.ce ? 'Ce ' : 'Cp ') + fa(pk.v) + ' ' + pk.unit : '') : 'без плановой дозы') + '</div></div></div>';
      }).join('') : '<div class="hint">Препараты не добавлены.</div>';
    };
    $('#pcDr', sh).addEventListener('input', function (e) { var row = e.target.closest('[data-i]'); if (!row || e.target.dataset.f !== 'dose') return; var pd = c.drugs[+row.dataset.i], v = num(e.target.value); pd.dose = v > 0 ? v : 0; var hint = row.querySelector('.hint:last-child'); var m = E.modelById(pd.model), dose = planDose(pd, pt), pk = planPeak(pd, pt); hint.textContent = dose > 0 ? '= ' + fs(+dose.toPrecision(3)) + ' ' + m.doseUnit + ' · ' + fa(dose / (pd.conc || m.syr)) + ' мл' + (pk ? ' · пик ' + (pk.ce ? 'Ce ' : 'Cp ') + fa(pk.v) + ' ' + pk.unit : '') : 'без плановой дозы'; });
    $('#pcDr', sh).addEventListener('change', function (e) { var row = e.target.closest('[data-i]'); if (!row || e.target.dataset.f !== 'model') return; c.drugs[+row.dataset.i].model = e.target.value; drugs(); });
    $('#pcDr', sh).addEventListener('click', function (e) {
      var b = e.target.closest('[data-f]'), row = e.target.closest('[data-i]'); if (!b || !row || b.tagName === 'INPUT' || b.tagName === 'SELECT') return; var pd = c.drugs[+row.dataset.i];
      if (b.dataset.f === 'del') c.drugs.splice(+row.dataset.i, 1); else if (b.dataset.f === 'kg' && !pd.perKg) { if (pd.dose > 0) pd.dose = +(pd.dose / E.doseMass(pt)).toPrecision(3); pd.perKg = true; } else if (b.dataset.f === 'abs' && pd.perKg) { if (pd.dose > 0) pd.dose = +(pd.dose * E.doseMass(pt)).toPrecision(3); pd.perKg = false; }
      drugs();
    });
    $('#pcAdd', sh).addEventListener('click', function () {
      var html = '', seen = {}; E.GROUPS.forEach(function (gn, gi) { var items = E.MODELS.filter(function (m) { if (m.grp !== gi || seen[m.drug]) return false; seen[m.drug] = 1; return true; }); if (items.length) html += '<div class="dlg">' + gn + '</div><div class="dl">' + items.map(function (m) { return '<button class="btn g' + gi + '" data-pm="' + m.id + '">' + m.ru + '</button>'; }).join('') + '</div>'; });
      var box = $('#pcPick', sh); box.innerHTML = box.innerHTML ? '' : html;
    });
    $('#pcPick', sh).addEventListener('click', function (e) { var b = e.target.closest('[data-pm]'); if (!b) return; var m = E.modelById(b.dataset.pm); m = E.modelById(S.defModel[m.drug]) || m; c.drugs.push({ model: m.id, conc: m.syr, dose: 0, perKg: true }); $('#pcPick', sh).innerHTML = ''; drugs(); });
    ['pcA', 'pcW', 'pcH', 'pcC'].forEach(function (id) { $('#' + id, sh).addEventListener('input', function () { rd(); info(); drugs(); }); });
    $('#shX', sh).addEventListener('click', closeSheet);
    $('#shOk', sh).addEventListener('click', function () {
      rd(); if (!(pt.age > 0 && pt.weight > 1 && pt.height > 30)) return note('Проверьте возраст, массу и рост');
      c.updated = Date.now(); c.date = $('#pcD', sh).value || planDate; c.time = $('#pcT', sh).value || ''; c.label = $('#pcL', sh).value.trim(); c.op = $('#pcO', sh).value.trim(); c.note = $('#pcNote', sh).value.trim();
      var i0 = -1; CASES.forEach(function (x, i) { if (x.id === c.id) i0 = i; }); if (i0 >= 0) CASES[i0] = c; else CASES.push(c);
      if (S.caseId === c.id && !hasContent()) { S.patient = JSON.parse(JSON.stringify(pt)); S.caseLabel = c.label; S.caseOp = c.op; for (var k in R) R[k].dirty = true; save(); paintPatient(); }
      planDate = c.date; saveCases(); closeSheet(); renderPlan(); note('План сохранён: ' + (c.label || 'пациент') + ', ' + dateRu(c.date) + (c.time ? ' ' + c.time : ''));
    });
    info(); drugs();
  }

  /* ---------- вкладки, цикл ---------- */
  function renderAll() { E.setTemp(S.patient); var t = now(); $('#tClock').textContent = hms(t); if (tab === 'tiva') { updateDrugs(); drawTiva(t); drawFx(t); drawWake(t); renderLog(); } else if (tab === 'gas') gasDraw(); }
  function showTab(t) { tab = t; $$('.nav button').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === t); }); $$('.panel').forEach(function (p) { p.classList.toggle('active', p.id === 'p-' + t); }); window.scrollTo(0, 0); if (t === 'gas') gasPaint(); else if (t === 'plan') renderPlan(); else renderAll(); }
  $$('.nav button').forEach(function (b) { b.addEventListener('click', function () { showTab(b.dataset.tab); }); });
  var lastDraw = 0;
  setInterval(function () {
    var t = now(); $('#tClock').textContent = hms(t); var cs = clockSub(); if ($('#tSub').textContent !== cs) $('#tSub').textContent = cs;
    if ((S.clock.run || real()) && Date.now() - lastDraw > (S.clock.speed > 1 ? 200 : 900)) { lastDraw = Date.now(); if (tab === 'tiva') { updateDrugs(); drawTiva(t); drawFx(t); drawWake(t); } else if (tab === 'gas') gasDraw(); }
  }, 100);
  setInterval(function () { if (S.clock.run && !real()) { rebase(); save(); if (tab === 'tiva') renderLog(); } }, 15000);
  window.addEventListener('resize', renderAll);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) renderAll(); });
  (function models() {
    var by = {}, order = [];
    E.MODELS.forEach(function (m) { if (!by[m.ru]) { by[m.ru] = []; order.push(m.ru); } by[m.ru].push(esc(m.label) + (m.isNew ? ' <span class="new">НОВАЯ</span>' : '')); });
    $('#mTable').innerHTML = order.map(function (n) { return '<tr><td>' + n + '</td><td>' + by[n].join(', ') + '</td></tr>'; }).join('');
  })();
  var w = S.patient.weight; if (!S.gas.events.length && S.gas.cur.vt === 490 && w !== 70) { S.gas.cur.vt = Math.round(w * 7 / 10) * 10; S.gas.cur.mv = +(S.gas.cur.vt * 12 / 1000).toFixed(1); }
  paintPatient(); paintClock(); paintSound(); gasPaint(); renderStruct(); renderPlan();
  $('#tPlan').addEventListener('click', function () { showTab('plan'); });
  var boot = $('#bootStatus'), recoverActions = $('#recoverActions'), recoverMessage = $('#recoverMessage');
  boot.textContent = recovery ? 'Сохранённый сеанс не удалось открыть. Исходная запись не изменена. Сейчас открыт временный режим: новые записи не сохраняются.' : '';
  boot.hidden = !recovery;
  recoverActions.hidden = !recovery || unreadSession === null;
  var recoveryCopy = null;
  function verifyOriginal() {
    if (localStorage.getItem(KEY) !== unreadSession) throw Error('changed');
  }
  function keepUnreadSession() {
    verifyOriginal();
    if (recoveryCopy !== null && localStorage.getItem(recoveryCopy) === unreadSession) return;
    var name = KEY + ':recovery:' + Date.now(), key = name, n = 0;
    while (localStorage.getItem(key) !== null) key = name + ':' + (++n);
    localStorage.setItem(key, unreadSession);
    if (localStorage.getItem(key) !== unreadSession) throw Error('copy');
    recoveryCopy = key;
  }
  function recoveryError(e) {
    recoverMessage.textContent = e.message === 'changed' ?
      'Запись изменилась в другом окне. Обновите приложение; текущая запись не заменена.' :
      'Не удалось надёжно сохранить данные. Временный режим остаётся включён.';
  }
  $('#recoverCopy').addEventListener('click', function () {
    try { keepUnreadSession(); recoverMessage.textContent = 'Копия сохранена локально на этом устройстве. Текущая запись не изменена.'; }
    catch (e) { recoveryError(e); }
  });
  $('#recoverReset').addEventListener('click', function () {
    if (!window.confirm('Начать новый пустой сеанс? Исходная запись будет сохранена отдельной копией на этом устройстве. Архив и планы останутся без изменений.')) return;
    function replace() {
      if (!recovery || unreadSession === null) return;
      try {
        keepUnreadSession();
        var next = JSON.stringify(def());
        verifyOriginal();
        localStorage.setItem(KEY, next);
        if (localStorage.getItem(KEY) !== next) throw Error('write');
        location.reload();
      } catch (e) { recoveryError(e); }
    }
    if (navigator.locks && navigator.locks.request) navigator.locks.request(KEY + ':recovery', replace).catch(recoveryError);
    else replace();
  });
  self.__tiva = { S: S, G: G, now: now, refresh: renderAll };
})();
