import { createBackend, ALLOWED_DOMAIN } from './backend.js?v=202612091426';

/* ========== utilidades ========== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (x) => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const strip = (h) => String(h || '').replace(/<[^>]+>/g, '');
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const ic = (n) => `<svg class="ico" aria-hidden="true"><use href="#ic-${n}"/></svg>`;
const PAT = '<svg class="pat" aria-hidden="true"><rect width="100%" height="100%" fill="url(#rp-pat)"/></svg>';
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const DAY = 86400000;
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (ts) => new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
const mins = (n) => n >= 60 ? `${Math.floor(n / 60)} h ${n % 60 ? (n % 60) + ' min' : ''}`.trim() : `${n} min`;

/* ========== estado ========== */
export const S = { backend: null, user: null, isAdmin: false, config: null, content: null, progress: {}, saveTimer: null, model: null, role: null, roleAt: 0 };

function saveProgress(patch) {
  Object.assign(S.progress, patch);
  lsSet('rendape-progress-cache-' + (S.user?.uid || 'anon'), S.progress);
  clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(async () => {
    if (!S.user) return;
    try { await S.backend.saveProgress(S.user.uid, S.progress); const p = S.progress; await S.backend.saveSummary(S.user.uid, summarize(), { done: p.done || {}, quizBest: p.quizBest || {}, finals: p.finals || {}, lastStep: p.lastStep || null, certName: p.certName || '' }); }
    catch (e) { console.warn('Falha ao salvar progresso', e); }
  }, 600);
}
function touchDay() { const d = { ...(S.progress.days || {}) }; if (!d[today()]) { d[today()] = 1; saveProgress({ days: d }); } }

/* ========== modelo derivado do conteúdo ========== */
// Trilhas que a pessoa vê: o núcleo (core) e a trilha do papel. Admin e "ambos" veem todas.
export function visibleTracks(role, isAdmin) {
  if (isAdmin || role === 'ambos') return new Set(['core', 'sdr', 'closer']);
  if (role === 'sdr' || role === 'closer') return new Set(['core', role]);
  return new Set(['core']);
}
const trackOf = (st) => st.track || 'core';
const passPct = (st) => st.passPct || 80;
const dueFromMs = (st) => { const d = st.dueFrom ? Date.parse(st.dueFrom) : NaN; return isNaN(d) ? 0 : d; };
function buildModel() {
  const c = S.content; const quizzesBySection = {}; (c.quizzes || []).forEach(q => { quizzesBySection[q.sectionId] = q; });
  // Passo compartilhado: a entrada { id, order, ref } copia o passo de origem (de qualquer etapa) com o id da origem.
  const origin = {}; c.stages.forEach(st => st.sections.forEach(sec => sec.lessons.forEach(l => { if (!l.ref && !origin[l.id]) origin[l.id] = l; })));
  const resolve = (l) => { if (!l.ref) return [l]; const o = origin[l.ref]; if (!o) { console.warn('Passo compartilhado sem origem: ' + l.ref); return []; } return [{ ...o, order: l.order }]; };
  const tracks = visibleTracks(S.role, S.isAdmin);
  const stages = c.stages.filter(st => tracks.has(trackOf(st))).sort((a, b) => a.order - b.order).map((st, i) => {
    const sections = st.sections.slice().sort((a, b) => a.order - b.order).map((sec, j) => {
      const steps = sec.lessons.flatMap(resolve).sort((a, b) => a.order - b.order).map(l => ({ ...l, minutes: l.minutes || Math.max(1, Math.round(strip(l.html).split(/\s+/).length / 170)), type: 'step', stageId: st.id, secId: sec.id }));
      const quiz = quizzesBySection[sec.id] && quizzesBySection[sec.id].questions.length ? quizzesBySection[sec.id] : null;
      const items = steps.slice(); if (quiz) items.push({ id: quiz.id, type: 'quiz', title: 'Teste do módulo', minutes: Math.max(2, quiz.questions.length), stageId: st.id, secId: sec.id, quiz });
      return { ...sec, idx: j, steps, quiz, items, plainTitle: strip(sec.title), stageId: st.id };
    });
    const hasFinal = sections.some(s => s.finalId);
    const items = sections.flatMap(s => s.items); if (hasFinal) items.push({ id: 'final-' + st.id, type: 'final', title: 'Prova final', minutes: 10, stageId: st.id });
    return { ...st, idx: i, n: i + 1, sections, hasFinal, items, steps: sections.flatMap(s => s.steps), minutes: items.reduce((a, x) => a + x.minutes, 0) };
  });
  const byId = {}; const put = (x) => { if (!byId[x.id]) byId[x.id] = x; }; // passo compartilhado: vale a primeira ocorrência
  stages.forEach(st => { put(st); st.sections.forEach(put); st.items.forEach(put); });
  S.model = { stages, byId };
}
const M = () => S.model;
const stageOfItem = (it) => M().byId[it.stageId];
const secOfItem = (it) => M().byId[it.secId];
const quizPassed = (quiz) => quiz ? ((S.progress.quizBest || {})[quiz.id] || 0) >= Math.ceil(quiz.questions.length * 0.8) : true;
const stepDone = (id) => !!(S.progress.done || {})[id];
const itemDone = (it) => it.type === 'step' ? stepDone(it.id) : it.type === 'quiz' ? quizPassed(it.quiz) : !!(S.progress.finals || {})[it.stageId]?.passed;
const secDone = (sec) => sec.items.every(itemDone);
// Etapas que a prova desta etapa libera (requiresFinal), não a próxima pela ordem.
const unlockedBy = (st) => M().stages.filter(x => x.requiresFinal === st.id);
const stagesTxt = (l) => l.length === 1 ? `a Etapa ${l[0].n}` : `as Etapas ${l.map(x => x.n).join(' e ')}`;
const needFinalBody = (st) => { const u = unlockedBy(st); return `Falta um passo: <b>a prova final da Etapa ${st.n}</b>. São 10 perguntas sorteadas e a nota mínima é ${passPct(st)}%.${u.length ? ` Só depois dela ${stagesTxt(u)} ${u.length === 1 ? 'é liberada' : 'são liberadas'}.` : ''}`; };
// Sem papel definido e com trilhas no conteúdo: a trilha aparece quando o admin definir o papel.
const ROLE_NOTE = 'Sua trilha aparece quando o seu papel for definido no painel.';
const hasTracks = () => S.content.stages.some(st => trackOf(st) !== 'core');
// Etapas antigas (fora do conteúdo) com prova aprovada: o certificado continua disponível.
function legacyCerts() {
  const leg = S.content.legacyStages || {}; const fins = S.progress.finals || {}; const cur = new Set(S.content.stages.map(st => st.id));
  return Object.keys(leg).filter(id => fins[id]?.passed && !cur.has(id)).map(id => ({ id, title: leg[id], ...fins[id] }));
}
// Travas. Tudo libera quando o admin marca "Liberar tudo" para a pessoa.
function stageLockReason(stage) {
  if (S.unlockAll || !stage?.requiresFinal) return '';
  if ((S.progress.finals || {})[stage.requiresFinal]?.passed) return '';
  const req = M().byId[stage.requiresFinal];
  if (req) return `Conclua a prova final da Etapa ${req.n} para liberar`;
  // A etapa exigida existe no conteúdo mas a pessoa não a vê (trilha de outro papel): continua travada.
  const hid = S.content.stages.find(x => x.id === stage.requiresFinal);
  return hid ? `Conclua a prova final de ${hid.short || hid.title} para liberar` : '';
}
function secLockReason(sec) {
  if (S.unlockAll) return '';
  const stage = M().byId[sec.stageId]; if (!stage) return '';
  const sl = stageLockReason(stage); if (sl) return sl;
  const need = (sec.requires || []).map(id => M().byId[id]).filter(x => x && x.items && !secDone(x));
  if (need.length) return `Conclua o módulo ${need[0].idx + 1} (${need[0].plainTitle}) para liberar`;
  if (stage.ordered && sec.idx > 0 && !secDone(stage.sections[sec.idx - 1])) return `Conclua o módulo ${sec.idx} para liberar`;
  return '';
}
const secLocked = (sec) => !!secLockReason(sec);
function finalLockReason(stage) {
  if (S.unlockAll) return '';
  const sl = stageLockReason(stage); if (sl) return sl;
  if (stage.ordered && !stage.sections.every(secDone)) return 'Conclua todos os módulos para liberar';
  return '';
}
const finalLocked = (stage) => !!finalLockReason(stage);
function stageStats(stage) {
  const total = stage.items.length; const done = stage.items.filter(itemDone).length;
  const left = stage.items.filter(it => !itemDone(it)).reduce((a, x) => a + x.minutes, 0);
  // Trilha: o prazo conta a partir do dia em que o papel foi definido, se o primeiro acesso foi antes.
  // dueFrom (data AAAA-MM-DD na etapa): o prazo não conta antes dela (etapa que mudou e manteve o id).
  const assigned = (S.progress.assignedAt || {})[stage.id];
  const start = assigned && Math.max(assigned, trackOf(stage) !== 'core' ? S.roleAt || 0 : 0, dueFromMs(stage));
  const due = start && stage.dueDays ? start + stage.dueDays * DAY : null;
  const complete = done === total; const overdue = !!(due && !complete && Date.now() > due);
  return { total, done, pct: Math.round(100 * done / Math.max(1, total)), left, due, overdue, complete, daysLeft: due ? Math.ceil((due - Date.now()) / DAY) : null };
}
function nextItem(stage) { return stage.items.find(it => !itemDone(it) && !(it.type === 'final' ? finalLocked(stage) : secLocked(secOfItem(it)))) || null; }
function summarize() {
  const p = S.progress; const m = M(); const steps = m.stages.flatMap(s => s.steps);
  const quizzes = Object.values(p.quizBest || {}); const finals = p.finals || {};
  const stagesSum = {}; m.stages.forEach(st => { const s = stageStats(st); stagesSum[st.id] = { pct: s.pct, complete: s.complete, overdue: s.overdue, due: s.due }; });
  return { lessonsDone: steps.filter(s => stepDone(s.id)).length, lessonsTotal: steps.length, quizzesDone: quizzes.length,
    quizAvg: quizzes.length ? Math.round(100 * quizzes.reduce((a, b) => a + b, 0) / (quizzes.length * 5)) : null,
    finalsPassed: m.stages.filter(st => finals[st.id]?.passed).length, finals, stages: stagesSum, certName: p.certName || '', lastLesson: p.lastStep || null,
    train: p.trainBest || {}, minutes: steps.filter(s => stepDone(s.id)).reduce((a, s) => a + s.minutes, 0), days: Object.keys(p.days || {}).length, updatedAt: new Date().toISOString() };
}

