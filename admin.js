// Painel do admin: conteúdo, testes, pessoas e configurações.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (x) => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const slug = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const uid = (p) => p + '-' + Math.random().toString(36).slice(2, 7);
const clone = (o) => JSON.parse(JSON.stringify(o));

let S, hooks, C, dirty = false, tab = 'conteudo', sel = null, view = null, users = null;

export function renderAdmin(state, h) {
  S = state; hooks = h; C = clone(S.content); dirty = false;
  view = $('#adminView');
  view.innerHTML = `
  <div class="adm">
    <header class="adm-top">
      <a class="btn ghost" href="#" id="admBack"><svg class="ico" aria-hidden="true"><use href="#ic-arrow"/></svg><span>Voltar ao treinamento</span></a>
      <div class="adm-title"><span class="eyebrow">Painel do admin</span><b>Treinamento comercial</b></div>
      <nav class="adm-tabs" role="tablist">
        <button data-tab="conteudo" class="on">Conteúdo</button><button data-tab="testes">Testes e provas</button><button data-tab="pessoas">Pessoas</button><button data-tab="config">Configurações</button>
      </nav>
      <div class="adm-save"><span id="admDirty" class="muted sm" hidden>Alterações não salvas</span><button class="btn primary" id="admSave" disabled>Salvar e publicar</button></div>
    </header>
    <div class="adm-body" id="admBody"></div>
  </div>`;
  $('#admBack').onclick = (e) => { e.preventDefault(); if (dirty && !confirm('Há alterações não salvas. Sair mesmo assim?')) return; location.hash = ''; };
  $$('.adm-tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; $$('.adm-tabs button').forEach(x => x.classList.toggle('on', x === b)); paint(); });
  $('#admSave').onclick = save;
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  paint();
}

function markDirty() { dirty = true; $('#admDirty').hidden = false; $('#admSave').disabled = false; }
async function save() {
  const btn = $('#admSave'); btn.disabled = true; btn.textContent = 'Salvando…';
  try {
    C.version = (C.version || 0) + 1; C.updatedBy = S.user.email;
    await S.backend.saveContent(C);
    dirty = false; $('#admDirty').hidden = true; btn.textContent = 'Salvo'; setTimeout(() => btn.textContent = 'Salvar e publicar', 1500);
    hooks.onContentSaved(clone(C));
  } catch (e) { alert('Não foi possível salvar: ' + (e.message || e)); btn.disabled = false; btn.textContent = 'Salvar e publicar'; }
}

function paint() {
  const body = $('#admBody');
  if (tab === 'conteudo') paintContent(body);
  else if (tab === 'testes') paintTests(body);
  else if (tab === 'pessoas') paintPeople(body);
  else paintConfig(body);
}

/* ================= Conteúdo ================= */
const sortedStages = () => C.stages.slice().sort((a, b) => a.order - b.order);
function renumber(arr) { arr.sort((a, b) => a.order - b.order).forEach((x, i) => x.order = i + 1); }
function findSel() {
  if (!sel) return null;
  for (const st of C.stages) { if (sel.type === 'stage' && st.id === sel.id) return { st };
    for (const sec of st.sections) { if (sel.type === 'section' && sec.id === sel.id) return { st, sec };
      for (const l of sec.lessons) if (sel.type === 'lesson' && l.id === sel.id) return { st, sec, l }; } }
  return null;
}
function paintContent(body) {
  if (!sel || !findSel()) { const st = sortedStages()[0]; sel = st ? { type: 'stage', id: st.id } : null; }
  body.innerHTML = `<div class="adm-cols"><aside class="adm-tree" id="admTree"></aside><section class="adm-edit" id="admEdit"></section></div>`;
  paintTree(); paintEditor();
}
// Passo compartilhado ({ id, order, ref }): aponta para o passo de origem, em outra etapa. Só leitura aqui.
function refOrigin(l) {
  if (!l?.ref) return null;
  for (const st of C.stages) for (const sec of st.sections) for (const o of sec.lessons) if (!o.ref && o.id === l.ref) return { st, sec, l: o };
  return null;
}
const refLabel = (l) => { const o = refOrigin(l); return o ? `Mesmo passo de ${o.st.title}: ${o.l.title}` : `Passo compartilhado sem origem (${l.ref})`; };
function paintTree() {
  const t = $('#admTree');
  t.innerHTML = sortedStages().map((st, i) => `<div class="tr-stage ${sel?.type === 'stage' && sel.id === st.id ? 'on' : ''}" data-sel="stage:${st.id}"><span class="eyebrow">Etapa ${i + 1}</span><b>${esc(st.title)}</b></div>
    <ol class="tr-secs">${st.sections.slice().sort((a, b) => a.order - b.order).map(sec => `<li><div class="tr-sec ${sel?.type === 'section' && sel.id === sec.id ? 'on' : ''}" data-sel="section:${sec.id}">${sec.title.replace(/<[^>]+>/g, '')}</div>
      <ol class="tr-les">${sec.lessons.slice().sort((a, b) => a.order - b.order).map(l => `<li class="${sel?.type === 'lesson' && sel.id === l.id ? 'on' : ''}${l.ref ? ' ref' : ''}" data-sel="lesson:${l.id}">${esc(l.ref ? refLabel(l) : l.title)}</li>`).join('')}<li class="tr-add" data-add="lesson:${sec.id}">+ Novo passo</li></ol></li>`).join('')}<li class="tr-add" data-add="section:${st.id}">+ Novo módulo</li></ol>`).join('') + `<button class="btn tr-addstage" data-add="stage">+ Nova etapa</button>
    <div class="tr-tools"><button class="btn ghost sm" id="admExport">Exportar JSON</button><label class="btn ghost sm">Importar JSON<input type="file" id="admImport" accept="application/json" hidden></label><button class="btn ghost sm" id="admSeed">Restaurar conteúdo padrão</button></div>`;
  $$('[data-sel]', t).forEach(el => el.onclick = () => { const [type, id] = el.dataset.sel.split(':'); sel = { type, id }; paintTree(); paintEditor(); if (window.matchMedia('(max-width:900px)').matches) $('#admEdit').scrollIntoView({ block: 'start' }); });
  $$('[data-add]', t).forEach(el => el.onclick = () => addNode(el.dataset.add));
  $('#admExport').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(C, null, 2)], { type: 'application/json' })); a.download = 'rendape-treinamento-conteudo.json'; a.click(); };
  $('#admImport').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { const j = JSON.parse(await f.text()); if (!j.stages) throw new Error('arquivo sem etapas'); C = j; sel = null; markDirty(); paint(); } catch (err) { alert('Arquivo inválido: ' + err.message); } };
  $('#admSeed').onclick = async () => { if (!confirm('Substituir todo o conteúdo pelo conteúdo padrão? As alterações atuais serão perdidas ao salvar.')) return; C = await (await fetch('seed.json', { cache: 'no-store' })).json(); sel = null; markDirty(); paint(); };
}
function addNode(spec) {
  const [type, parent] = spec.split(':');
  if (type === 'stage') { const id = uid('e'); C.stages.push({ id, order: C.stages.length + 1, title: 'Nova etapa', short: 'Nova etapa', desc: '', hero: { eyebrow: '', title: 'Nova <b>etapa</b>', lede: '', img: '' }, meta: [], sections: [] }); sel = { type: 'stage', id }; }
  else if (type === 'section') { const st = C.stages.find(s => s.id === parent); const id = uid('s'); st.sections.push({ id, order: st.sections.length + 1, eyebrow: '', title: 'Novo módulo', intro: '', goals: [], lessons: [], quizId: null, finalId: null }); sel = { type: 'section', id }; }
  else { for (const st of C.stages) { const sec = st.sections.find(s => s.id === parent); if (sec) { const id = uid('t'); sec.lessons.push({ id, order: sec.lessons.length + 1, title: 'Novo passo', html: '<div class="prose"><p>Escreva aqui o conteúdo do passo. Um passo tem um objetivo e cabe numa tela.</p></div>', blocks: [{ id: 'b' + Math.random().toString(36).slice(2, 8), type: 'prose', props: { paras: [{ html: 'Escreva aqui o conteúdo do passo. Um passo tem um objetivo e cabe numa tela.' }] } }] }); sel = { type: 'lesson', id }; } } }
  markDirty(); paintTree(); paintEditor();
}
function moveNode(arr, item, dir) { renumber(arr); const i = arr.indexOf(item); const j = i + dir; if (j < 0 || j >= arr.length) return; arr[i].order = j + 1; arr[j].order = i + 1; markDirty(); paintTree(); paintEditor(); }
function field(label, name, value, opts = {}) {
  const inp = opts.multi ? `<textarea name="${name}" rows="${opts.rows || 3}">${esc(value)}</textarea>` : `<input name="${name}" type="text" value="${esc(value)}">`;
  return `<label class="f"><span class="k">${label}</span>${inp}${opts.hint ? `<small>${opts.hint}</small>` : ''}</label>`;
}
function bindFields(root, obj, map) {
  $$('input[name],textarea[name]', root).forEach(el => el.oninput = () => { const fn = map[el.name]; if (fn) fn(el.value); else obj[el.name] = el.value; markDirty(); if (el.name === 'title' || el.name === 'short') paintTree(); });
}
function paintEditor() {
  const e = $('#admEdit'); const f = findSel(); if (!f) { e.innerHTML = '<p class="muted">Selecione um item à esquerda ou crie uma etapa.</p>'; return; }
  const { st, sec, l } = f;
  if (sel.type === 'stage') {
    const i = sortedStages().indexOf(st) + 1;
    // Portão da etapa (requiresFinal). Núcleo: a etapa anterior do núcleo pela ordem. Trilha: o portão é uma
    // etapa do núcleo (a prova da Base comercial) e não muda por aqui, porque a etapa anterior pela ordem
    // pode ser a trilha de outro papel, que a pessoa não vê.
    const isTrack = (st.track || 'core') !== 'core'; const hasFin = st.sections.some(s => s.finalId);
    const core = sortedStages().filter(x => (x.track || 'core') === 'core'); const prevCore = isTrack ? null : core[core.indexOf(st) - 1];
    const reqSt = st.requiresFinal ? C.stages.find(x => x.id === st.requiresFinal) : null; const reqName = reqSt ? esc(reqSt.short || reqSt.title) : esc(st.requiresFinal || '');
    const reqHtml = isTrack
      ? `<p class="chk" id="stReqFixed">${st.requiresFinal ? `Só libera depois da prova final de <b>${reqName}</b>.` : 'Sem portão: abre sem depender de prova.'} Numa trilha o portão é uma etapa do núcleo comum e não muda por aqui.</p>`
      : `<label class="chk"><input type="checkbox" id="stReq" ${st.requiresFinal ? 'checked' : ''} ${!prevCore && !st.requiresFinal ? 'disabled' : ''}> ${st.requiresFinal ? `Só libera depois da prova final de <b>${reqName}</b>` : `Só libera depois da prova final da etapa anterior do núcleo${prevCore ? ` (${esc(prevCore.short || prevCore.title)})` : ' (não se aplica à primeira etapa)'}`}</label>`;
    e.innerHTML = `<div class="ed-head"><span class="eyebrow">Etapa ${i}</span><div class="ed-acts"><button class="btn ghost sm" data-mv="-1">↑ Subir</button><button class="btn ghost sm" data-mv="1">↓ Descer</button><button class="btn ghost sm danger" data-del>Excluir etapa</button></div></div>
      ${field('Título da etapa', 'title', st.title)}${field('Nome curto (menu e abas)', 'short', st.short || '')}${field('Descrição (card da etapa)', 'desc', st.desc || '', { multi: true, rows: 2 })}
      <h4>Capa da etapa</h4>${field('Linha pequena acima do título', 'h_eyebrow', st.hero?.eyebrow || '')}${field('Título da capa', 'h_title', st.hero?.title || '', { hint: 'Use <b>…</b> para a parte em destaque.' })}${field('Texto de abertura', 'h_lede', st.hero?.lede || '', { multi: true, rows: 2 })}${field('Imagem (caminho em assets/)', 'h_img', st.hero?.img || '', { hint: 'Ex.: assets/onboarding.jpg. Deixe vazio para capa sem foto.' })}
      ${field('Linhas de rodapé da capa (uma por linha)', 'meta', (st.meta || []).join('\n'), { multi: true, rows: 3 })}
      <h4>Regras da etapa</h4>${field('Prazo para concluir (dias a partir do primeiro acesso da pessoa)', 'dueDays', st.dueDays ?? '', { hint: 'Deixe vazio para não ter prazo. A pessoa vê o prazo no início e a etapa aparece como atrasada depois dele.' + (st.dueFrom ? ` O prazo não conta antes de ${esc(st.dueFrom.split('-').reverse().join('/'))}.` : '') })}<label class="chk"><input type="checkbox" id="stOrdered" ${st.ordered ? 'checked' : ''}> Ordem obrigatória: cada módulo só abre depois do anterior concluído (passos lidos e teste aprovado)</label>${reqHtml}<label class="chk"><input type="checkbox" id="stFinal" ${hasFin ? 'checked' : ''}> Esta etapa tem prova final (10 perguntas sorteadas)</label><label class="f"><span class="k">Nota mínima da prova (%)</span><input name="passPct" id="stPass" type="number" min="50" max="100" step="1" value="${st.passPct || 80}" ${hasFin ? '' : 'disabled'}><small>Entre 50 e 100. Sem valor, vale 80.</small></label><small class="muted">A prova usa as perguntas dos testes dos módulos mais as perguntas extras cadastradas em "Testes e provas".</small>`;
    st.hero = st.hero || {};
    bindFields(e, st, { passPct: v => { const n = parseInt(v, 10); if (!v.trim()) delete st.passPct; else if (n >= 50 && n <= 100) st.passPct = n; }, dueDays: v => { const n = parseInt(v, 10); st.dueDays = isNaN(n) || n <= 0 ? null : n; }, h_eyebrow: v => st.hero.eyebrow = v, h_title: v => st.hero.title = v, h_lede: v => st.hero.lede = v, h_img: v => st.hero.img = v, meta: v => st.meta = v.split('\n').map(x => x.trim()).filter(Boolean) });
    $('#stOrdered').onchange = (ev) => { st.ordered = ev.target.checked; markDirty(); };
    $('#stReq')?.addEventListener('change', (ev) => { if (ev.target.checked && prevCore) st.requiresFinal = prevCore.id; else delete st.requiresFinal; markDirty(); paintEditor(); });
    $('#stPass').onchange = (ev) => { ev.target.value = st.passPct || 80; };
    $('#stFinal').onchange = (ev) => { const last = st.sections.slice().sort((a, b) => a.order - b.order).pop(); if (!last) { alert('Crie um módulo primeiro.'); ev.target.checked = false; return; } st.sections.forEach(s => s.finalId = null); if (ev.target.checked) last.finalId = 'final-' + st.id; markDirty(); paintEditor(); };
    $$('[data-mv]', e).forEach(b => b.onclick = () => moveNode(C.stages, st, +b.dataset.mv));
    $('[data-del]', e).onclick = () => { if (!confirm(`Excluir a etapa "${st.title}" e todos os seus módulos e passos?`)) return; C.stages = C.stages.filter(x => x !== st); C.quizzes = C.quizzes.filter(q => !st.sections.some(s => s.id === q.sectionId)); renumber(C.stages); sel = null; markDirty(); paintTree(); paintEditor(); };
  } else if (sel.type === 'section') {
    const quiz = C.quizzes.find(q => q.sectionId === sec.id);
    e.innerHTML = `<div class="ed-head"><span class="eyebrow">Módulo · ${esc(st.title)}</span><div class="ed-acts"><button class="btn ghost sm" data-mv="-1">↑ Subir</button><button class="btn ghost sm" data-mv="1">↓ Descer</button><button class="btn ghost sm danger" data-del>Excluir módulo</button></div></div>
      ${field('Linha pequena (eyebrow)', 'eyebrow', sec.eyebrow || '')}${field('Título do módulo', 'title', sec.title, { hint: 'Use <b>…</b> para a parte em destaque.' })}${field('Introdução', 'intro', sec.intro || '', { multi: true, rows: 3 })}${field('Objetivos ("Você vai saber"), um por linha. O primeiro aparece no checklist da etapa', 'goals', (sec.goals || []).join('\n'), { multi: true, rows: 4 })}
      <h4>Pré-requisito</h4><div class="chk-list">${st.sections.filter(o => o !== sec).sort((a, b) => a.order - b.order).map(o => `<label class="chk"><input type="checkbox" data-req="${o.id}" ${(sec.requires || []).includes(o.id) ? 'checked' : ''}> Só libera depois de concluir: ${o.title.replace(/<[^>]+>/g, '')}</label>`).join('') || '<small class="muted">Não há outros módulos nesta etapa.</small>'}</div>
      <h4>Teste do módulo</h4>${quiz ? `<p class="muted">Este módulo tem um teste com ${quiz.questions.length} pergunta(s). O teste é o último passo do módulo. <a href="#" data-goquiz>Editar perguntas</a></p>` : `<button class="btn" data-mkquiz>Criar teste para este módulo</button>`}`;
    bindFields(e, sec, { goals: v => sec.goals = v.split('\n').map(x => x.trim()).filter(Boolean) });
    $$('[data-req]', e).forEach(cb => cb.onchange = () => { const set = new Set(sec.requires || []); if (cb.checked) set.add(cb.dataset.req); else set.delete(cb.dataset.req); sec.requires = [...set]; if (!sec.requires.length) delete sec.requires; markDirty(); });
    $$('[data-mv]', e).forEach(b => b.onclick = () => moveNode(st.sections, sec, +b.dataset.mv));
    $('[data-del]', e).onclick = () => { if (!confirm(`Excluir o módulo "${sec.title.replace(/<[^>]+>/g, '')}" e seus passos?`)) return; st.sections = st.sections.filter(x => x !== sec); C.quizzes = C.quizzes.filter(q => q.sectionId !== sec.id); renumber(st.sections); sel = { type: 'stage', id: st.id }; markDirty(); paintTree(); paintEditor(); };
    $('[data-mkquiz]', e)?.addEventListener('click', () => { const q = { id: 'qz-' + sec.id, sectionId: sec.id, questions: [] }; C.quizzes.push(q); sec.quizId = q.id; markDirty(); testSel = q.id; tab = 'testes'; $$('.adm-tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === 'testes')); paint(); });
    $('[data-goquiz]', e)?.addEventListener('click', (ev) => { ev.preventDefault(); testSel = quiz.id; tab = 'testes'; $$('.adm-tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === 'testes')); paint(); });
  } else if (l.ref) {
    const o = refOrigin(l);
    e.innerHTML = `<div class="ed-head"><span class="eyebrow">Passo compartilhado · ${sec.title.replace(/<[^>]+>/g, '')}</span><div class="ed-acts"><button class="btn ghost sm" data-mv="-1">↑ Subir</button><button class="btn ghost sm" data-mv="1">↓ Descer</button><button class="btn ghost sm danger" data-del>Tirar daqui</button></div></div>
      <p id="refInfo"><b>${esc(refLabel(l))}</b></p><p class="muted">É o mesmo passo, não uma cópia: quem concluir num lugar conclui no outro. O texto se edita só na origem${o ? ` (${esc(o.st.title)} · ${esc(o.sec.title.replace(/<[^>]+>/g, ''))})` : ''}.</p>
      ${o ? `<button class="btn" data-origin>Abrir o passo de origem</button>` : ''}`;
    $$('[data-mv]', e).forEach(b => b.onclick = () => moveNode(sec.lessons, l, +b.dataset.mv));
    $('[data-del]', e).onclick = () => { if (!confirm('Tirar o passo compartilhado deste módulo? O passo de origem continua.')) return; sec.lessons = sec.lessons.filter(x => x !== l); renumber(sec.lessons); sel = { type: 'section', id: sec.id }; markDirty(); paintTree(); paintEditor(); };
    $('[data-origin]', e)?.addEventListener('click', () => { sel = { type: 'lesson', id: o.l.id }; paintTree(); paintEditor(); });
  } else {
    e.innerHTML = `<div class="ed-head"><span class="eyebrow">Passo · ${sec.title.replace(/<[^>]+>/g, '')}</span><div class="ed-acts"><button class="btn ghost sm" data-mv="-1">↑ Subir</button><button class="btn ghost sm" data-mv="1">↓ Descer</button><button class="btn ghost sm danger" data-del>Excluir passo</button></div></div>
      ${field('Título do passo', 'title', l.title)}
      <div class="f"><span class="k">Conteúdo</span><div id="beMount"></div><small>O passo aparece aqui como o colaborador verá. Clique em um bloco para editar textos, ícones, cores e tamanhos no painel à direita. Regra de ouro: um passo tem um objetivo e cabe numa tela sem rolar muito (1 a 3 minutos).</small></div>`;
    bindFields(e, l, {});
    import('./editor.js').then(m => m.mountBlockEditor($('#beMount', e), l, { onChange: markDirty }));
    $$('[data-mv]', e).forEach(b => b.onclick = () => moveNode(sec.lessons, l, +b.dataset.mv));
    $('[data-del]', e).onclick = () => { if (!confirm(`Excluir o passo "${l.title}"?`)) return; sec.lessons = sec.lessons.filter(x => x !== l); renumber(sec.lessons); sel = { type: 'section', id: sec.id }; markDirty(); paintTree(); paintEditor(); };
  }
}

/* ================= Testes e provas ================= */
let testSel = null;
function paintTests(body) {
  const items = [];
  sortedStages().forEach((st, i) => { st.sections.slice().sort((a, b) => a.order - b.order).forEach(sec => { const q = C.quizzes.find(x => x.sectionId === sec.id); if (q) items.push({ id: q.id, label: `Etapa ${i + 1} · ${sec.title.replace(/<[^>]+>/g, '')}`, kind: 'quiz', q }); }); items.push({ id: 'extra:' + st.id, label: `Etapa ${i + 1} · Perguntas extras da prova final`, kind: 'extra', st }); });
  if (!testSel || !items.some(x => x.id === testSel)) testSel = items[0]?.id;
  body.innerHTML = `<div class="adm-cols"><aside class="adm-tree">${items.map(it => `<div class="tr-sec ${it.id === testSel ? 'on' : ''}" data-t="${it.id}">${esc(it.label)}<small>${it.kind === 'quiz' ? it.q.questions.length : ((C.finalExtra || {})[it.st.id] || []).length} perguntas</small></div>`).join('')}<p class="muted sm" style="margin-top:12px">Para criar um teste novo, abra o módulo em "Conteúdo" e clique em "Criar teste para este módulo".</p></aside><section class="adm-edit" id="admQ"></section></div>`;
  $$('[data-t]', body).forEach(el => el.onclick = () => { testSel = el.dataset.t; paintTests(body); });
  const it = items.find(x => x.id === testSel); if (!it) { $('#admQ').innerHTML = '<p class="muted">Nenhum teste. Crie módulos primeiro.</p>'; return; }
  C.finalExtra = C.finalExtra || {};
  const list = it.kind === 'quiz' ? it.q.questions : (C.finalExtra[it.st.id] = C.finalExtra[it.st.id] || []);
  const box = $('#admQ');
  const paintQ = () => {
    box.innerHTML = `<div class="ed-head"><span class="eyebrow">${esc(it.label)}</span>${it.kind === 'quiz' ? '<small class="muted">Teste do módulo: o colaborador responde todas e vê o resultado. Aprovado com 80%. Recomendado: 5 perguntas, 4 alternativas.</small>' : '<small class="muted">Entram no sorteio da prova final junto com as perguntas dos testes dos módulos da etapa.</small>'}</div>
      <div class="qlist">${list.map((q, k) => `<div class="qed" data-k="${k}"><div class="qed-h"><b>Pergunta ${k + 1}</b><span><button class="btn ghost sm" data-qmv="-1">↑</button><button class="btn ghost sm" data-qmv="1">↓</button><button class="btn ghost sm danger" data-qdel>Excluir</button></span></div>
        <label class="k">Cena (opcional): o que o cliente diz ou o que aconteceu</label>
        <textarea data-f="ctx" rows="2" placeholder="Ex.: O cliente diz: &quot;Vou pensar e te falo.&quot;">${esc(q.ctx || '')}</textarea>
        <label class="k">Pergunta</label>
        <textarea data-f="q" rows="2" placeholder="Enunciado">${esc(q.q)}</textarea>
        <label class="k">Alternativas (marque a certa) e o feedback de cada uma</label>
        <div class="opts">${[0, 1, 2, 3].map(o => `<div class="optrow"><label><input type="radio" name="a${k}" value="${o}" ${q.a === o ? 'checked' : ''} title="Marcar como correta"><input type="text" data-o="${o}" value="${esc(q.o[o] || '')}" placeholder="Alternativa ${o + 1}"></label><input type="text" class="fbo" data-fbo="${o}" value="${esc((q.fbo || [])[o] || '')}" placeholder="Feedback da alternativa ${o + 1}: por que está ${q.a === o ? 'certa' : 'errada'}"></div>`).join('')}</div>
        <label class="k">Resumo (opcional), mostrado depois do feedback</label>
        <textarea data-f="fb" rows="2" placeholder="Explicação geral">${esc(q.fb || '')}</textarea></div>`).join('')}</div>
      <button class="btn" id="qAdd">+ Nova pergunta</button>${it.kind === 'quiz' && !list.length ? ' <button class="btn ghost danger" id="qDelQuiz">Excluir este teste</button>' : ''}`;
    $$('.qed', box).forEach(d => { const k = +d.dataset.k, q = list[k];
      $$('textarea[data-f]', d).forEach(t => t.oninput = () => { if (t.dataset.f === 'ctx' && !t.value.trim()) delete q.ctx; else q[t.dataset.f] = t.value; markDirty(); });
      $$('input[data-o]', d).forEach(t => t.oninput = () => { q.o[+t.dataset.o] = t.value; markDirty(); });
      $$('input[data-fbo]', d).forEach(t => t.oninput = () => { q.fbo = q.fbo || ['', '', '', '']; q.fbo[+t.dataset.fbo] = t.value; markDirty(); });
      $$('input[type=radio]', d).forEach(r => r.onchange = () => { q.a = +r.value; markDirty(); });
      $$('[data-qmv]', d).forEach(b => b.onclick = () => { const j = k + +b.dataset.qmv; if (j < 0 || j >= list.length) return; [list[k], list[j]] = [list[j], list[k]]; markDirty(); paintQ(); });
      $('[data-qdel]', d).onclick = () => { if (!confirm('Excluir esta pergunta?')) return; list.splice(k, 1); markDirty(); paintQ(); }; });
    $('#qAdd').onclick = () => { list.push({ ctx: '', q: '', o: ['', '', '', ''], a: 0, fb: '', fbo: ['', '', '', ''] }); markDirty(); paintQ(); box.lastElementChild.scrollIntoView(); };
    $('#qDelQuiz')?.addEventListener('click', () => { C.quizzes = C.quizzes.filter(q => q !== it.q); C.stages.forEach(st => st.sections.forEach(s => { if (s.quizId === it.q.id) s.quizId = null; })); markDirty(); testSel = null; paintTests(body); });
  };
  paintQ();
}

/* ================= Pessoas ================= */
let onlyLate = false;
const ROLES = { sdr: 'SDR', closer: 'Closer', ambos: 'Os dois' };
const roleLabel = (g) => ROLES[(g || {}).role] || 'Sem papel';
// Mesma regra de visibleTracks (app.js), repetida aqui para não recarregar o app: admin e "os dois" veem tudo.
const seesTrack = (g, isAdmin, track) => { const r = (g || {}).role; return track === 'core' || isAdmin || r === 'ambos' || r === track; };
let peopleBody = null;
async function paintPeople(body) {
  peopleBody = body;
  body.innerHTML = '<p class="muted">Carregando…</p>';
  let grants = {}; let grantsFail = false;
  try { users = await S.backend.listUsers(); grants = await S.backend.listGrants().catch((e) => { grantsFail = true; console.warn('Painel: não foi possível ler os papéis (grants)', e); return {}; }) || {}; } catch (e) { body.innerHTML = `<p class="muted">Não foi possível listar as pessoas: ${esc(e.message || e)}</p>`; return; }
  const stages = sortedStages();
  const fmt = (iso) => iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';
  const fmtTs = (ts) => ts ? new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '';
  users.sort((a, b) => (b.lastSeen || '').localeCompare(a.lastSeen || ''));
  const admins = ((S.config || {}).admins || []).map(e => e.toLowerCase());
  const isAdm = (u) => admins.includes((u.email || '').toLowerCase());
  const seen = (u, st) => seesTrack(grants[u.uid], isAdm(u), st.track || 'core');
  const isLate = (u) => Object.values((u.summary || {}).stages || {}).some(x => x.overdue);
  const list = onlyLate ? users.filter(isLate) : users;
  const cell = (u, st) => { if (!seen(u, st)) return '<span class="muted">—</span>'; const s = u.summary || {}; const f = (s.finals || {})[st.id]; const sg = (s.stages || {})[st.id];
    if (sg?.complete) return `<span class="tag ok">Concluída${f ? ` · ${f.right}/${f.total}` : ''}</span>`;
    const pct = sg ? `${sg.pct}%` : '0%'; const late = sg?.overdue ? `<br><small class="late">atrasada desde ${fmtTs(sg.due)}</small>` : (sg?.due ? `<br><small class="muted">até ${fmtTs(sg.due)}</small>` : '');
    return `<span class="tag ${sg?.overdue ? 'no' : ''}">${pct}</span>${f && !f.passed ? `<br><small class="muted">prova ${f.right}/${f.total}</small>` : ''}${late}`; };
  const rows = list.map(u => { const s = u.summary || {}; return `<tr data-u="${u.uid}"><td><b>${esc(u.name || u.email)}</b><br><small>${esc(u.email)}</small></td><td>${roleLabel(grants[u.uid])}</td><td>${fmt(u.lastSeen)}</td><td><div class="pbar"><i style="width:${s.lessonsTotal ? 100 * (s.lessonsDone || 0) / s.lessonsTotal : 0}%"></i></div><small>${s.lessonsDone || 0} de ${s.lessonsTotal || 0}${s.minutes ? ` · ${s.minutes} min` : ''}</small></td><td>${s.quizAvg != null ? s.quizAvg + '%' : '—'}<br><small>${s.quizzesDone || 0} teste(s)</small></td>${stages.map(st => `<td>${cell(u, st)}</td>`).join('')}</tr>`; }).join('');
  const done = users.filter(u => u.summary && Object.values(u.summary.stages || {}).some(x => x.complete)).length;
  const late = users.filter(isLate).length;
  body.innerHTML = `<div class="adm-kpis"><div><b>${users.length}</b><span>pessoas entraram</span></div><div><b>${users.filter(u => (u.summary?.lessonsDone || 0) > 0).length}</b><span>começaram a estudar</span></div><div><b>${done}</b><span>concluíram ao menos 1 etapa</span></div><div><b class="${late ? 'late' : ''}">${late}</b><span>com etapa atrasada</span></div><div><b>${users.length ? Math.round(users.reduce((a, u) => a + (u.summary?.quizAvg || 0), 0) / users.length) : 0}%</b><span>média nos testes</span></div></div>
    ${grantsFail ? '<p class="late" id="grantsWarn">Não foi possível ler os papéis. Recarregue antes de alterar.</p>' : ''}
    <div class="adm-toolbar"><label class="chk"><input type="checkbox" id="fLate" ${onlyLate ? 'checked' : ''}> Só quem está atrasado</label><span class="sp"></span><button class="btn ghost sm" id="csvBtn">Exportar CSV</button></div>
    <div class="adm-tablewrap"><table class="adm-table"><thead><tr><th>Colaborador</th><th>Papel</th><th>Último acesso</th><th>Passos</th><th>Testes</th>${stages.map((st, i) => `<th>Etapa ${i + 1}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${5 + stages.length}" class="muted">${onlyLate ? 'Ninguém atrasado.' : 'Ninguém entrou ainda.'}</td></tr>`}</tbody></table></div>
    <p class="muted sm">Clique em uma pessoa para ver o detalhe por módulo e, se precisar, marcar um passo ou teste como concluído.</p><div id="admUser"></div>`;
  $('#fLate').onchange = (e) => { onlyLate = e.target.checked; paintPeople(body); };
  $('#csvBtn').onclick = () => {
    const head = ['Nome', 'E-mail', 'Papel', 'Último acesso', 'Passos concluídos', 'Passos total', 'Minutos estudados', 'Média testes %', ...stages.flatMap((st, i) => [`Etapa ${i + 1} %`, `Etapa ${i + 1} prova`, `Etapa ${i + 1} atrasada`])];
    const lines = users.map(u => { const s = u.summary || {}; return [u.name || '', u.email, roleLabel(grants[u.uid]), fmt(u.lastSeen), s.lessonsDone || 0, s.lessonsTotal || 0, s.minutes || 0, s.quizAvg ?? '', ...stages.flatMap(st => { const sg = (s.stages || {})[st.id]; const f = (s.finals || {})[st.id]; return [sg ? sg.pct : 0, f ? `${f.right}/${f.total}${f.passed ? ' aprovado' : ''}` : '', sg?.overdue ? 'sim' : 'não']; })]; });
    const csv = [head, ...lines].map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })); a.download = `treinamento-rendape-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  };
  $$('tr[data-u]', body).forEach(tr => tr.onclick = () => showUser(users.find(x => x.uid === tr.dataset.u)));
}
// Provas aprovadas de etapas antigas (legacyStages, fora do conteúdo atual), como em "Certificados anteriores" no app.
function legacyLine(fin) {
  const leg = C.legacyStages || {}; const cur = new Set(C.stages.map(st => st.id)); const ids = Object.keys(leg).filter(id => !cur.has(id));
  if (!ids.length) return '';
  const got = ids.filter(id => fin[id]?.passed).map(id => `${esc(leg[id])} (${fin[id].right}/${fin[id].total})`);
  return `<p class="sm" id="uLegacy"><b>Certificados anteriores:</b> ${got.length ? got.join(', ') : '<span class="muted">nenhum</span>'}</p>`;
}
async function showUser(u) {
  const stages = sortedStages(); const det = $('#admUser'); det.innerHTML = '<p class="muted">Carregando…</p>';
  const p = await S.backend.getUserProgress(u.uid);
  const g = await S.backend.getGrant(u.uid).catch(() => ({})) || {};
  const qb = { ...(g.quizBest || {}), ...(p.quizBest || {}) }, done = { ...(g.done || {}), ...(p.done || {}) }, fin = p.finals || {};
  const quizOf = (sec) => C.quizzes.find(x => x.sectionId === sec.id);
  det.innerHTML = `<div class="adm-user"><div class="ed-head"><span class="eyebrow">${esc(u.email)}</span><b>${esc(u.name || '')}</b><span class="ed-acts"><button class="btn ghost sm" id="uClose">Fechar</button></span></div>
    <label class="f role"><span class="k">Papel</span><select id="uRole">${[['', 'Sem papel'], ['sdr', 'SDR'], ['closer', 'Closer'], ['ambos', 'Os dois']].map(([v, t]) => `<option value="${v}" ${(g.role || '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select><small>A pessoa vê o núcleo e a trilha do papel. Trocar o papel não apaga o progresso.</small></label>
    <label class="chk unlock"><input type="checkbox" id="uUnlock" ${g.unlockAll ? 'checked' : ''}> Liberar tudo para esta pessoa (veterano): sem travas entre etapas e módulos</label>${((S.config || {}).unlockEmails || []).map(e => e.toLowerCase()).includes((u.email || '').toLowerCase()) ? '<p class="muted sm" id="uFree">Este e-mail está na lista de acesso livre (Configurações): já entra sem travas.</p>' : ''}
    ${stages.map((st, i) => `<h4>Etapa ${i + 1} · ${esc(st.title)} ${fin[st.id] ? `<span class="tag ${fin[st.id].passed ? 'ok' : 'no'}">Prova: ${fin[st.id].right}/${fin[st.id].total} · ${fin[st.id].attempts || 1} tentativa(s)</span>` : '<span class="tag">Prova não feita</span>'}</h4>
      ${st.sections.slice().sort((a, b) => a.order - b.order).map(sec => { const q = quizOf(sec); const ls = sec.lessons.slice().sort((a, b) => a.order - b.order).map(l => l.ref ? { ...(refOrigin(l)?.l || { title: l.ref }), id: l.ref } : l); const d = ls.filter(l => done[l.id]).length; const qok = q && (qb[q.id] || 0) >= Math.ceil(q.questions.length * 0.8);
        return `<details class="u-mod"><summary><span>${sec.title.replace(/<[^>]+>/g, '')}</span><span class="muted">${d}/${ls.length} passos${q ? ` · teste ${qb[q.id] != null ? `${qb[q.id]}/${q.questions.length}` : 'não feito'}${qok ? ' ✓' : ''}` : ''}</span></summary>
          <ul>${ls.map(l => `<li><span class="${done[l.id] ? 'ok' : ''}">${done[l.id] ? '✓ ' : ''}${esc(l.title)}</span>${done[l.id] ? `<small class="muted">${new Date(done[l.id]).toLocaleDateString('pt-BR')}</small>` : `<button class="btn ghost sm" data-mark="${l.id}">Marcar concluído</button>`}</li>`).join('')}
          ${q ? `<li><span class="${qok ? 'ok' : ''}">${qok ? '✓ ' : ''}Teste do módulo</span>${qok ? `<small class="muted">${qb[q.id]}/${q.questions.length}</small>` : `<button class="btn ghost sm" data-markq="${q.id}" data-n="${q.questions.length}">Marcar aprovado</button>`}</li>` : ''}</ul></details>`; }).join('')}`).join('')}
    ${legacyLine(fin)}${p.certName ? `<p class="muted sm">Nome no certificado: ${esc(p.certName)}</p>` : ''}${p.lastLesson || p.lastStep ? `<p class="muted sm">Último passo aberto: ${esc((p.lastStep || p.lastLesson).title)} em ${new Date((p.lastStep || p.lastLesson).at).toLocaleString('pt-BR')}</p>` : ''}</div>`;
  $('#uClose').onclick = () => { det.innerHTML = ''; };
  // Liberações ficam num documento próprio (grants), que a pessoa lê ao entrar: o admin não escreve no progresso privado de ninguém.
  const save = async (patch, repaint) => { try { await S.backend.setGrant(u.uid, patch); if (repaint && peopleBody) await paintPeople(peopleBody); showUser(u); } catch (e) { alert('Não foi possível salvar: ' + (e.message || e.code || e)); } };
  // O papel muda a coluna Papel e as células "—" da tabela: repinta a tabela e reabre o detalhe.
  $('#uRole').onchange = (ev) => save({ role: ev.target.value || null, roleAt: Date.now() }, true);
  $('#uUnlock').onchange = (ev) => save({ unlockAll: ev.target.checked });
  $$('[data-mark]', det).forEach(b => b.onclick = () => { if (!confirm('Marcar este passo como concluído para ' + (u.name || u.email) + '?')) return; save({ done: { ...(g.done || {}), [b.dataset.mark]: Date.now() } }); });
  $$('[data-markq]', det).forEach(b => b.onclick = () => { if (!confirm('Marcar o teste como aprovado para ' + (u.name || u.email) + '?')) return; save({ quizBest: { ...(g.quizBest || {}), [b.dataset.markq]: +b.dataset.n } }); });
  det.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

/* ================= Configurações ================= */
function paintConfig(body) {
  const cfg = S.config || {}; const di = cfg.dataInfo || {};
  body.innerHTML = `<section class="adm-edit" style="max-width:720px"><div class="ed-head"><span class="eyebrow">Configurações</span></div>
    <label class="f"><span class="k">Administradores (um e-mail por linha)</span><textarea id="cfgAdmins" rows="5">${esc((cfg.admins || []).join('\n'))}</textarea><small>Só e-mails @${esc((cfg.domain || 'rendape.com.br'))}. Quem está aqui vê este painel, edita conteúdo e acompanha as pessoas.</small></label>
    <label class="f"><span class="k">Acesso livre (um e-mail por linha)</span><textarea id="cfgUnlock" rows="4">${esc((cfg.unlockEmails || []).join('\n'))}</textarea><small>Quem entra com um destes e-mails navega por todas as etapas, módulos e provas sem travas, desde o primeiro login. As provas continuam contando nota. A trilha (SDR ou closer) segue o papel definido em Pessoas.</small></label>
    <label class="f"><span class="k">Período dos dados mostrados nos gráficos</span><input id="cfgPeriodo" type="text" value="${esc(di.periodo || '')}" placeholder="Ex.: jan–ago 2026"></label>
    <label class="f"><span class="k">Última atualização dos números</span><input id="cfgAtual" type="text" value="${esc(di.atualizado || '')}" placeholder="Ex.: 30/09/2026"></label>
    <button class="btn primary" id="cfgSave">Salvar configurações</button> <span class="muted sm" id="cfgMsg"></span></section>`;
  $('#cfgSave').onclick = async () => {
    const admins = $('#cfgAdmins').value.split('\n').map(x => x.trim().toLowerCase()).filter(Boolean);
    const bad = admins.filter(a => !a.endsWith('@' + (cfg.domain || 'rendape.com.br'))); if (bad.length) { alert('E-mails fora do domínio: ' + bad.join(', ')); return; }
    const unlockEmails = [...new Set($('#cfgUnlock').value.split('\n').map(x => x.trim().toLowerCase()).filter(Boolean))];
    const badU = unlockEmails.filter(a => !a.endsWith('@' + (cfg.domain || 'rendape.com.br'))); if (badU.length) { alert('E-mails fora do domínio no acesso livre: ' + badU.join(', ')); return; }
    if (!admins.includes(S.user.email) && !confirm('Seu e-mail não está na lista. Você perderá o acesso ao painel. Continuar?')) return;
    const n = { admins, unlockEmails, domain: cfg.domain || 'rendape.com.br', dataInfo: { periodo: $('#cfgPeriodo').value.trim(), atualizado: $('#cfgAtual').value.trim() } };
    try { await S.backend.saveConfig(n); S.config = { ...cfg, ...n }; $('#cfgMsg').textContent = 'Salvo.'; } catch (e) { $('#cfgMsg').textContent = 'Erro: ' + (e.message || e); }
  };
}
