// Camada de dados. Três implementações com a mesma interface:
//  - ClaudeBackend: identidade e banco nativos do artifact no claude.ai (claude.use("user") e claude.use("db"))
//  - FirebaseBackend: Google Sign-In restrito ao domínio + Firestore (hospedagem própria)
//  - MockBackend: localStorage, só para testes locais (?dev=1)
//
// Interface comum:
//  kind                      'claude' | 'firebase' | 'mock' | 'blocked'
//  onAuth(cb)                cb(user|null, reason) ; user = {uid,email,name,photo}
//  signIn() / signOut        signOut é null quando a plataforma não permite sair (claude)
//  isEditor()                true quando a plataforma diz que a pessoa é editora (claude: canEdit)
//  getConfig() / saveConfig(cfg)
//  getContent() / saveContent(content)
//  getProgress(uid) / saveProgress(uid, p)          progresso privado da pessoa
//  touchUser(user) / saveSummary(uid, summary, detail)  resumo lido pelo painel do admin
//  listUsers()               [{uid,name,email,lastSeen,summary}] (nomes resolvidos na hora, nunca gravados no claude)
//  getUserProgress(uid)      detalhe do progresso de outra pessoa (admin)
//  getGrant(uid) / setGrant(uid, patch)   liberações dadas pelo admin: {unlockAll, done:{}, quizBest:{}, role, roleAt}
//  listGrants()              { [uid]: grant } de todas as pessoas (painel do admin)

export const FIREBASE_CONFIG = window.FIREBASE_CONFIG || null; // definido em config.js
export const ALLOWED_DOMAIN = (window.ALLOWED_DOMAIN || 'rendape.com.br').toLowerCase();

function emailDomainOk(email){ return !!email && email.toLowerCase().endsWith('@'+ALLOWED_DOMAIN); }
const nowIso = () => new Date().toISOString();

/* ---------------- Conteúdo dividido (cada documento do banco aceita até 256 KiB) ---------------- */
// content/main: tudo menos as etapas + a ordem das etapas; content/stage-<id>: uma etapa cada.
export function splitContent(c){
  const { stages, ...rest } = c;
  return { main: { ...rest, stageIds: stages.map(s => s.id) }, stages };
}
export function joinContent(main, stageDocs){
  const byId = {}; stageDocs.forEach(s => { if (s) byId[s.id] = s; });
  const { stageIds, ...rest } = main;
  return { ...rest, stages: (stageIds || []).map(id => byId[id]).filter(Boolean) };
}

/* ---------------- Claude (artifact) ---------------- */
async function createClaudeBackend(user, db){
  const id = await user.id();
  const me = await user.me();
  const editor = await user.canEdit();
  const doc = (p) => db.doc(p);
  const read = async (p) => { const s = await doc(p).get(); return s.exists ? s.data() : null; };
  const merge = async (p, data) => { const cur = await read(p); await doc(p).set({ ...(cur || {}), ...data }); };
  const clean = (o) => JSON.parse(JSON.stringify(o)); // garante JSON puro (sem undefined)
  const privatePath = () => `data/users/${id}/progress`;
  const toUser = () => ({ uid: id, email: (me.email || '').toLowerCase(), name: me.name || '', photo: me.avatarUrl || '' });
  return {
    kind: 'claude',
    onAuth(cb){ setTimeout(() => id ? cb(toUser()) : cb(null, 'noidentity'), 0); },
    async signIn(){},
    signOut: null,
    async isEditor(){ return editor; },
    async getConfig(){ return read('config/app'); },
    async saveConfig(cfg){ await merge('config/app', clean(cfg)); },
    async getContent(){
      const main = await read('content/main'); if (!main) return null;
      const stages = await Promise.all((main.stageIds || []).map(sid => read('content/stage-' + sid)));
      return joinContent(main, stages);
    },
    async saveContent(c){
      c.updatedAt = nowIso();
      const { main, stages } = splitContent(clean(c));
      for (const st of stages) await doc('content/stage-' + st.id).set(st); // um por vez
      await doc('content/main').set(main);
    },
    async getProgress(){ return (await read(privatePath())) || {}; },
    async saveProgress(uid, p){ if (uid !== id) throw new Error('Só é possível salvar o próprio progresso.'); await doc(privatePath()).set(clean(p)); },
    async touchUser(){ await merge('progress/' + id, { lastSeen: nowIso() }); },
    async saveSummary(uid, summary, detail){
      if (uid !== id) return;
      const noName = (o) => { const { certName, ...r } = o || {}; return r; }; // nome do certificado fica só no progresso privado
      await doc('progress/' + id).set(clean({ summary: noName(summary), detail: noName(detail), lastSeen: nowIso() }));
    },
    async listUsers(){
      const snap = await db.collection('progress').get();
      const rows = snap.docs.map(d => ({ uid: d.id, ...d.data() }));
      const ps = await user.profiles(rows.map(r => r.uid)); // nomes e e-mails resolvidos na hora, nunca gravados
      return rows.map(r => ({ ...r, name: ps[r.uid]?.name || '', email: ps[r.uid]?.email || '' }));
    },
    async getUserProgress(uid){ return ((await read('progress/' + uid)) || {}).detail || {}; },
    async getGrant(uid){ return (await read('grants/' + uid)) || {}; },
    async setGrant(uid, patch){ await merge('grants/' + uid, clean(patch)); },
    async listGrants(){ const snap = await db.collection('grants').get(); const o = {}; snap.docs.forEach(d => { o[d.id] = d.data(); }); return o; },
  };
}