/* Quem começou pela versão de validação (login pelo nome) e depois entra logado no Claude traz o
   progresso feito neste navegador: passos, testes, provas e prazos. Junta, nunca apaga, e só uma vez. */
function mergeProgress(a, b) {
  const out = { ...a };
  out.done = { ...(b.done || {}), ...(a.done || {}) };
  const qb = { ...(a.quizBest || {}) }; for (const [k, v] of Object.entries(b.quizBest || {})) qb[k] = Math.max(qb[k] || 0, v); out.quizBest = qb;
  const fi = { ...(a.finals || {}) }; for (const [k, v] of Object.entries(b.finals || {})) { const c = fi[k]; if (!c || (v.right || 0) > (c.right || 0) || (v.passed && !c.passed)) fi[k] = v; } out.finals = fi;
  const as = { ...(b.assignedAt || {}) }; for (const [k, v] of Object.entries(a.assignedAt || {})) as[k] = Math.min(as[k] || v, v); out.assignedAt = as;
  out.days = { ...(b.days || {}), ...(a.days || {}) };
  if (!out.certName && b.certName) out.certName = b.certName;
  if (!out.lastStep || (b.lastStep && (b.lastStep.at || 0) > (out.lastStep.at || 0))) out.lastStep = b.lastStep || out.lastStep || null;
  return out;
}
function importDemoProgress(uid) {
  const flag = 'rendape-demo-imported-' + uid;
  try {
    if (localStorage.getItem(flag)) return;
    const keys = Object.keys(localStorage).filter(k => k.startsWith('rendape-mock-progress-'));
    let n = 0;
    for (const k of keys) { const p = JSON.parse(localStorage.getItem(k) || 'null'); if (p && (Object.keys(p.done || {}).length || Object.keys(p.quizBest || {}).length || Object.keys(p.finals || {}).length)) { S.progress = mergeProgress(S.progress, p); n++; } }
    localStorage.setItem(flag, new Date().toISOString());
    if (n) saveProgress({});
  } catch (e) { console.warn('Não foi possível trazer o progresso da versão de validação', e); }
}

/* ========== boot ========== */
async function boot() {
  document.documentElement.setAttribute('data-theme', lsGet('rendape-theme', 'dark') === 'light' ? 'light' : 'dark');
  $('#sprite').innerHTML = await (await fetch('partials-sprite.svg', { cache: 'no-cache' })).text();
  S.backend = await createBackend();
  const loginView = $('#loginView'), appView = $('#appView'), adminView = $('#adminView');
  const blocked = () => { loginView.hidden = false; appView.hidden = true; adminView.hidden = true; $('#demoBox').hidden = true; $('#loginBtn').hidden = true; const m = $('#loginMsg'); m.hidden = false; m.textContent = 'Abra este link logado no Claude da Rendapê.'; };
  if (S.backend.kind === 'blocked') { blocked(); return; }
  const demo = S.backend.kind === 'mock'; $('#demoBox').hidden = !demo;
  if (demo) { $('#loginBtn').innerHTML = 'Entrar na versão de validação'; $('#demoName').value = lsGet('rendape-demo-name', ''); $('#demoName').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#loginBtn').click(); }); }
  $('#loginBtn').addEventListener('click', async () => { const msg = $('#loginMsg'); msg.hidden = true;
    try {
      if (demo) { const name = $('#demoName').value.trim(); if (!name) { $('#demoName').focus(); return; } lsSet('rendape-demo-name', name); S.demoAdmin = $('#demoAdmin').checked; await S.backend.signIn({ name, email: S.demoAdmin ? (window.DEFAULT_ADMINS || [])[0] : '' }); }
      else await S.backend.signIn();
    } catch (e) { msg.hidden = false; msg.textContent = 'Não foi possível entrar. ' + (e?.message || ''); } });
  S.backend.onAuth(async (user, reason) => {
    if (!user) {
      loginView.hidden = false; appView.hidden = true; adminView.hidden = true;
      if (reason === 'domain') { const m = $('#loginMsg'); m.hidden = false; m.textContent = 'Só e-mails @' + ALLOWED_DOMAIN + ' podem entrar. Saia da conta Google atual e tente com o e-mail da Rendapê.'; }
      if (reason === 'noidentity') blocked();
      return;
    }
    S.user = user; loginView.hidden = true;
    await S.backend.touchUser(user);
    S.config = (await S.backend.getConfig()) || {};
    const seedAdmins = (window.DEFAULT_ADMINS || []).map(e => e.toLowerCase());
    if (!(S.config.admins || []).length && seedAdmins.includes(user.email)) {
      S.config = { ...S.config, admins: seedAdmins, domain: ALLOWED_DOMAIN };
      try { await S.backend.saveConfig(S.config); } catch (e) { console.warn('Não foi possível gravar a lista inicial de admins', e); }
    }
    const admins = (S.config.admins || []).map(e => e.toLowerCase());
    S.isEditor = await S.backend.isEditor();
    S.isAdmin = S.isEditor || admins.includes(user.email) || (S.backend.kind === 'mock' && admins.length === 0 && !seedAdmins.length);
    // Conteúdo: o editado no admin, a menos que o conteúdo padrão (seed.json) seja mais novo.
    let content = null; try { content = await S.backend.getContent(); } catch (e) { console.warn('Conteúdo salvo indisponível', e); }
    const seed = await (await fetch('seed.json', { cache: 'no-store' })).json();
    if (!content || (seed.seedVersion && (content.seedVersion || '') < seed.seedVersion)) { content = seed; if (S.backend.kind === 'mock') await S.backend.saveContent(content); }
    // Liberações e papel dados pelo admin (passos, testes, "Liberar tudo", papel). O papel define as trilhas do modelo.
    let g = {}; try { g = await S.backend.getGrant(user.uid) || {}; } catch (e) { console.warn('Liberações indisponíveis', e); }
    // Acesso livre: "Liberar tudo" da pessoa ou o e-mail na lista de acesso livre das Configurações (vale já no primeiro login).
    const freeList = (S.config.unlockEmails || []).map(e => String(e).toLowerCase());
    S.unlockAll = !!g.unlockAll || freeList.includes((user.email || '').toLowerCase()); S.role = ['sdr', 'closer', 'ambos'].includes(g.role) ? g.role : null; S.roleAt = +g.roleAt || 0;
    S.content = content; buildModel();
    S.progress = Object.assign({}, S.backend.kind === 'claude' ? {} : lsGet('rendape-progress-cache-' + user.uid, {}), await S.backend.getProgress(user.uid));
    if (S.backend.kind === 'claude') importDemoProgress(user.uid);
    if (g.done) S.progress.done = { ...g.done, ...(S.progress.done || {}) };
    if (g.quizBest) { const qb = { ...(S.progress.quizBest || {}) }; for (const [k, v] of Object.entries(g.quizBest)) qb[k] = Math.max(qb[k] || 0, v); S.progress.quizBest = qb; }
    const as = { ...(S.progress.assignedAt || {}) }; let ch = false; M().stages.forEach(st => { if (!as[st.id]) { as[st.id] = Date.now(); ch = true; } }); if (ch) saveProgress({ assignedAt: as });
    touchDay();
    initShell();
    if (!location.hash.startsWith('#admin')) appView.hidden = false;
    route();
    window.addEventListener('hashchange', route);
  });
}

/* ========== casca ========== */
function initShell() {
  const u = S.user;
  $('#meName').textContent = u.name || u.email; $('#meMail').textContent = u.email;
  const av = $('#meAvatar'); av.textContent = (u.name || u.email).trim().charAt(0).toUpperCase(); if (u.photo) { av.style.backgroundImage = `url(${u.photo})`; av.textContent = ''; }
  $('#adminLink').hidden = !S.isAdmin; $('#adminLink2').hidden = !S.isAdmin;
  const btn = $('#meBtn'), menu = $('#meMenu');
  btn.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); };
  document.addEventListener('click', () => { menu.hidden = true; });
  if (S.backend.signOut) $('#logoutBtn').onclick = () => S.backend.signOut(); else $('#logoutBtn').hidden = true;
  const root = document.documentElement, tb = $('#themeBtn');
  const applyTheme = (t) => { root.setAttribute('data-theme', t); $('.ticon', tb).innerHTML = ic(t === 'dark' ? 'sun' : 'moon'); $$('.logo-dark').forEach(i => i.hidden = t !== 'dark'); $$('.logo-light').forEach(i => i.hidden = t === 'dark'); };
  applyTheme(root.getAttribute('data-theme'));
  tb.onclick = () => { const t = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'; applyTheme(t); lsSet('rendape-theme', t); };
  initSearch(); initFlashcards(); initDeck();
  const closeCert = () => { $('#certOv').style.display = ''; document.body.classList.remove('certopen', 'print-cert'); };
  $('#closeCert').onclick = closeCert;
  $('#certHome').onclick = () => { closeCert(); go('#/'); window.scrollTo(0, 0); };
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input,textarea,[contenteditable]')) return;
    if (document.body.classList.contains('present') || document.body.classList.contains('cards') || !$('#searchOv').hidden) return;
    if (S.view?.kind === 'step') { if (e.key === 'ArrowRight') $('#stepNext')?.click(); if (e.key === 'ArrowLeft') $('#stepPrev')?.click(); }
  });
}

