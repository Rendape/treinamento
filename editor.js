// Editor visual de blocos: lista com pré-visualização, cardápio de blocos da marca e painel de propriedades.
import { TYPES, GROUPS, CHART_KINDS, PALETTE, GRADIENTS, ICONS, renderBlock, blocksToHtml, newBlock, htmlToBlocks, LEGACY_CHARTS, specialFields, specialApply, specialItems, specialItemOp, esc, rich } from './blocks.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const icon = (id) => `<svg class="pg" aria-hidden="true" style="width:22px;height:22px"><use href="#${id}"></use></svg>`;

export function mountBlockEditor(container, lesson, opts = {}) {
  if (!lesson.blocks || !lesson.blocks.length) lesson.blocks = htmlToBlocks(lesson.html || '', { lessonId: lesson.id, charts: LEGACY_CHARTS });
  const st = { sel: null, menuAt: null };
  container.innerHTML = `<div class="be"><div class="be-canvas"><div class="be-list" id="beList"></div></div><aside class="be-panel" id="bePanel"></aside></div>`;
  const list = $('#beList', container), panel = $('#bePanel', container);
  const commit = () => { lesson.html = blocksToHtml(lesson.blocks); opts.onChange?.(); };

  /* ---------- lista ---------- */
  function paintList() {
    list.innerHTML = lesson.blocks.map((b, i) => `${insertBtn(i)}<div class="be-block ${st.sel === b.id ? 'on' : ''}" data-id="${b.id}" draggable="true">
      <div class="be-tools"><span class="be-type">${esc(typeLabel(b))}</span><span class="sp"></span><button data-op="up" title="Subir" ${i === 0 ? 'disabled' : ''}>↑</button><button data-op="down" title="Descer" ${i === lesson.blocks.length - 1 ? 'disabled' : ''}>↓</button><button data-op="dup" title="Duplicar">⧉</button><button data-op="del" title="Excluir">✕</button></div>
      <div class="be-prev"><div class="lbody">${renderBlock(b)}</div></div></div>`).join('') + insertBtn(lesson.blocks.length) + (lesson.blocks.length ? '' : '<p class="muted sm" style="text-align:center;padding:20px">Este passo está vazio. Clique em "+ Adicionar bloco".</p>');
    $$('.be-block', list).forEach(el => {
      el.addEventListener('click', (e) => { if (e.target.closest('.be-tools button')) return; select(el.dataset.id); });
      $$('.be-tools button', el).forEach(b => b.onclick = (e) => { e.stopPropagation(); op(el.dataset.id, b.dataset.op); });
      el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', el.dataset.id); el.classList.add('drag'); });
      el.addEventListener('dragend', () => el.classList.remove('drag'));
      el.addEventListener('dragover', (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); el.classList.toggle('over-top', e.clientY < r.top + r.height / 2); el.classList.toggle('over-bot', e.clientY >= r.top + r.height / 2); });
      el.addEventListener('dragleave', () => el.classList.remove('over-top', 'over-bot'));
      el.addEventListener('drop', (e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); const before = el.classList.contains('over-top'); el.classList.remove('over-top', 'over-bot'); if (!id || id === el.dataset.id) return; const from = lesson.blocks.findIndex(b => b.id === id); const [b] = lesson.blocks.splice(from, 1); let to = lesson.blocks.findIndex(x => x.id === el.dataset.id); if (!before) to++; lesson.blocks.splice(to, 0, b); commit(); paintList(); });
    });
    $$('.be-ins', list).forEach(b => b.onclick = () => openMenu(+b.dataset.at, b));
  }
  const insertBtn = (i) => `<div class="be-insert"><button class="be-ins" data-at="${i}" type="button">+ Adicionar bloco</button></div>`;
  const typeLabel = (b) => b.type === 'chart' ? 'Gráfico · ' + (CHART_KINDS[b.props.kind]?.label || '') : b.type === 'special' ? (b.props.label || 'Bloco especial') : TYPES[b.type]?.label || b.type;
  function op(id, what) {
    const i = lesson.blocks.findIndex(b => b.id === id); const b = lesson.blocks[i];
    if (what === 'up' && i > 0) { lesson.blocks.splice(i, 1); lesson.blocks.splice(i - 1, 0, b); }
    else if (what === 'down' && i < lesson.blocks.length - 1) { lesson.blocks.splice(i, 1); lesson.blocks.splice(i + 1, 0, b); }
    else if (what === 'dup') { const c = JSON.parse(JSON.stringify(b)); c.id = newBlock('heading').id; lesson.blocks.splice(i + 1, 0, c); st.sel = c.id; }
    else if (what === 'del') { if (!confirm('Excluir este bloco?')) return; lesson.blocks.splice(i, 1); if (st.sel === id) st.sel = null; }
    commit(); paintList(); paintPanel();
  }
  function select(id) { st.sel = id; $$('.be-block', list).forEach(el => el.classList.toggle('on', el.dataset.id === id)); paintPanel(); }
  function refreshBlock(b) { const el = $(`.be-block[data-id="${b.id}"] .lbody`, list); if (el) el.innerHTML = renderBlock(b); const t = $(`.be-block[data-id="${b.id}"] .be-type`, list); if (t) t.textContent = typeLabel(b); commit(); }

  /* ---------- cardápio ---------- */
  function openMenu(at, anchor) {
    closeMenu();
    const m = document.createElement('div'); m.className = 'be-menu'; m.id = 'beMenu';
    m.innerHTML = `<div class="be-menu-h"><b>Adicionar bloco</b><button type="button" class="x" aria-label="Fechar">✕</button></div>` + GROUPS.map(g => { const types = Object.entries(TYPES).filter(([k, t]) => t.group === g && k !== 'special'); if (!types.length) return ''; return `<div class="be-g"><span class="k">${g}</span><div class="be-opts">${types.map(([k, t]) => k === 'chart' ? Object.entries(CHART_KINDS).map(([ck, c]) => `<button type="button" data-type="chart" data-kind="${ck}">${esc(c.label)}</button>`).join('') : `<button type="button" data-type="${k}">${esc(t.label)}</button>`).join('')}</div></div>`; }).join('');
    anchor.closest('.be-insert').appendChild(m);
    $('.x', m).onclick = closeMenu;
    $$('[data-type]', m).forEach(b => b.onclick = () => { const nb = newBlock(b.dataset.type); if (b.dataset.kind) nb.props = chartDefault(b.dataset.kind); lesson.blocks.splice(at, 0, nb); st.sel = nb.id; closeMenu(); commit(); paintList(); paintPanel(); $(`.be-block[data-id="${nb.id}"]`, list)?.scrollIntoView({ block: 'center' }); });
    setTimeout(() => document.addEventListener('click', outside), 0);
  }
  const outside = (e) => { if (!e.target.closest('#beMenu')) closeMenu(); };
  function closeMenu() { $('#beMenu', container)?.remove(); document.removeEventListener('click', outside); }
  function chartDefault(kind) {
    const d = { kind, size: 'md', caption: '' };
    if (kind === 'units') Object.assign(d, { hi: 95, left: '95 em cada 100', right: '5', color: 'roxo' });
    if (kind === 'band') Object.assign(d, { min: 0, max: 100, step: 20, unit: '{v}', div: 1, items: [{ from: 20, to: 60, label: 'faixa principal', color: 'roxo-300' }] });
    if (kind === 'segments') Object.assign(d, { items: [{ value: 30, top: '30 s', label: 'Abertura', color: 'roxo-700' }, { value: 45, top: '45 s', label: 'Virada', color: 'roxo' }, { value: 15, top: '15 s', label: 'Pergunta', color: 'roxo-200' }] });
    if (kind === 'mix') Object.assign(d, { foot: '', items: [{ label: 'Grupo A', a: 10, b: 30, sub: '', dark: 'roxo-700', light: 'roxo-300' }, { label: 'Grupo B', a: 5, b: 15, sub: '', dark: 'roxo-600', light: 'roxo-200' }] });
    if (kind === 'squares') Object.assign(d, { foot: '', items: [{ value: 19, inside: '19 m²', label: 'Studio', price: 'R$ 2.441', suffix: '/mês', l1: '', l2: '', grad: 'gRoxoL' }, { value: 26, inside: '26 m²', label: '1 quarto', price: 'R$ 3.347', suffix: '/mês', l1: '', l2: '', grad: 'gRoxo' }] });
    if (kind === 'bars3d') Object.assign(d, { meta: '', metaLabel: '', foot: '', items: [{ value: 10, top: '', label: 'A', sub: '', grad: 'gRoxoD' }, { value: 20, top: '', label: 'B', sub: '', grad: 'gRoxo' }, { value: 30, top: '', label: 'C', sub: '', grad: 'gRoxoL' }] });
    if (kind === 'funnel') Object.assign(d, { items: [{ value: '400', label: 'leads', sub: '' }, { value: '120', label: 'agendamentos', sub: '30%' }, { value: '60', label: 'reuniões', sub: '50%' }, { value: '6', label: 'vendas', sub: '10%' }] });
    if (kind === 'daily') Object.assign(d, { meta: 18, metaLabel: '18 POR DIA', items: [{ value: 11, label: '19/09', sub: 'sáb' }, { value: 21, label: '20/09', sub: 'dom' }, { value: 13, label: '21/09', sub: 'seg' }] });
    return d;
  }

  /* ---------- painel ---------- */
  function paintPanel() {
    const b = lesson.blocks.find(x => x.id === st.sel);
    if (!b) { panel.innerHTML = `<div class="be-empty"><span class="k">Propriedades</span><p class="muted sm">Clique em um bloco à esquerda para editar. Arraste pelo bloco para mudar a ordem. Use "+ Adicionar bloco" para inserir cards, destaques, gráficos e outros elementos da marca.</p></div>`; return; }
    panel.innerHTML = `<div class="be-ph"><span class="k">Bloco</span><b>${esc(typeLabel(b))}</b></div><div class="be-fields" id="beFields"></div>`;
    const box = $('#beFields', panel);
    if (b.type === 'special') return paintSpecial(b, box);
    let fields = TYPES[b.type].fields;
    if (b.type === 'chart') {
      fields = [{ key: 'kind', label: 'Tipo de gráfico', kind: 'select', options: Object.entries(CHART_KINDS).map(([k, c]) => [k, c.label]) }, { key: 'size', label: 'Tamanho', kind: 'select', options: [['md', 'Largura total'], ['sm', 'Reduzido']] }, { key: 'caption', label: 'Legenda abaixo (opcional)', kind: 'text' }, ...(CHART_KINDS[b.props.kind]?.fields || [])];
    }
    fields.forEach(f => box.appendChild(fieldEl(f, b.props, () => { refreshBlock(b); if (f.key === 'kind') paintPanel(); })));
  }
  function fieldEl(f, obj, onChange) {
    const w = document.createElement('div'); w.className = 'be-f';
    const v = obj[f.key];
    if (f.kind === 'items') {
      obj[f.key] = obj[f.key] || [];
      w.innerHTML = `<span class="k">${esc(f.label)}</span><div class="be-items"></div><button type="button" class="btn ghost sm add">+ Adicionar</button>`;
      const paintItems = () => { const c = $('.be-items', w); c.innerHTML = ''; obj[f.key].forEach((it, i) => { const card = document.createElement('details'); card.className = 'be-item'; card.open = obj[f.key].length <= 3 || i === obj[f.key].length - 1 && it.__new; delete it.__new; const name = it.title || it.label || it.head || it.t || it.text || it.value || it.L || (typeof it.html === 'string' ? it.html.replace(/<[^>]+>/g, '').slice(0, 30) : '') || `Item ${i + 1}`; card.innerHTML = `<summary><span>${i + 1}. ${esc(String(name)).slice(0, 36)}</span><span class="ops"><button type="button" data-o="up" title="Subir" ${i === 0 ? 'disabled' : ''}>↑</button><button type="button" data-o="down" title="Descer" ${i === obj[f.key].length - 1 ? 'disabled' : ''}>↓</button><button type="button" data-o="dup" title="Duplicar">⧉</button><button type="button" data-o="del" title="Remover">✕</button></span></summary><div class="be-item-f"></div>`; const inner = $('.be-item-f', card); f.item.forEach(sf => inner.appendChild(fieldEl(sf, it, () => { onChange(); const s = $('summary > span', card); const nm = it.title || it.label || it.head || it.t || it.text || it.value || it.L || ''; if (nm) s.textContent = `${i + 1}. ${String(nm).slice(0, 36)}`; }))); $$('.ops button', card).forEach(bt => bt.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const arr = obj[f.key]; if (bt.dataset.o === 'del') { if (arr.length <= 1 && !confirm('Remover o último item?')) return; arr.splice(i, 1); } else if (bt.dataset.o === 'dup') arr.splice(i + 1, 0, JSON.parse(JSON.stringify(it))); else if (bt.dataset.o === 'up') { arr.splice(i, 1); arr.splice(i - 1, 0, it); } else if (bt.dataset.o === 'down') { arr.splice(i, 1); arr.splice(i + 1, 0, it); } onChange(); paintItems(); }); c.appendChild(card); }); };
      paintItems();
      $('.add', w).onclick = () => { const arr = obj[f.key]; const base = arr[arr.length - 1]; const it = base ? JSON.parse(JSON.stringify(base)) : {}; f.item.forEach(sf => { if (sf.kind === 'text' || sf.kind === 'rich' || sf.kind === 'textarea') it[sf.key] = ''; }); it.__new = true; arr.push(it); onChange(); paintItems(); };
      return w;
    }
    w.innerHTML = `<label class="k">${esc(f.label)}</label>`;
    if (f.kind === 'text' || f.kind === 'number') { const i = document.createElement('input'); i.type = f.kind === 'number' ? 'number' : 'text'; i.step = 'any'; i.value = v ?? ''; i.oninput = () => { obj[f.key] = f.kind === 'number' ? (i.value === '' ? '' : +i.value) : i.value; onChange(); }; w.appendChild(i); }
    else if (f.kind === 'textarea') { const t = document.createElement('textarea'); t.rows = 4; t.value = v ?? ''; t.oninput = () => { obj[f.key] = t.value; onChange(); }; w.appendChild(t); }
    else if (f.kind === 'rich') { const bar = document.createElement('div'); bar.className = 'be-rt'; bar.innerHTML = '<button type="button" data-c="bold"><b>B</b></button><button type="button" data-c="italic"><i>I</i></button>'; const d = document.createElement('div'); d.className = 'be-rich'; d.contentEditable = 'true'; d.innerHTML = rich(v ?? ''); const clean = () => rich(d.innerHTML.replace(/<(div|p)[^>]*>/gi, '<br>').replace(/<\/(div|p)>/gi, '')).replace(/^(<br>)+/, '').replace(/(<br>)+$/, ''); d.oninput = () => { obj[f.key] = clean(); onChange(); }; d.onpaste = (e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }; $$('button', bar).forEach(bt => bt.onmousedown = (e) => { e.preventDefault(); document.execCommand(bt.dataset.c); obj[f.key] = clean(); onChange(); }); w.appendChild(bar); w.appendChild(d); }
    else if (f.kind === 'select') { const s = document.createElement('select'); f.options.forEach(([val, lab]) => { const o = document.createElement('option'); o.value = val; o.textContent = lab; if (String(val) === String(v ?? '')) o.selected = true; s.appendChild(o); }); s.onchange = () => { obj[f.key] = isNaN(+s.value) || s.value === '' ? s.value : +s.value; onChange(); }; w.appendChild(s); }
    else if (f.kind === 'toggle') { w.innerHTML = `<label class="chk"><input type="checkbox" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`; $('input', w).onchange = (e) => { obj[f.key] = e.target.checked; onChange(); }; }
    else if (f.kind === 'icon') { const g = document.createElement('div'); g.className = 'be-icons'; g.innerHTML = `<button type="button" data-i="" class="${!v ? 'on' : ''}" title="Sem ícone">—</button>` + ICONS.map(ic => `<button type="button" data-i="${ic.id}" class="${v === ic.id ? 'on' : ''}" title="${ic.label}">${icon(ic.id)}</button>`).join(''); $$('button', g).forEach(bt => bt.onclick = () => { obj[f.key] = bt.dataset.i; $$('button', g).forEach(x => x.classList.toggle('on', x === bt)); onChange(); }); w.appendChild(g); }
    else if (f.kind === 'color') { const g = document.createElement('div'); g.className = 'be-sw'; g.innerHTML = PALETTE.map(c => `<button type="button" data-c="${c.id}" class="${v === c.id ? 'on' : ''}" title="${c.label}" style="background:${c.hex}"></button>`).join(''); $$('button', g).forEach(bt => bt.onclick = () => { obj[f.key] = bt.dataset.c; $$('button', g).forEach(x => x.classList.toggle('on', x === bt)); onChange(); }); w.appendChild(g); }
    else if (f.kind === 'gradient') { const g = document.createElement('div'); g.className = 'be-sw'; const bg = { gRoxo: 'linear-gradient(180deg,#A48DE8,#4E3A94)', gRoxoL: 'linear-gradient(180deg,#D2C6F2,#6249B4)', gRoxoD: 'linear-gradient(180deg,#9B86E3,#4E3A94)', gAmber: 'linear-gradient(180deg,#F5CF86,#A86F1F)' }; g.innerHTML = GRADIENTS.map(c => `<button type="button" data-c="${c.id}" class="${v === c.id ? 'on' : ''}" title="${c.label}" style="background:${bg[c.id]}"></button>`).join(''); $$('button', g).forEach(bt => bt.onclick = () => { obj[f.key] = bt.dataset.c; $$('button', g).forEach(x => x.classList.toggle('on', x === bt)); onChange(); }); w.appendChild(g); }
    return w;
  }
  function paintSpecial(b, box) {
    const fields = specialFields(b.props.html); const items = specialItems(b.props.html);
    box.innerHTML = `<p class="muted sm">Este bloco tem um desenho próprio da marca. Você edita os textos e ícones; a estrutura fica igual.</p>`;
    if (items) { const w = document.createElement('div'); w.className = 'be-f'; w.innerHTML = `<span class="k">Itens</span><div class="be-items">${items.map((n, i) => `<div class="be-sitem"><span>${i + 1}. ${esc(n)}</span><span class="ops"><button type="button" data-o="up" ${i === 0 ? 'disabled' : ''}>↑</button><button type="button" data-o="down" ${i === items.length - 1 ? 'disabled' : ''}>↓</button><button type="button" data-o="dup" title="Duplicar">⧉</button><button type="button" data-o="del" title="Remover">✕</button></span></div>`).join('')}</div>`; $$('.be-sitem', w).forEach((row, i) => $$('button', row).forEach(bt => bt.onclick = () => { if (bt.dataset.o === 'del' && !confirm('Remover este item?')) return; b.props.html = specialItemOp(b.props.html, i, bt.dataset.o); refreshBlock(b); paintPanel(); })); box.appendChild(w); }
    const changes = {};
    fields.forEach(f => { const w = document.createElement('div'); w.className = 'be-f';
      if (f.kind === 'icon') { w.innerHTML = `<label class="k">Ícone</label>`; const g = document.createElement('div'); g.className = 'be-icons'; g.innerHTML = ICONS.map(ic => `<button type="button" data-i="${ic.id}" class="${f.value === ic.id ? 'on' : ''}" title="${ic.label}">${icon(ic.id)}</button>`).join(''); $$('button', g).forEach(bt => bt.onclick = () => { changes[f.idx] = bt.dataset.i; $$('button', g).forEach(x => x.classList.toggle('on', x === bt)); b.props.html = specialApply(b.props.html, changes); refreshBlock(b); }); w.appendChild(g); }
      else { const long = f.value.length > 60; w.innerHTML = `<label class="k">${esc(labelFor(f.label))}</label>`; const i = document.createElement(long ? 'textarea' : 'input'); if (long) i.rows = 3; else i.type = 'text'; i.value = f.value.trim(); i.oninput = () => { changes[f.idx] = f.value.replace(f.value.trim(), i.value); b.props.html = specialApply(b.props.html, changes); refreshBlock(b); }; w.appendChild(i); }
      box.appendChild(w); });
  }
  const labelFor = (tag) => ({ h4: 'Título', b: 'Destaque', lbl: 'Rótulo', k: 'Rótulo', pill: 'Etiqueta', tag: 'Etiqueta', hook: 'Frase-gancho', opens: 'Frase que abre', scene: 'Cena', p: 'Texto', span: 'Texto', li: 'Item', td: 'Célula', th: 'Cabeçalho', i: 'Exemplo', pre: 'Mensagem' }[tag] || 'Texto');

  paintList(); paintPanel();
  return { refresh: () => { paintList(); paintPanel(); } };
}