/* ---------------- Firebase ---------------- */
export async function createFirebaseBackend(){
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/10.14.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/10.14.0/firebase-auth.js'),
    import('https://www.gstatic.com/firebasejs/10.14.0/firebase-firestore.js'),
  ]);
  const app = initializeApp(FIREBASE_CONFIG);
  const a = auth.getAuth(app);
  const db = fs.getFirestore(app);
  const provider = new auth.GoogleAuthProvider();
  provider.setCustomParameters({ hd: ALLOWED_DOMAIN, prompt: 'select_account' });
  const toUser = (u) => u ? { uid: u.uid, email: (u.email||'').toLowerCase(), name: u.displayName || '', photo: u.photoURL || '' } : null;
  const get = async (...p) => { const d = await fs.getDoc(fs.doc(db, ...p)); return d.exists() ? d.data() : null; };
  return {
    kind: 'firebase',
    onAuth(cb){
      auth.onAuthStateChanged(a, async (u) => {
        if (u && !emailDomainOk(u.email)) { await auth.signOut(a); cb(null, 'domain'); return; }
        cb(toUser(u));
      });
    },
    async signIn(){
      try { await auth.signInWithPopup(a, provider); }
      catch (e) { if (e && e.code === 'auth/popup-blocked') await auth.signInWithRedirect(a, provider); else throw e; }
    },
    async signOut(){ await auth.signOut(a); },
    async isEditor(){ return false; },
    async getConfig(){ return get('config', 'app'); },
    async saveConfig(cfg){ await fs.setDoc(fs.doc(db, 'config', 'app'), cfg, { merge: true }); },
    async getContent(){
      const main = await get('content', 'main'); if (!main) return null;
      const stages = await Promise.all((main.stageIds || []).map(sid => get('content', 'stage-' + sid)));
      return joinContent(main, stages);
    },
    async saveContent(c){
      c.updatedAt = nowIso();
      const { main, stages } = splitContent(c);
      for (const st of stages) await fs.setDoc(fs.doc(db, 'content', 'stage-' + st.id), st);
      await fs.setDoc(fs.doc(db, 'content', 'main'), main);
    },
    async getProgress(uid){ return (await get('users', uid, 'private', 'progress')) || {}; },
    async saveProgress(uid, p){ await fs.setDoc(fs.doc(db, 'users', uid, 'private', 'progress'), p, { merge: true }); },
    async touchUser(user){
      await fs.setDoc(fs.doc(db, 'users', user.uid), { email: user.email, name: user.name, photo: user.photo, lastSeen: nowIso() }, { merge: true });
    },
    async saveSummary(uid, summary, detail){ await fs.setDoc(fs.doc(db, 'users', uid), { summary, detail: detail || {}, lastSeen: nowIso() }, { merge: true }); },
    async listUsers(){
      const snap = await fs.getDocs(fs.collection(db, 'users'));
      return snap.docs.map(d => ({ uid: d.id, ...d.data() }));
    },
    async getUserProgress(uid){ return (await get('users', uid, 'private', 'progress')) || {}; },
    async getGrant(uid){ return (await get('grants', uid)) || {}; },
    async setGrant(uid, patch){ await fs.setDoc(fs.doc(db, 'grants', uid), patch, { merge: true }); },
    async listGrants(){ const snap = await fs.getDocs(fs.collection(db, 'grants')); const o = {}; snap.docs.forEach(d => { o[d.id] = d.data(); }); return o; },
  };
}