/* ========== rotas ========== */
function route() {
  const h = location.hash || '#/';
  const appView = $('#appView'), adminView = $('#adminView');
  if (h === '#admin' || h.startsWith('#admin/')) {
    if (!S.isAdmin) { location.hash = '#/'; return; }
    appView.hidden = true; adminView.hidden = false;
    import('./admin.js?v=202612091426').then(m => m.renderAdmin(S, { onContentSaved: (c) => { S.content = c; buildModel(); S.resetSearch?.(); } }));
    return;
  }
  adminView.hidden = true; appView.hidden = false;
  const parts = h.replace(/^#\/?/, '').split('/').filter(Boolean);
  const view = $('#view'); window.scrollTo(0, 0);
  $$('.hnav a').forEach(a => a.classList.toggle('on', a.dataset.nav === (parts[0] === 'consulta' ? 'consulta' : (parts.length ? '' : 'home'))));
  if (!parts.length) return renderHome(view);
  // #/passo/<id>/<etapa>: a ocorrência do passo compartilhado dentro daquela etapa.
  const b = parts[0] === 'passo' && parts[2] ? itemIn(parts[2], parts[1]) || M().byId[parts[1]] : M().byId[parts[1]];
  if (parts[0] === 'etapa' && b && b.sections) return renderStage(view, b);
  if (parts[0] === 'passo' && b?.type === 'step') return renderStep(view, b);
  if (parts[0] === 'teste' && b?.type === 'quiz') return renderQuiz(view, b);
  if (parts[0] === 'prova' && b && b.sections) return renderFinal(view, b);
  if (parts[0] === 'consulta') return renderConsulta(view, parts[1]);
  return renderHome(view);
}
const go = (h) => { location.hash = h; };
// Passo compartilhado: a ocorrência que não é a primeira leva a etapa no endereço.
const itemIn = (stageId, id) => M().byId[stageId]?.items?.find(x => x.id === id) || null;
const hrefOf = (it) => it.type === 'step' ? `#/passo/${it.id}${M().byId[it.id] !== it ? '/' + it.stageId : ''}` : it.type === 'quiz' ? `#/teste/${it.id}` : `#/prova/${it.stageId}`;

/* ========== Início ========== */
function renderHome(view) {
  S.view = { kind: 'home' };
  const m = M(); const first = (S.user.name || '').split(' ')[0] || 'colega';
  const ls = S.progress.lastStep; const last = ls ? (itemIn(ls.stage, ls.id) || m.byId[ls.id] || null) : null;
  const todo = m.stages.filter(st => !stageStats(st).complete).sort((a, b) => (stageStats(b).overdue ? 1 : 0) - (stageStats(a).overdue ? 1 : 0) || a.order - b.order);
  const doneSt = m.stages.filter(st => stageStats(st).complete);
  const sum = summarize();
  const totalItems = m.stages.reduce((a, st) => a + st.items.length, 0), doneItems = m.stages.reduce((a, st) => a + stageStats(st).done, 0);
  const pct = Math.round(100 * doneItems / Math.max(1, totalItems));
  const streak = calcStreak(); const legacy = legacyCerts();
  let cont = '';
  if (last && !stageStats(stageOfItem(last)).complete) { const st = stageOfItem(last); const next = itemDone(last) ? (nextItem(st) || last) : last; const sec = secOfItem(next);
    cont = `<a class="cont" href="${hrefOf(next)}"><div><span class="eyebrow">Continuar de onde parei</span><h2>${esc(next.type === 'step' ? next.title : next.title + ' · ' + (sec?.plainTitle || st.title))}</h2><p class="muted">Etapa ${st.n} · ${esc(sec?.plainTitle || st.title)} · ${mins(next.minutes)}</p></div><span class="btn primary">Continuar ${ic('arrow')}</span></a>`; }
  else if (todo.length) { const st = todo[0]; const nx = nextItem(st);
    cont = `<a class="cont" href="${nx ? hrefOf(nx) : '#/etapa/' + st.id}"><div><span class="eyebrow">Comece por aqui</span><h2>${esc(st.title)}</h2><p class="muted">Etapa ${st.n} · ${st.steps.length} passos · ${mins(st.minutes)}</p></div><span class="btn primary">Começar ${ic('arrow')}</span></a>`; }
  view.innerHTML = `
  <section class="hello"><p class="eyebrow">Treinamento comercial</p><h1>Olá, <b>${esc(first)}</b></h1><p class="lede muted">${pct === 100 ? 'Você concluiu todo o treinamento. Use a área de consulta sempre que precisar.' : pct ? `Você já concluiu ${pct}% do treinamento. Siga de onde parou.` : 'Bem-vindo. O treinamento tem ' + m.stages.length + ' etapas. Comece pela primeira.'}</p></section>
  <div class="home">
    <div class="hmain">
      ${!S.role && !S.isAdmin && hasTracks() ? `<div class="lockbar">${ic('layers')} <span>${ROLE_NOTE}</span></div>` : ''}
      ${cont}
      <section class="hsec"><h3>A fazer <span class="n">${todo.length}</span></h3><div class="cards">${todo.map(st => stageCard(st)).join('') || '<p class="muted">Nada pendente.</p>'}</div></section>
      <section class="hsec"><h3>Concluído <span class="n">${doneSt.length}</span></h3><div class="cards">${doneSt.map(st => stageCard(st)).join('') || '<p class="muted sm">As etapas concluídas aparecem aqui, com o certificado.</p>'}</div></section>
      ${legacy.length ? `<section class="hsec"><h3>Certificados anteriores <span class="n">${legacy.length}</span></h3><div class="cards">${legacy.map(x => `<div class="scard done"><div class="in"><span class="eyebrow">Etapa anterior</span><h4>${esc(x.title)}</h4><p>Aprovado com ${x.right} de ${x.total}</p><button class="btn" type="button" data-lcert="${esc(x.id)}">Ver certificado</button></div></div>`).join('')}</div></section>` : ''}
      <section class="hsec"><h3>Consulta</h3><div class="cards ref">${refCards()}</div></section>
    </div>
    <aside class="hside">
      <div class="pbox"><span class="k">Seu progresso</span>
        <div class="rings">
          <div class="ring" style="--p:${pct}"><b>${pct}%</b><span>concluído</span></div>
          <div class="ring alt" style="--p:${sum.quizAvg ?? 0}"><b>${sum.quizAvg != null ? sum.quizAvg + '%' : '—'}</b><span>nos testes</span></div>
        </div>
        <dl class="pkv"><div><dt>Passos concluídos</dt><dd>${sum.lessonsDone} de ${sum.lessonsTotal}</dd></div><div><dt>Provas aprovadas</dt><dd>${sum.finalsPassed} de ${m.stages.filter(s => s.hasFinal).length}</dd></div><div><dt>Tempo estudado</dt><dd>${mins(sum.minutes)}</dd></div><div><dt>Dias seguidos</dt><dd>${streak} ${streak === 1 ? 'dia' : 'dias'}</dd></div></dl>
      </div>
      ${todo.some(st => stageStats(st).due) ? `<div class="pbox"><span class="k">Prazos</span><ul class="due">${todo.filter(st => stageStats(st).due).map(st => { const s = stageStats(st); return `<li class="${s.overdue ? 'late' : ''}"><span>Etapa ${st.n}</span><b>${s.overdue ? 'atrasada ' + Math.abs(s.daysLeft) + 'd' : s.daysLeft === 0 ? 'vence hoje' : 'até ' + fmtDate(s.due)}</b></li>`; }).join('')}</ul></div>` : ''}
    </aside>
  </div>`;
  $$('[data-lcert]', view).forEach(b => b.onclick = () => { const x = legacy.find(l => l.id === b.dataset.lcert); openCert(null, x.title, x.right, x.total); });
}
function calcStreak() { const d = S.progress.days || {}; let n = 0; const t = new Date(); if (!d[today()]) t.setDate(t.getDate() - 1); for (;;) { const k = t.toISOString().slice(0, 10); if (!d[k]) break; n++; t.setDate(t.getDate() - 1); } return n; }
function stageCard(st) {
  const s = stageStats(st);
  const img = st.hero?.img ? `<img src="${esc(st.hero.img)}" alt="">` : `<div class="noimg">${PAT}</div>`;
  const lock = stageLockReason(st);
  const due = lock ? `<span class="chip lockchip">${ic('lock')} Bloqueada</span>` : s.complete ? '' : s.due ? `<span class="chip ${s.overdue ? 'late' : ''}">${s.overdue ? 'Atrasada há ' + Math.abs(s.daysLeft) + ' dia' + (Math.abs(s.daysLeft) === 1 ? '' : 's') : s.daysLeft === 0 ? 'Vence hoje' : 'Prazo ' + fmtDate(s.due)}</span>` : '';
  return `<a class="scard ${s.complete ? 'done' : ''} ${lock ? 'locked' : ''}" href="#/etapa/${st.id}">${img}<div class="in"><div class="row"><span class="eyebrow">Etapa ${st.n}</span>${due}</div><h4>${esc(st.title)}</h4><p>${esc(st.desc || '')}</p>
    <div class="prog"><div class="prg"><i style="width:${s.pct}%"></i></div><span>${s.complete ? 'Concluída' : `${s.done} de ${s.total} · faltam ${mins(s.left)}`}</span></div>
    ${lock ? `<p class="lockmsg">${ic('lock')} ${esc(lock)}</p>` : `<span class="btn ${s.complete ? '' : 'primary'}">${s.complete ? 'Rever' : s.done ? 'Continuar' : 'Começar'}</span>`}</div></a>`;
}
function refCards() {
  const m = M(); const all = m.stages.flatMap(s => s.steps); const cola = all.find(s => /cola de bolso/i.test(s.title)); const gloss = all.find(s => /^gloss/i.test(s.title));
  const wrong = Object.keys(S.progress.trainWrong || {}).length; const tb = (S.progress.trainBest || {}).all;
  return `<a class="rcard" href="#/consulta/treino"><span class="ic">${ic('layers')}</span><b>Treino rápido</b><span>Arraste e decida: frases, objeções e personas${wrong ? ` · ${wrong} para revisar` : tb ? ` · melhor ${tb.pct}%` : ''}</span></a>` +
    (gloss ? `<a class="rcard" href="#/passo/${gloss.id}"><span class="ic">${ic('search')}</span><b>Glossário</b><span>Os termos deste treinamento</span></a>` : '') +
    (cola ? `<a class="rcard" href="#/passo/${cola.id}"><span class="ic">${ic('check')}</span><b>Cola de bolso</b><span>Para imprimir e levar na visita</span></a>` : '') +
    `<a class="rcard" href="#/consulta/apresentacoes"><span class="ic">${ic('play')}</span><b>Apresentações</b><span>Os slides de cada etapa, para o time</span></a>`;
}
function renderConsulta(view, sub) {
  S.view = { kind: 'consulta' };
  if (sub === 'flashcards' || sub === 'treino') { renderHome(view); openCards(); return; }
  const m = M();
  view.innerHTML = `<section class="hello"><p class="eyebrow">Consulta</p><h1>Material de <b>apoio</b></h1><p class="lede muted">Tudo aqui é opcional e serve para o dia a dia. Não conta no progresso.</p></section>
    <div class="cards ref">${refCards()}</div>
    ${sub === 'apresentacoes' ? `<section class="hsec" id="apres"><h3>Apresentações</h3><div class="cards">${m.stages.filter(st => st.deck !== null).map(st => `<div class="scard"><div class="in"><span class="eyebrow">Etapa ${st.n}</span><h4>${esc(st.title)}</h4><p>${esc(st.desc || '')}</p><button class="btn primary" data-deck="${st.deck ?? st.n}">${ic('play')} Apresentar</button></div></div>`).join('')}</div></section>` : ''}`;
  $$('[data-deck]', view).forEach(b => b.onclick = () => openDeck(+b.dataset.deck));
}

/* ========== Etapa ========== */
function renderStage(view, st) {
  S.view = { kind: 'stage', id: st.id };
  const s = stageStats(st); const nx = nextItem(st); const h = st.hero || {};
  const fin = (S.progress.finals || {})[st.id];
  view.innerHTML = `
  <a class="back" href="#/">${ic('arrow')} Início</a>
  <section class="scover">${h.img ? `<img src="${esc(h.img)}" alt="">` : ''}<div class="in"><span class="eyebrow">Etapa ${st.n} de ${M().stages.length}</span><h1>${h.title || esc(st.title)}</h1><p class="lede">${esc(h.lede || st.desc || '')}</p></div></section>
  <div class="sbar">
    <div class="meta"><span><b>${st.sections.length}</b> módulo${st.sections.length > 1 ? 's' : ''}</span><span><b>${st.steps.length}</b> passos</span><span><b>${mins(st.minutes)}</b> no total</span>${s.due ? `<span class="${s.overdue ? 'late' : ''}"><b>${s.overdue ? 'Atrasada' : 'Prazo'}</b> ${fmtDate(s.due)}</span>` : ''}${st.ordered ? '<span><b>Ordem</b> obrigatória</span>' : ''}</div>
    <div class="acts">${nx ? `<a class="btn primary" href="${hrefOf(nx)}">${s.done ? 'Continuar' : 'Começar'} ${ic('arrow')}</a>` : fin?.passed ? `<button class="btn primary" id="certBtn">Ver certificado</button>` : ''}${st.deck === null ? '' : `<button class="btn ghost" id="deckBtn">${ic('play')} Apresentar</button>`}</div>
  </div>
  ${stageLockReason(st) ? `<div class="lockbar">${ic('lock')} <span>${esc(stageLockReason(st))}</span></div>` : ''}
  <div class="sprog"><div class="prg"><i style="width:${s.pct}%"></i></div><span>${s.complete ? 'Etapa concluída' : `${s.done} de ${s.total} concluídos · ${s.pct}%`}</span></div>
  <ol class="mods">${st.sections.map(sec => moduleCard(st, sec)).join('')}
    ${st.hasFinal ? `<li class="mod final ${fin?.passed ? 'done' : ''} ${finalLocked(st) ? 'locked' : ''}"><div class="mh"><span class="num">${ic(fin?.passed ? 'check' : 'landmark')}</span><div><span class="eyebrow">Prova final</span><h3>Prova da Etapa ${st.n}</h3><p class="muted">10 perguntas sorteadas · nota mínima ${passPct(st)}% · tentativas ilimitadas${fin ? ` · melhor: ${fin.right}/${fin.total}` : ''}</p></div>${finalLocked(st) ? `<span class="lock">${ic('lock')} ${esc(finalLockReason(st))}</span>` : `<a class="btn ${fin?.passed ? '' : 'primary'}" href="#/prova/${st.id}">${fin?.passed ? 'Refazer' : fin ? 'Tentar de novo' : 'Fazer a prova'}</a>`}</div></li>` : ''}
  </ol>`;
  $('#deckBtn')?.addEventListener('click', () => openDeck(st.deck ?? st.n));
  $('#certBtn')?.addEventListener('click', () => openCert(st.n, st.title, fin.right, fin.total));
}
function moduleCard(st, sec) {
  const done = secDone(sec); const locked = secLocked(sec); const d = sec.items.filter(itemDone).length;
  const rows = sec.items.map(it => { const ok = itemDone(it); const best = it.type === 'quiz' ? (S.progress.quizBest || {})[it.id] : null;
    return `<li class="${ok ? 'done' : ''} ${it.type}"><a href="${locked ? '#/etapa/' + st.id : hrefOf(it)}" ${locked ? 'aria-disabled="true"' : ''}><span class="ck">${ok ? ic('check') : ''}</span><span class="t">${esc(it.title)}</span><span class="m">${it.type === 'quiz' ? (best != null ? `${best}/${it.quiz.questions.length}` : `${it.quiz.questions.length} perguntas`) : mins(it.minutes)}</span></a></li>`; }).join('');
  const sub = sec.goals?.length ? 'Você vai saber: ' + esc(sec.goals[0].replace(/\.$/, '')).replace(/^(\w)/, (m) => m.toLowerCase()) + (sec.goals.length > 1 ? ` e mais ${sec.goals.length - 1}.` : '.') : strip(sec.intro || '');
  return `<li class="mod ${done ? 'done' : ''} ${locked ? 'locked' : ''}" id="mod-${sec.id}"><div class="mh"><span class="num">${done ? ic('check') : sec.idx + 1}</span><div><span class="eyebrow">Módulo ${sec.idx + 1}</span><h3>${sec.title}</h3>${sub ? `<p class="muted">${sub}</p>` : ''}</div>${locked ? `<span class="lock">${ic('lock')} ${esc(secLockReason(sec))}</span>` : `<span class="cnt">${d} de ${sec.items.length}</span>`}</div><ol class="slist">${rows}</ol></li>`;
}

/* ========== Passo ========== */
function renderStep(view, step) {
  S.view = { kind: 'step', id: step.id };
  const st = stageOfItem(step), sec = secOfItem(step);
  if (secLocked(sec)) { go('#/etapa/' + st.id); return; }
  const i = sec.items.indexOf(step); const prev = sec.items[i - 1] || null; const next = sec.items[i + 1] || null;
  const done = stepDone(step.id); const d = sec.items.filter(itemDone).length;
  saveProgress({ lastStep: { stage: st.id, id: step.id, title: step.title, at: Date.now() } }); touchDay();
  const nextLabel = next ? (next.type === 'quiz' ? 'fazer o teste' : 'próximo passo') : 'voltar à etapa';
  view.innerHTML = `
  <div class="stepbar"><a class="back" href="#/etapa/${st.id}">${ic('arrow')} <span>Etapa ${st.n} · ${esc(sec.plainTitle)}</span></a><span class="pos">Passo ${i + 1} de ${sec.items.length}</span></div>
  <div class="sprog thin"><div class="prg"><i style="width:${Math.round(100 * d / sec.items.length)}%"></i></div></div>
  <article class="step"><header><span class="eyebrow">Módulo ${sec.idx + 1} · ${esc(sec.plainTitle)}</span><h1>${esc(step.title)}</h1><p class="muted sm">${mins(step.minutes)} de leitura${done ? ' · concluído' : ''}</p></header>
    <div class="lbody">${step.html}</div>
    <footer class="stepfoot">
      <div class="l">${prev ? `<a class="btn ghost" id="stepPrev" href="${hrefOf(prev)}">${ic('arrow')} Anterior</a>` : `<a class="btn ghost" id="stepPrev" href="#/etapa/${st.id}">${ic('arrow')} Módulos</a>`}${done ? `<button class="btn ghost sm" id="undone">Desmarcar</button>` : ''}${/^https:\/\//.test(step.src?.url || '') ? `<a class="btn ghost sm" href="${esc(step.src.url)}" target="_blank" rel="noopener">Abrir na Central</a>` : ''}</div>
      <button class="btn primary big" id="stepNext">${done ? (next ? (next.type === 'quiz' ? 'Fazer o teste' : 'Próximo passo') : 'Voltar à etapa') : 'Concluí, ' + nextLabel} ${ic(done || next ? 'arrow' : 'check')}</button>
    </footer>
  </article>`;
  applyGlossary($('.lbody', view));
  $('#stepNext').onclick = () => { if (!done) { const dd = { ...(S.progress.done || {}) }; dd[step.id] = Date.now(); saveProgress({ done: dd }); } go(next ? hrefOf(next) : `#/etapa/${st.id}`);
    // Último passo do módulo sem teste: se todos os módulos da etapa estão feitos, avisa que falta a prova final.
    if (!next && st.hasFinal && !(S.progress.finals || {})[st.id]?.passed && st.sections.every(secDone)) { setTimeout(() => showDone({ tone: 'ok', eyebrow: `Módulo ${sec.idx + 1} concluído`, title: `Você terminou os módulos da Etapa ${st.n}`,
        body: needFinalBody(st),
        primary: { label: 'Fazer a prova final', href: `#/prova/${st.id}` }, secondary: 'Fazer depois' }), 50); } };
  $('#undone')?.addEventListener('click', () => { const dd = { ...(S.progress.done || {}) }; delete dd[step.id]; saveProgress({ done: dd }); renderStep(view, step); });
}

/* ========== Teste do módulo ========== */
function renderQuiz(view, it) {
  S.view = { kind: 'quiz', id: it.id };
  const st = stageOfItem(it), sec = secOfItem(it); const quiz = it.quiz; const qs = quiz.questions;
  if (secLocked(sec)) { go('#/etapa/' + st.id); return; }
  const i = sec.items.indexOf(it); const d = sec.items.filter(itemDone).length;
  // O teste abre antes dos passos: passar no teste não conclui o módulo se ainda falta passo.
  const pendingSteps = () => sec.items.filter(x => x.type === 'step' && !itemDone(x));
  const pendingTxt = (l) => `Falta concluir ${l.length === 1 ? 'o passo' : `${l.length} passos deste módulo, a começar por`} <b>${esc(strip(l[0].title))}</b>.`;
  view.innerHTML = `
  <div class="stepbar"><a class="back" href="#/etapa/${st.id}">${ic('arrow')} <span>Etapa ${st.n} · ${esc(sec.plainTitle)}</span></a><span class="pos">Passo ${i + 1} de ${sec.items.length}</span></div>
  <div class="sprog thin"><div class="prg"><i style="width:${Math.round(100 * d / sec.items.length)}%"></i></div></div>
  <article class="step"><header><span class="eyebrow">Módulo ${sec.idx + 1} · teste</span><h1>Teste: ${esc(sec.plainTitle)}</h1><p class="muted sm">${qs.length} perguntas · nota mínima ${Math.ceil(qs.length * 0.8)} acertos · pode refazer quantas vezes quiser</p></header>
    <div class="quiz" id="quizBox"></div></article>`;
  buildQuiz($('#quizBox'), qs, {
    best: () => (S.progress.quizBest || {})[quiz.id],
    onFinish: (right) => { const qb = { ...(S.progress.quizBest || {}) }; const prev = qb[quiz.id]; if (prev == null || right > prev) qb[quiz.id] = right; saveProgress({ quizBest: qb }); return prev; },
    passText: (pass, perfect) => { const pend = pass ? pendingSteps() : []; if (pend.length) return `<b>Teste aprovado.</b> ${pendingTxt(pend)}`;
      return perfect ? '<b>Módulo dominado.</b> Siga para o próximo.' : pass ? '<b>Módulo concluído.</b> Releia os temas que errou quando puder.' : '<b>Ainda não.</b> Releia os passos das perguntas erradas e refaça o teste.'; },
    reviewLink: () => `#/etapa/${st.id}`, reviewLabel: 'Rever os passos do módulo',
    popup: ({ pass, right, total, redo, onClose }) => {
      const need = Math.ceil(total * 0.8); const nextSec = st.sections[sec.idx + 1];
      if (!pass) return showDone({ tone: 'no', eyebrow: `Teste finalizado · ${right} de ${total}`, title: 'Ainda não concluiu o módulo',
        body: `Para concluir o módulo ${sec.idx + 1} você precisa de ${need} acertos. Veja abaixo as perguntas que errou, releia os passos e refaça o teste.`,
        primary: { label: 'Refazer o teste', run: redo }, secondary: 'Ver o que errei', onClose });
      const pend = pendingSteps();
      if (pend.length) return showDone({ tone: 'ok', eyebrow: `Teste finalizado · ${right} de ${total}`, title: 'Teste aprovado. O módulo ainda não terminou',
        body: `${pendingTxt(pend)}${nextSec && secLocked(nextSec) ? ` O módulo ${nextSec.idx + 1} só é liberado depois disso.` : ''}`,
        primary: { label: 'Ir para o passo pendente', href: hrefOf(pend[0]) }, secondary: 'Ver meu resultado', onClose });
      if (nextSec && secLocked(nextSec)) return showDone({ tone: 'ok', eyebrow: `Teste finalizado · ${right} de ${total}`, title: `Módulo ${sec.idx + 1} concluído`,
        body: `O módulo ${nextSec.idx + 1} ainda está travado: ${esc(secLockReason(nextSec).replace(/^C/, 'c'))}.`,
        primary: { label: 'Voltar à etapa', href: `#/etapa/${st.id}` }, secondary: 'Ver meu resultado', onClose });
      if (nextSec) return showDone({ tone: 'ok', eyebrow: `Teste finalizado · ${right} de ${total}`, title: `Módulo ${sec.idx + 1} concluído`,
        body: `Próximo: módulo ${nextSec.idx + 1}, ${esc(nextSec.plainTitle)}.`,
        primary: { label: 'Ir para o próximo módulo', href: hrefOf(nextSec.items[0]) }, secondary: 'Ver meu resultado', onClose });
      if (st.hasFinal && !(S.progress.finals || {})[st.id]?.passed && st.sections.every(secDone)) return showDone({ tone: 'ok', eyebrow: `Teste finalizado · ${right} de ${total}`, title: `Você terminou os módulos da Etapa ${st.n}`,
        body: needFinalBody(st),
        primary: { label: 'Fazer a prova final', href: `#/prova/${st.id}` }, secondary: 'Fazer depois', onClose });
      return showDone({ tone: 'ok', eyebrow: `Teste finalizado · ${right} de ${total}`, title: `Módulo ${sec.idx + 1} concluído`, body: st.sections.every(secDone) ? `Você concluiu a Etapa ${st.n}.` : 'Siga para o próximo módulo da etapa.',
        primary: { label: 'Voltar à etapa', href: `#/etapa/${st.id}` }, secondary: 'Ver meu resultado', onClose });
    },
    afterHtml: (pass) => { const pend = pass ? pendingSteps() : []; if (pend.length) return `<a class="btn primary" href="${hrefOf(pend[0])}">Ir para o passo pendente ${ic('arrow')}</a>`;
      const nextSec = st.sections[sec.idx + 1]; const nx = pass ? (nextSec ? (secLocked(nextSec) ? null : nextSec.items[0]) : (st.hasFinal ? { type: 'final', stageId: st.id } : null)) : null; return nx ? `<a class="btn primary" href="${hrefOf(nx)}">${nextSec ? 'Próximo módulo' : 'Ir para a prova'} ${ic('arrow')}</a>` : `<a class="btn" href="#/etapa/${st.id}">Voltar à etapa</a>`; },
  });
}
function buildQuiz(w, qs, o) {
  // Cada questão: {ctx?, q, o[4], a, fb?, fbo?[4]}. ctx = a cena; fbo = por que cada alternativa está certa ou errada.
  let done = 0, right = 0, wrongs = [];
  w.innerHTML = `<div class="qh"><h3>Responda as ${qs.length}</h3><span class="score">0 / ${qs.length}</span></div><div class="qs"></div><div class="qf"><span class="muted">O resultado aparece no fim.</span></div>`;
  const score = $('.score', w), qsEl = $('.qs', w), qf = $('.qf', w);
  const paintBest = () => { $('.qh .best', w)?.remove(); const b = o.best(); if (b != null) $('.qh h3', w).insertAdjacentHTML('beforeend', `<span class="best">Melhor: ${b} / ${qs.length}</span>`); };
  const buildOpts = (d, q, k) => { const opts = $('.opts', d); opts.innerHTML = '';
    // embaralha a cada tentativa, guardando o índice original de cada alternativa
    shuffle(q.o.map((t, i) => ({ t, i }))).forEach(({ t, i }) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.dataset.i = i;
      b.onclick = () => { if (d.classList.contains('answered')) return; d.classList.add('answered'); done++; const ok = i === q.a; if (ok) right++; else wrongs.push(k);
        b.classList.add(ok ? 'right' : 'wrong'); Array.from(opts.children).forEach(x => { x.disabled = true; if (+x.dataset.i === q.a) x.classList.add('right'); });
        const why = q.fbo && q.fbo[i] ? q.fbo[i] : '';
        const fb = $('.fb', d); fb.innerHTML = `<b>${ok ? 'Certo.' : 'Não.'}</b> ${esc(why || q.fb || '')}` + (why && q.fb ? `<span class="fbsum">${esc(q.fb)}</span>` : '');
        score.textContent = `${right} / ${qs.length}`; if (done === qs.length) finish(); };
      opts.appendChild(b); }); };
  const reset = () => { done = 0; right = 0; wrongs = []; score.textContent = `0 / ${qs.length}`; qf.className = 'qf'; qf.innerHTML = '<span class="muted">O resultado aparece no fim.</span>'; $$('.q', qsEl).forEach((x, k) => { x.classList.remove('answered'); $('.fb', x).innerHTML = ''; buildOpts(x, qs[k], k); }); w.scrollIntoView({ block: 'start' }); };
  const finish = () => {
    const prev = o.onFinish(right); const pct = Math.round(100 * right / qs.length); const pass = right >= Math.ceil(qs.length * (o.passPct || 80) / 100); const perfect = right === qs.length;
    qf.className = 'qf qres';
    qf.innerHTML = `<div class="ring" style="--p:${pct}"><b>${right}/${qs.length}<small>${pct}%</small></b></div><div><h4>${perfect ? 'Perfeito' : pass ? 'Aprovado' : 'Precisa de revisão'}</h4><p class="verdict">${o.passText(pass, perfect)}</p><p class="best">${prev == null ? 'Resultado salvo na sua conta.' : right > prev ? `Novo melhor resultado. Antes: ${prev} / ${qs.length}.` : `Seu melhor resultado continua ${Math.max(prev, right)} / ${qs.length}.`}</p></div>` +
      (wrongs.length ? `<div class="rev"><span class="k">Para revisar</span>${wrongs.map(k => `<div><b>${k + 1}. ${esc(qs[k].q)}</b><span>Resposta certa: ${esc(qs[k].o[qs[k].a])}</span></div>`).join('')}<a href="${o.reviewLink()}">${o.reviewLabel} →</a></div>` : '') +
      `<div class="acts"><button class="btn" type="button" data-redo>Refazer</button>${o.afterHtml(pass)}</div>`;
    $('[data-redo]', qf).onclick = reset; paintBest(); o.onRendered?.(qf); qf.scrollIntoView({ block: 'center' });
    o.popup?.({ pass, perfect, right, total: qs.length, redo: () => ($('[data-redo]', qf) || {}).onclick?.(), onClose: () => qf.scrollIntoView({ block: 'start' }) });
  };
  qs.forEach((q, k) => { const d = document.createElement('div'); d.className = 'q'; d.innerHTML = `${q.ctx ? `<div class="qctx"><span class="k">A cena</span><p>${esc(q.ctx)}</p></div>` : ''}<p class="qt"><span>${k + 1}.</span>${esc(q.q)}</p><div class="opts"></div><p class="fb"></p>`; buildOpts(d, q, k); qsEl.appendChild(d); });
  paintBest();
}

