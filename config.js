// Configuração do Firebase. Cole aqui o objeto firebaseConfig do console do Firebase
// (Configurações do projeto > Seus apps > Web). Projeto: rendape-treinamento (org rendape.com.br).
// Não é senha: a proteção dos dados está em firestore.rules. Com ?dev=1 o site roda em modo de teste.
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyBMTtOStQ19tGUdtRN5UaS9M9n_aOr3hmw",
  authDomain: "rendape-treinamento.firebaseapp.com",
  projectId: "rendape-treinamento",
  storageBucket: "rendape-treinamento.firebasestorage.app",
  messagingSenderId: "626790078702",
  appId: "1:626790078702:web:f39ef58815ec94baa1bbff"
};
window.ALLOWED_DOMAIN = 'rendape.com.br';
// Admins iniciais. Usados na primeira entrada para criar o documento config/app;
// depois a lista é gerida em Painel do admin → Configurações.
window.DEFAULT_ADMINS = [
  'marcos.roberto@rendape.com.br',
  'marketing@rendape.com.br',
  // Coordenação comercial: inclua aqui o e-mail, por exemplo 'nome.sobrenome@rendape.com.br',
];
// No claude.ai, quem é Editor do artifact também é admin, mesmo fora desta lista.
// Atenção: para salvar conteúdo e ver o time no claude.ai, o admin precisa ser Editor do artifact
// (menu Compartilhar). Estar só nesta lista mostra o painel, mas o banco recusa a gravação.