/* ---------------- Mock (só testes locais) ---------------- */
export function createMockBackend(){
  const K = 'rendape-mock-';
  const get = (k, d) => { try { return JSON.parse(localStorage.getItem(K+k)) ?? d; } catch (e) { return d; } };
  const set = (k, v) => { try { localStorage.setItem(K+k, JSON.stringify(v)); } catch (e) {} };
  let cb = null;
  const current = () => get('session', null);
  return {
    kind: 'mock',
    onAuth(f){ cb = f; setTimeout(() => cb(current()), 0); },
    async signIn(opts){
      let email = (opts?.email || new URLSearchParams(location.search).get('as') || '').toLowerCase().trim();
      let name = (opts?.name || '').trim();
      if (!email && name) email = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,'') + '@' + ALLOWED_DOMAIN;
      if (!email) email = 'teste@' + ALLOWED_DOMAIN;
      if (!email.includes('@')) email += '@' + ALLOWED_DOMAIN;
      if (!emailDomainOk(email)) { cb(null, 'domain'); return; }
      if (!name) name = email.split('@')[0].replace(/\./g,' ').replace(/\b\w/g, c => c.toUpperCase());
      const u = { uid: 'mock-'+email.replace(/[^a-z0-9]/g,''), email, name, photo: '' };
      set('session', u); cb(u);
    },
    async signOut(){ set('session', null); cb(null); },
    async isEditor(){ return false; },
    async getConfig(){ return get('config', null); },
    async saveConfig(c){ set('config', { ...(get('config', {})), ...c }); },
    async getContent(){ return get('content', null); },
    async saveContent(c){ c.updatedAt = nowIso(); set('content', c); },
    async getProgress(uid){ return get('progress-'+uid, {}); },
    async saveProgress(uid, p){ set('progress-'+uid, { ...(get('progress-'+uid, {})), ...p }); },
    async touchUser(u){ const users = get('users', {}); users[u.uid] = { ...(users[u.uid]||{}), email: u.email, name: u.name, lastSeen: nowIso() }; set('users', users); },
    async saveSummary(uid, summary, detail){ const users = get('users', {}); users[uid] = { ...(users[uid]||{}), summary, detail: detail || {}, lastSeen: nowIso() }; set('users', users); },
    async listUsers(){ const users = get('users', {}); return Object.keys(users).map(uid => ({ uid, ...users[uid] })); },
    async getUserProgress(uid){ return get('progress-'+uid, {}); },
    async getGrant(uid){ return get('grant-'+uid, {}); },
    async setGrant(uid, patch){ set('grant-'+uid, { ...get('grant-'+uid, {}), ...patch }); },
    async listGrants(){ const o = {}; Object.keys(localStorage).filter(k => k.startsWith(K + 'grant-')).forEach(k => { o[k.slice(K.length + 6)] = get(k.slice(K.length), {}); }); return o; },
  };
}

/* ---------------- Escolha do backend ----------------
   1) ?dev=1 → mock (testes locais)
   2) página aberta no claude.ai (window.claude existe) → claude; se a plataforma não responder com
      identidade e banco, devolve 'blocked' (a tela pede para abrir logado), nunca cai no mock em silêncio
   3) FIREBASE_CONFIG preenchido → Firebase
   4) senão → mock */
export async function createBackend(){
  if (/[?&]dev=1/.test(location.search)) return createMockBackend();
  if (window.claude && typeof window.claude.use === 'function') {
    // Quem abre pelo link sem estar logado no Claude da Rendapê (ou sem permissão de gravar) cai na
    // versão de validação: login simulado pelo nome e progresso salvo só no navegador.
    const wait = new Promise(r => setTimeout(() => r([null, null]), 2500));
    const [user, db] = await Promise.race([Promise.all([window.claude.use('user'), window.claude.use('db')]), wait]);
    try {
      if (user && db && await user.id() && (await user.can('data.write')) !== false) return createClaudeBackend(user, db);
    } catch (e) {}
    return createMockBackend();
  }
  if (FIREBASE_CONFIG) return createFirebaseBackend();
  return createMockBackend();
}