// Aviso de fim de teste/prova: deixa claro que acabou e qual é o próximo passo.
function showDone({ tone, eyebrow, title, body, primary, secondary, onClose }) {
  $('#doneDlg')?.remove();
  const d = document.createElement('dialog'); d.id = 'doneDlg'; d.className = 'donedlg ' + (tone || '');
  d.innerHTML = `<span class="eyebrow">${eyebrow}</span><h3>${title}</h3><p>${body}</p><div class="acts">${primary.href ? `<a class="btn primary" href="${primary.href}" data-go>${primary.label} ${ic('arrow')}</a>` : `<button class="btn primary" type="button" data-go>${primary.label}</button>`}<button class="btn ghost" type="button" data-close>${secondary || 'Fechar'}</button></div>`;
  document.body.appendChild(d);
  const close = () => { d.close(); d.remove(); };
  $('[data-close]', d).onclick = () => { close(); onClose?.(); }; d.addEventListener('cancel', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) close(); });
  $('[data-go]', d).onclick = () => { close(); primary.run?.(); };
  window.addEventListener('hashchange', close, { once: true });
  d.showModal(); $('[data-go]', d).focus();
}

/* ========== Prova final ========== */
function renderFinal(view, st) {
  S.view = { kind: 'final', id: st.id };
  if (finalLocked(st)) { go('#/etapa/' + st.id); return; }
  const pool = []; st.sections.forEach(sec => { if (sec.quiz) pool.push(...sec.quiz.questions); }); ((S.content.finalExtra || {})[st.id] || []).forEach(x => pool.push(x));
  const fin = (S.progress.finals || {})[st.id]; const pct = passPct(st);
  view.innerHTML = `
  <div class="stepbar"><a class="back" href="#/etapa/${st.id}">${ic('arrow')} <span>Etapa ${st.n} · ${esc(st.title)}</span></a><span class="pos">Prova final</span></div>
  <article class="step"><header><span class="eyebrow">Etapa ${st.n} · prova final</span><h1>Prova da Etapa ${st.n}</h1><p class="muted sm">10 perguntas sorteadas entre ${pool.length} · nota mínima ${pct}% · as perguntas mudam a cada tentativa${fin ? ` · melhor: ${fin.right}/${fin.total}` : ''}</p></header>
    <div class="quiz" id="finalBox"><div class="fbody"><p>Separe uns 10 minutos. Você vê o resultado no fim e, se passar, gera o certificado na hora.</p><button class="btn primary big" id="fstart">Começar a prova ${ic('arrow')}</button></div></div></article>`;
  const start = () => {
    const qs = shuffle(pool).slice(0, Math.min(10, pool.length));
    buildQuiz($('#finalBox'), qs, { passPct: pct,
      best: () => { const f = (S.progress.finals || {})[st.id]; return f ? f.right : null; },
      onFinish: (right) => { const f = { ...(S.progress.finals || {}) }; const prev = f[st.id]; const passed = right >= Math.ceil(qs.length * pct / 100); const attempts = ((prev && prev.attempts) || 0) + 1;
        if (!prev || right / qs.length > prev.right / prev.total) f[st.id] = { right, total: qs.length, passed, at: Date.now(), attempts }; else f[st.id] = { ...prev, attempts };
        saveProgress({ finals: f }); return prev ? prev.right : null; },
      passText: (pass) => pass ? `<b>Você passou na prova da Etapa ${st.n}.</b> Gere seu certificado.` : `<b>Nota mínima é ${pct}%.</b> Releia os módulos das perguntas erradas e tente de novo com novas perguntas.`,
      reviewLink: () => `#/etapa/${st.id}`, reviewLabel: 'Rever os módulos da etapa',
      popup: ({ pass, right, total, onClose }) => {
        const un = unlockedBy(st); const nextSt = un[0];
        if (!pass) return showDone({ tone: 'no', eyebrow: `Prova finalizada · ${right} de ${total}`, title: 'Ainda não foi desta vez',
          body: `A nota mínima é ${pct}% (${Math.ceil(total * pct / 100)} de ${total}). Veja abaixo o que errou, revise os módulos e tente de novo: as perguntas mudam a cada tentativa.`,
          primary: { label: 'Nova tentativa', run: start }, secondary: 'Ver o que errei', onClose });
        showDone({ tone: 'ok', eyebrow: `Prova finalizada · ${right} de ${total}`, title: `Você passou na prova da Etapa ${st.n}`,
          body: un.length ? `<b>${stagesTxt(un).replace(/^./, c => c.toUpperCase())} ${un.length === 1 ? `(${esc(nextSt.title)}) está liberada` : 'estão liberadas'}.</b> Se quiser, gere antes o seu certificado.` : S.content.stages.some(x => x.requiresFinal === st.id && trackOf(x) !== 'core') ? 'Você concluiu esta etapa. ' + ROLE_NOTE : 'Você concluiu esta etapa. Gere o seu certificado.',
          primary: nextSt ? { label: `Ir para a Etapa ${nextSt.n}`, href: `#/etapa/${nextSt.id}` } : { label: 'Gerar certificado', run: () => { const f = (S.progress.finals || {})[st.id]; openCert(st.n, st.title, f.right, f.total); } },
          secondary: 'Ver meu resultado', onClose });
      },
      afterHtml: (pass) => (pass ? `<button class="btn primary" type="button" id="certGo2">Gerar certificado</button>` : `<a class="btn" href="#/etapa/${st.id}">Voltar à etapa</a>`) + `<a class="btn ghost" href="#/">Voltar ao início</a>`,
      onRendered: (qf) => { const r = $('[data-redo]', qf); if (r) { r.textContent = 'Nova tentativa'; r.onclick = start; } $('#certGo2', qf)?.addEventListener('click', () => { const f = (S.progress.finals || {})[st.id]; openCert(st.n, st.title, f.right, f.total); }); },
    });
  };
  $('#fstart').onclick = start;
}
function openCert(stIdx, stageTitle, right, total) {
  closeDeck(); closeCards(); document.body.classList.add('certopen'); $('#certOv').style.display = 'flex';
  const certEl = $('#cert'); const name = S.progress.certName || S.user.name || '';
  certEl.innerHTML = `<div class="certform"><label class="eyebrow" for="certName">Seu nome, como deve aparecer</label><input id="certName" type="text" placeholder="Nome completo" value="${esc(name)}"><button class="btn primary" type="button" id="certGo">Gerar certificado</button></div>`;
  $('#certGo').onclick = () => {
    const nm = $('#certName').value.trim(); if (!nm) { $('#certName').focus(); return; } saveProgress({ certName: nm });
    const date = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
    certEl.innerHTML = `<div class="arch"></div><span class="ce">Certificado de conclusão</span><h2>Treinamento Comercial Rendapê</h2><p>${stIdx == null ? '' : `Etapa ${stIdx} · `}${esc(stageTitle)}</p><div class="nm">${esc(nm)}</div><p>concluiu ${stIdx == null ? `a etapa ${esc(stageTitle)}` : `a Etapa ${stIdx}`} e foi aprovado na prova final com ${right} acertos em ${total} perguntas.</p><div class="meta"><span>${date}</span><span class="sig">Rendapê · uma empresa do Grupo Referência</span></div>`;
    document.body.classList.add('print-cert');
  };
}

/* ========== Glossário (termos clicáveis) ========== */
function applyGlossary(root) {
  const G = (S.content.glossary || []).slice().sort((a, b) => b.t.length - a.t.length); if (!G.length || !root) return;
  const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(^|[^\\wÀ-ÿ])(' + G.map(g => escRe(g.t)).join('|') + ')(?![\\wÀ-ÿ])', 'i');
  const def = {}; G.forEach(g => def[g.t.toLowerCase()] = g.d); const seen = {};
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => (!n.nodeValue.trim() || n.parentNode.closest('h1,h3,h4,button,.say,svg,.term,b,.pill,.eyebrow,.k,dl.gloss,pre')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  // Um sublinhado por termo por passo; depois de um termo, segue procurando no resto do mesmo texto.
  const rg = new RegExp(re.source, 'gi');
  nodes.forEach(n => { const t = n.nodeValue; const frag = document.createDocumentFragment(); let last = 0, m; rg.lastIndex = 0;
    while ((m = rg.exec(t))) { const key = m[2].toLowerCase(); if (seen[key]) continue; seen[key] = 1;
      const i = m.index + m[1].length; const sp = document.createElement('span'); sp.className = 'term'; sp.tabIndex = 0; sp.dataset.def = def[key]; sp.textContent = m[2];
      sp.onclick = (e) => { e.stopPropagation(); $$('.term.open').forEach(x => { if (x !== sp) x.classList.remove('open'); }); sp.classList.toggle('open'); };
      frag.appendChild(document.createTextNode(t.slice(last, i))); frag.appendChild(sp); last = i + m[2].length; }
    if (!last) return; frag.appendChild(document.createTextNode(t.slice(last))); n.parentNode.replaceChild(frag, n); });
}
document.addEventListener('click', () => $$('.term.open').forEach(x => x.classList.remove('open')));

/* ========== Busca ========== */
function initSearch() {
  const ov = $('#searchOv'), q = $('#q'), res = $('#sres');
  const open = () => { ov.hidden = false; document.body.classList.add('sopen'); setTimeout(() => q.focus(), 30); };
  const close = () => { ov.hidden = true; document.body.classList.remove('sopen'); q.value = ''; res.innerHTML = '<p class="muted sm">Digite ao menos 3 letras. Os resultados abrem direto no passo.</p>'; };
  $('#searchBtn').onclick = open; $('#searchClose').onclick = close;
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !ov.hidden) close(); if (e.key === '/' && ov.hidden && !e.target.matches('input,textarea,[contenteditable]')) { e.preventDefault(); open(); } });
  let idx = null;
  q.oninput = () => {
    const raw = q.value.trim(); const v = norm(raw); if (v.length < 3) { res.innerHTML = '<p class="muted sm">Digite ao menos 3 letras.</p>'; return; }
    if (!idx) idx = M().stages.flatMap(st => st.steps.map(s => { const txt = s.html.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); return { s, st, sec: secOfItem(s), txt, n: norm(txt), nt: norm(s.title) }; }));
    const re = new RegExp('(' + raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
    const hits = idx.map(e => { const ti = e.nt.indexOf(v); const bi = e.n.indexOf(v); if (ti < 0 && bi < 0) return null; const at = bi < 0 ? 0 : bi; const start = Math.max(0, at - 60); const snip = e.txt.slice(start, at + 90); return { e, score: (ti >= 0 ? 2 : 0) + (bi >= 0 ? 1 : 0), snip: (start ? '…' : '') + esc(snip).replace(re, '<mark>$1</mark>') + '…' }; }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 20);
    res.innerHTML = hits.length ? `<p class="muted sm">${hits.length} passo${hits.length > 1 ? 's' : ''}</p>` + hits.map(h => `<a class="hit" href="${hrefOf(h.e.s)}"><span class="eyebrow">Etapa ${h.e.st.n} · ${esc(h.e.sec.plainTitle)}</span><b>${esc(h.e.s.title)}</b><span class="snip">${h.snip}</span></a>`).join('') : '<p class="muted sm">Nada encontrado. Tente um termo que o cliente usaria: "entrada", "banco", "sorteio", "aluguel".</p>';
    $$('.hit', res).forEach(a => a.onclick = () => setTimeout(close, 10));
  };
  S.resetSearch = () => { idx = null; };
}

/* ========== Treino rápido (cartões de decisão) ========== */
const DECKS = {
  frases: { label: 'Frases', ok: 'Pode dizer', no: 'Não pode dizer' },
  obj: { label: 'Objeções', ok: 'Boa resposta', no: 'Resposta errada' },
  per: { label: 'Personas', ok: 'É essa', no: 'Não é essa' },
};
let trDeck = 'all', trPool = [], trI = 0, trWrong = [], trRound = 1, trRight = 0, trBusy = false, trAll = null;
function trBuildAll() {
  const F = S.content.flashcards || {}; const cards = []; const pick = (arr, not) => { const c = arr.filter(x => x !== not); return c[Math.floor(Math.random() * c.length)]; };
  const qt = (t) => /^["“]/.test(t) ? t : `"${t}"`; const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  (F.frases || []).forEach((f, i) => {
    cards.push({ id: 'fr-no-' + i, deck: 'frases', kind: 'Frase do corretor', text: qt(f.no), truth: false, why: `Não pode. Promessa, ataque a instituição, urgência falsa ou termo banido. Diga assim: ${qt(f.ok)}` });
    cards.push({ id: 'fr-ok-' + i, deck: 'frases', kind: 'Frase do corretor', text: qt(f.ok), truth: true, why: `Pode. É a forma correta de dizer, no lugar de ${qt(f.no)}.` });
  });
  (F.objecoes || []).forEach((o, i) => {
    cards.push({ id: 'ob-ok-' + i, deck: 'obj', kind: 'Cliente diz', text: qt(o.q), sub: 'Resposta proposta', prop: qt(o.r), truth: true, why: `Boa resposta.${o.sig ? ' ' + o.sig : ''}` });
    // A resposta errada vem de uma objeção de outro grupo: no mesmo grupo há respostas quase iguais (entrada).
    const outras = F.objecoes.filter(x => x.g !== o.g);
    const wrong = Math.random() < 0.5 && (F.frases || []).length ? qt(pick(F.frases).no) : qt(pick(outras.length ? outras : F.objecoes, o).r);
    cards.push({ id: 'ob-no-' + i, deck: 'obj', kind: 'Cliente diz', text: qt(o.q), sub: 'Resposta proposta', prop: wrong, truth: false, why: `Não. A resposta certa é: ${qt(o.r)}` });
  });
  (F.personas || []).forEach((p, i) => {
    cards.push({ id: 'pe-ok-' + i, deck: 'per', kind: 'A cena do cliente', text: cap(p.cena), sub: 'Frase que abre a conversa', prop: qt(p.abre), truth: true, why: `É essa. Persona: ${p.n}, porta de entrada ${p.porta}.` });
    cards.push({ id: 'pe-no-' + i, deck: 'per', kind: 'A cena do cliente', text: cap(p.cena), sub: 'Frase que abre a conversa', prop: qt(pick(F.personas, p).abre), truth: false, why: `Não. Essa cena é de ${p.n}. A frase que abre é: ${qt(p.abre)}` });
  });
  return cards;
}
function trStart(deck) {
  if (deck) trDeck = deck; if (!trAll) trAll = trBuildAll();
  let pool = trDeck === 'all' ? trAll : trDeck === 'wrong' ? trAll.filter(c => (S.progress.trainWrong || {})[c.id]) : trAll.filter(c => c.deck === trDeck);
  pool = shuffle(pool); if (trDeck === 'all') pool = pool.slice(0, 20);
  trPool = pool; trI = 0; trWrong = []; trRight = 0; trRound = 1;
  $$('#trSel button').forEach(b => b.classList.toggle('on', b.dataset.deck === trDeck));
  trRender();
}
function trPaintWrongBtn() { const n = Object.keys(S.progress.trainWrong || {}).length; const b = $('#trWrongBtn'); b.hidden = !n; b.textContent = `Para revisar (${n})`; }
function trRender() {
  const stack = $('#trStack'), ctr = $('#trCtr'), btns = $('#trBtns'), prog = $('#trProg i');
  prog.style.width = (100 * trI / Math.max(1, trPool.length)) + '%';
  if (trI >= trPool.length) {
    btns.hidden = true; ctr.textContent = '';
    const total = trPool.length, right = trRight, pct = total ? Math.round(100 * right / total) : 0;
    if (total && trRound === 1) { const tb = { ...(S.progress.trainBest || {}) }; const prev = tb[trDeck]; if (!prev || pct > prev.pct) tb[trDeck] = { pct, right, total, at: Date.now() }; saveProgress({ trainBest: tb }); }
    stack.innerHTML = `<div class="trdone"><div class="ring" style="--p:${pct}"><b>${right}/${total}<small>${pct}%</small></b></div><h3>${!total ? 'Nenhum cartão <b>neste conjunto.</b>' : pct === 100 ? 'Perfeito. <b>Tudo certo.</b>' : pct >= 80 ? 'Bom resultado. <b>Repita os que errou.</b>' : 'Precisa de treino. <b>Repita os que errou.</b>'}</h3>${trWrong.length ? `<div class="rev"><span class="k">Para revisar</span>${trWrong.map(c => `<div><b>${esc(c.text)}${c.prop ? ' → ' + esc(c.prop) : ''}</b><span>${esc(c.why)}</span></div>`).join('')}</div>` : ''}<div class="acts">${trWrong.length ? '<button class="btn primary" id="trAgainWrong">Repetir os errados</button>' : ''}<button class="btn" id="trAgain">Recomeçar</button></div></div>`;
    $('#trAgainWrong')?.addEventListener('click', () => { trPool = shuffle(trWrong); trWrong = []; trI = 0; trRight = 0; trRound++; trRender(); });
    $('#trAgain').onclick = () => trStart();
    return;
  }
  btns.hidden = false; const c = trPool[trI]; const d = DECKS[c.deck];
  ctr.textContent = `${trI + 1} / ${trPool.length}${trRound > 1 ? ' · só os errados' : ''}`;
  $('#trOk').textContent = d.ok; $('#trNo').textContent = d.no;
  const cardHtml = (x, cls) => `<div class="trcard ${cls}"><span class="kind">${esc(x.kind)} · <em>${DECKS[x.deck].label}</em></span><p class="main">${esc(x.text)}</p>${x.prop ? `<div class="prop"><small>${esc(x.sub)}</small>${esc(x.prop)}</div>` : ''}<span class="stamp ok">${esc(DECKS[x.deck].ok)}</span><span class="stamp no">${esc(DECKS[x.deck].no)}</span></div>`;
  stack.innerHTML = (trPool[trI + 2] ? cardHtml(trPool[trI + 2], 'b2') : '') + (trPool[trI + 1] ? cardHtml(trPool[trI + 1], 'b1') : '') + cardHtml(c, 'top');
  // pausa curta para pensar
  trBusy = true; btns.classList.add('wait'); $('#trHint').textContent = 'Pense antes de responder';
  setTimeout(() => { trBusy = false; btns.classList.remove('wait'); $('#trHint').textContent = 'Arraste ou toque'; }, 900);
  trDrag($('.trcard.top', stack));
}
function trAnswer(choice) {
  if (trBusy) return; trBusy = true;
  const c = trPool[trI]; const ok = choice === c.truth; if (ok) trRight++; else trWrong.push(c);
  const w = { ...(S.progress.trainWrong || {}) }; if (ok) delete w[c.id]; else w[c.id] = 1; saveProgress({ trainWrong: w }); trPaintWrongBtn(); touchDay();
  const top = $('.trcard.top'); if (!top) return;
  top.style.transition = 'transform .35s ease, opacity .35s ease'; top.style.opacity = '0';
  top.style.transform = `translateX(${choice ? '120%' : '-120%'}) rotate(${choice ? 18 : -18}deg)`;
  const fb = document.createElement('div'); fb.className = 'trfb ' + (ok ? 'ok' : 'no'); fb.innerHTML = `<b>${ok ? 'Certo' : 'Errado'}</b><p>${esc(c.why)}</p><button class="btn sm" type="button">Próximo ${ic('arrow')}</button>`;
  $('#trStack').appendChild(fb); $('#trBtns').hidden = true;
  const next = () => { trI++; trRender(); };
  fb.querySelector('button').onclick = next;
  clearTimeout(trAnswer.t); trAnswer.t = setTimeout(next, ok ? 1800 : 4200);
}
function trDrag(card) {
  if (!card) return; let sx = 0, dx = 0, on = false;
  const move = (e) => { if (!on) return; dx = (e.touches ? e.touches[0].clientX : e.clientX) - sx; card.style.transition = 'none'; card.style.transform = `translateX(${dx}px) rotate(${dx / 14}deg)`; card.classList.toggle('lean-ok', dx > 40); card.classList.toggle('lean-no', dx < -40); };
  const up = () => { if (!on) return; on = false; document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
    if (Math.abs(dx) > 90 && !trBusy) { trAnswer(dx > 0); } else { card.style.transition = 'transform .25s ease'; card.style.transform = ''; card.classList.remove('lean-ok', 'lean-no'); } dx = 0; };
  card.addEventListener('pointerdown', (e) => { if (e.button && e.button !== 0) return; on = true; sx = e.clientX; card.setPointerCapture?.(e.pointerId); document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); });
}
function openCards(deck) { closeDeck(); document.body.classList.add('cards'); trPaintWrongBtn(); trStart(deck || trDeck === 'wrong' ? deck || 'all' : undefined); touchDay(); }
function closeCards() { document.body.classList.remove('cards'); clearTimeout(trAnswer.t); if (/^#\/consulta\/(flashcards|treino)/.test(location.hash)) history.replaceState(null, '', '#/consulta'); }
function initFlashcards() {
  $('#closeCards').onclick = closeCards; $('#trRestart').onclick = () => trStart();
  $$('#trSel button').forEach(b => b.onclick = () => trStart(b.dataset.deck));
  $('#trOk').onclick = () => trAnswer(true); $('#trNo').onclick = () => trAnswer(false);
  document.addEventListener('keydown', (e) => { if (!document.body.classList.contains('cards')) return; if (e.key === 'Escape') closeCards(); if (e.key === 'ArrowRight') trAnswer(true); if (e.key === 'ArrowLeft') trAnswer(false); });
}

/* ========== Apresentação ========== */
let deckSlides = [], deckI = 0, deckEl = null, deckReady = null;
function initDeck() {
  deckReady = (async () => {
    $('#deckMount').innerHTML = await (await fetch('partials-deck.txt', { cache: 'no-cache' })).text();
    deckEl = $('#deck');
    const canvas = $('#canvas'), stage = $('#stage'), ctr = $('#ctr');
    const fit = () => { if (window.matchMedia('(max-width:700px)').matches) { canvas.style.transform = ''; return; } const k = Math.min((stage.clientWidth - 32) / 1280, (stage.clientHeight - 32) / 720); canvas.style.transform = `scale(${k})`; };
    const show = (k) => { deckI = Math.max(0, Math.min(deckSlides.length - 1, k)); $$('.slide', deckEl).forEach(s => s.classList.remove('on')); deckSlides.forEach((s, j) => s.classList.toggle('on', j === deckI)); ctr.textContent = `${deckI + 1} / ${deckSlides.length}`; fit(); };
    S.deckOpen = (n) => { closeCards(); deckSlides = $$('.slide.s' + n, deckEl); if (!deckSlides.length) { alert('Esta etapa ainda não tem apresentação.'); return; } document.body.classList.add('present'); deckI = 0; show(0); requestAnimationFrame(fit); };
    const close = () => document.body.classList.remove('present'); S.deckClose = close;
    $('#closeDeck').onclick = close; $('#prev').onclick = () => show(deckI - 1); $('#next').onclick = () => show(deckI + 1);
    $$('[data-go]', deckEl).forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); close(); const id = a.getAttribute('href').slice(1); const it = M().byId[id]; if (it?.type) go(hrefOf(it)); else if (it?.stageId) go('#/etapa/' + it.stageId); else if (it) go('#/etapa/' + it.id); }));
    $$('[data-stage-go]', deckEl).forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); close(); const n = +a.dataset.stageGo; const st = M().stages.find(x => (x.deck ?? x.n) === n); if (st) go('#/etapa/' + st.id); }));
    const fsBtn = $('#fsBtn'); if (fsBtn) { fsBtn.onclick = () => { if (!document.fullscreenElement) deckEl.requestFullscreen?.().catch(() => {}); else document.exitFullscreen?.(); }; document.addEventListener('fullscreenchange', () => { fsBtn.textContent = document.fullscreenElement ? 'Sair da tela cheia' : 'Tela cheia'; fit(); }); }
    document.addEventListener('keydown', (e) => { if (!document.body.classList.contains('present')) return; if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); show(deckI + 1); } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); show(deckI - 1); } else if (e.key === 'Escape') close(); else if (e.key === 'f' || e.key === 'F') fsBtn?.click(); });
    window.addEventListener('resize', fit);
  })();
}
async function openDeck(n) { await deckReady; S.deckOpen(n); }
function closeDeck() { S.deckClose?.(); }

boot();
