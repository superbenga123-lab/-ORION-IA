/* ==========================================================================
   ORION IA — Protótipo no padrão GitHub Copilot
   JavaScript puro — interação de demonstração
   ========================================================================== */

(function () {
  'use strict';

  // ==================== REFERÊNCIAS DOM ====================
  const els = {
    contentTitle: document.getElementById('content-title'),
    contentMeta: document.getElementById('content-meta'),
    contentTabs: document.getElementById('content-tabs'),
    contentMain: document.getElementById('content-main'),
    sidePanel: document.getElementById('side-panel'),
    sideTitle: document.getElementById('side-title'),
    sideSub: document.getElementById('side-sub'),
    sideContent: document.getElementById('side-content'),
    topTabs: document.querySelectorAll('.top-tab'),
    navItems: document.querySelectorAll('.nav-item'),
    settingsModal: document.getElementById('settings-modal'),
    settingsClose: document.getElementById('settings-close'),
    settingsSave: document.getElementById('settings-save'),
    settingsCancel: document.getElementById('settings-cancel'),
    menuBtn: document.querySelector('.icon-btn.menu'),
  };

  let activePanel = 'conversa';

  // ==================== DADOS DEMONSTRATIVOS ====================
  const historicoConversa = [
    { autor: 'agente', texto: 'Olá! Sou o Agente ORION Geral. Como posso ajudar você hoje?' },
    { autor: 'usuario', texto: 'Quero criar uma interface inspirada no Copilot' },
    { autor: 'agente', texto: 'Entendido. Vou te ajudar com a estrutura da interface, navegação e componentes.' },
  ];

  const tarefasPlano = [
    { id: 1, titulo: 'Criar interface ORION', status: 'concluida', prioridade: 'Alta' },
    { id: 2, titulo: 'Revisar paleta de cores', status: 'concluida', prioridade: 'Média' },
    { id: 3, titulo: 'Implementar geradores de mídia', status: 'pendente', prioridade: 'Urgente' },
  ];

  const arquivosRecentes = [
    { nome: 'orion-interface-1920x1080.svg', tipo: 'svg', tamanho: '21 KB' },
    { nome: 'orion-interface-1920x1080.png', tipo: 'png', tamanho: '235 KB' },
    { nome: 'orion-prototipo.html', tipo: 'html', tamanho: '48 KB' },
    { nome: 'index.html', tipo: 'html', tamanho: '12 KB' },
    { nome: 'style.css', tipo: 'css', tamanho: '31 KB' },
    { nome: 'script.js', tipo: 'js', tamanho: '28 KB' },
  ];

  const artifactsBiblioteca = [
    { nome: 'Proposta de interface ORION', tipo: 'SVG · 1920 × 1080' },
    { nome: 'Paleta de cores unificada', tipo: 'Referência visual' },
    { nome: 'Protótipo interativo', tipo: 'HTML · demonstração' },
  ];

  // ==================== UTILITÁRIOS ====================
  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function setStatus(id, texto, tipo) {
    const el = document.getElementById(id);
    if (!el) return;
    const dotClass = tipo === 'ok' ? 'ok' : tipo === 'warn' ? 'warn' : tipo === 'fail' ? 'fail' : '';
    el.innerHTML = '<span class="dot ' + dotClass + '"></span>' + escapeHtml(texto);
  }

  function showSkeleton(container, linhas = 4) {
    let html = '';
    for (let i = 0; i < linhas; i++) {
      html += '<div class="skeleton-text ' + (i === linhas - 1 ? 'short' : 'long') + '"></div>';
    }
    container.innerHTML = '<div class="panel">' + html + '</div>';
  }

  // ==================== NAVEGAÇÃO DE MÓDULOS (TOP TABS) ====================
  function renderPanel(painel) {
    activePanel = painel;

    // Atualiza top tabs
    els.topTabs.forEach(t => {
      const ativo = t.dataset.panel === painel;
      t.classList.toggle('active', ativo);
      t.setAttribute('aria-pressed', ativo);
    });

    // Dados por painel
    const dados = {
      conversa: { title: 'Conversa', meta: 'Projeto ORION IA · Sessão com histórico salvo', side: null },
      plano: { title: 'Plano', meta: 'Projeto ORION IA · Planejamento de tarefas', side: { title: 'Plano de trabalho', sub: 'Tarefas do projeto', body: renderPlanoSide() } },
      arquivos: { title: 'Arquivos', meta: 'Projeto ORION IA · Gerenciamento de arquivos', side: null },
      editor: { title: 'Editor de código', meta: 'Projeto ORION IA · Desenvolvimento com agente', side: { title: 'Arquivo aberto', sub: 'app.js · 42 linhas', body: renderEditorSide() } },
      terminal: { title: 'Terminal', meta: 'Projeto ORION IA · Terminal integrado', side: null },
      biblioteca: { title: 'Biblioteca', meta: 'Projeto ORION IA · Artefatos salvos', side: null },
      musica: { title: 'Gerar música', meta: 'Projeto ORION IA · Criação de música (demonstração)', side: { title: 'Gerador de música', sub: 'Descrição, letra e estilos', body: renderMusicaSide() } },
      video: { title: 'Gerar vídeo', meta: 'Projeto ORION IA · Criação de vídeo (demonstração)', side: { title: 'Gerador de vídeo', sub: 'Crie uma cena a partir de texto ou imagem', body: renderVideoSide() } },
    };

    const d = dados[painel];
    if (!d) return;

    els.contentTitle.textContent = d.title;
    els.contentMeta.textContent = d.meta;

    // Abas secundárias (apenas editor)
    els.contentTabs.innerHTML = painel === 'editor'
      ? '<button class="tab active">app.js</button><button class="tab">styles.css</button><button class="tab">index.html</button>'
      : '';

    // Conteúdo principal
    els.contentMain.innerHTML = renderConteudoPrincipal(painel);

    // Painel lateral direito
    if (d.side) {
      els.sidePanel.setAttribute('aria-hidden', 'false');
      els.sideTitle.textContent = d.side.title;
      els.sideSub.textContent = d.side.sub;
      els.sideContent.innerHTML = d.side.body;
    } else {
      els.sidePanel.setAttribute('aria-hidden', 'true');
    }

    // Reativa interações do painel
    setupInteracoes(painel);
  }

  function renderConteudoPrincipal(painel) {
    switch (painel) {
      case 'conversa': return renderConversa();
      case 'plano': return renderPlano();
      case 'arquivos': return renderArquivos();
      case 'editor': return renderEditor();
      case 'terminal': return renderTerminal();
      case 'biblioteca': return renderBiblioteca();
      case 'musica': return renderMusica();
      case 'video': return renderVideo();
      default: return '<div class="panel">Módulo não encontrado.</div>';
    }
  }

  // ==================== MÓDULO: CONVERSA ====================
  function renderConversa() {
    const msgsHtml = historicoConversa.map(m => {
      const classe = m.autor === 'usuario' ? 'user' : 'agent';
      const avatar = m.autor === 'usuario' ? 'EU' : 'OR';
      const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      return `
        <div class="chat-message ${classe}">
          <div class="chat-avatar">${avatar}</div>
          <div class="chat-bubble">${escapeHtml(m.texto)}</div>
          <div class="chat-meta">${hora}</div>
        </div>`;
    }).join('');

    return `
      <div class="chat-container">
        <div class="panel" style="flex:1; display:flex; flex-direction:column;">
          <div style="padding:0 24px 12px;">
            <h3 style="font-size:15px;font-weight:600">Agente ORION Geral</h3>
            <div class="status-line" style="font-size:12px"><span class="dot ok"></span>Pronto para ajudar</div>
          </div>
          <div class="chat-messages" style="padding:0 24px; overflow-y:auto; flex:1;">
            ${msgsHtml}
            <div class="chat-empty" id="chat-empty" style="display:none;">
              <svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>
              <div style="font-size:14px;font-weight:600;margin-top:12px">Inicie uma conversa</div>
              <div style="font-size:12.5px;color:var(--text-muted);margin-top:4px">Envie uma mensagem para o Agente ORION.</div>
            </div>
          </div>
          <div class="chat-input-area">
            <textarea class="field chat-textarea" id="chat-textarea" rows="1" placeholder="Escreva uma mensagem..."></textarea>
            <button class="btn primary chat-send" id="chat-send">Enviar</button>
          </div>
        </div>
      </div>`;
  }

  function setupConversa() {
    const textarea = document.getElementById('chat-textarea');
    const btnSend = document.getElementById('chat-send');
    const empty = document.getElementById('chat-empty');

    function ajustarTextarea() {
      textarea.style.height = 'auto';
      textarea.style.height = Math.min(textarea.scrollHeight, 120) + 'px';
    }

    textarea.addEventListener('input', ajustarTextarea);
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        enviarMensagem();
      }
    });

    btnSend.addEventListener('click', enviarMensagem);

    function enviarMensagem() {
      const texto = textarea.value.trim();
      if (!texto) return;

      // Adiciona mensagem do usuário
      const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const msgUser = `
        <div class="chat-message user">
          <div class="chat-avatar">EU</div>
          <div class="chat-bubble">${escapeHtml(texto)}</div>
          <div class="chat-meta">${hora}</div>
        </div>`;
      const container = document.querySelector('.chat-messages');
      container.insertAdjacentHTML('beforeend', msgUser);
      container.scrollTop = container.scrollHeight;

      textarea.value = '';
      ajustarTextarea();
      empty.style.display = 'none';
      btnSend.disabled = true;

      // Indica carregamento
      const typing = `
        <div class="chat-message agent chat-typing-msg" id="chat-typing">
          <div class="chat-avatar">OR</div>
          <div class="chat-typing">
            <span>O Agente ORION está escrevendo</span>
            <span class="dot"></span><span class="dot"></span><span class="dot"></span>
          </div>
        </div>`;
      container.insertAdjacentHTML('beforeend', typing);
      container.scrollTop = container.scrollHeight;

      // Simula resposta
      setTimeout(() => {
        document.getElementById('chat-typing').remove();
        const respostas = [
          'Recebi sua mensagem. Em que posso ajudar com o ORION IA?',
          'Essa é uma ótima sugestão. Vou anotar para o próximo planejamento.',
          'Posso ajudar com código, arquivos, terminal ou geração de mídia. Escolha um módulo acima.',
        ];
        const resp = respostas[Math.floor(Math.random() * respostas.length)];
        const msgAgent = `
          <div class="chat-message agent">
            <div class="chat-avatar">OR</div>
            <div class="chat-bubble">${escapeHtml(resp)}</div>
            <div class="chat-meta">${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>
          </div>`;
        container.insertAdjacentHTML('beforeend', msgAgent);
        container.scrollTop = container.scrollHeight;
        setStatus('chat-status', 'Mensagem recebida com sucesso.', 'ok');
      }, 1200);
    }
  }

  // ==================== MÓDULO: PLANO ====================
  function renderPlano() {
    const itensHtml = tarefasPlano.map(t => `
      <div class="task-item ${t.status}">
        <div class="check ${t.status}">${t.status === 'concluida' ? '&#10003;' : '&#9679;'}</div>
        <div class="info">
          <div class="title">${escapeHtml(t.titulo)}</div>
          <div class="meta">${t.status === 'concluida' ? 'Concluída · hoje' : 'Pendente · demonstração'}</div>
        </div>
        <span class="priority">${t.prioridade}</span>
      </div>`).join('');

    return `
      <div class="panel">
        <div class="panel-header">
          <span class="icon">&#9981;</span>
          <h3>Plano ORION</h3>
          <span class="sub">Gerenciamento de tarefas</span>
        </div>
        <p style="color:var(--text-muted);font-size:13px;margin-bottom:14px">
          Planeje, acompanhe e revise tarefas da sessão. Todos os dados permanecem no armazenamento local do navegador.
        </p>

        <div class="task-form">
          <div class="field-group">
            <label>Título da tarefa</label>
            <input class="field" id="task-title" placeholder="Nome da tarefa">
          </div>
          <div class="field-row">
            <div class="field-group" style="flex:1">
              <label>Prioridade</label>
              <select class="field" id="task-priority">
                <option>Média</option><option>Alta</option><option>Urgente</option>
              </select>
            </div>
          </div>
          <div class="btn-group">
            <button class="btn primary" id="task-add">Adicionar tarefa</button>
          </div>
          <div class="status-line" id="task-status"></div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <span class="icon">&#10003;</span>
          <h3>Tarefas recentes</h3>
        </div>
        <ul class="task-list">${itensHtml}</ul>
      </div>`;
  }

  function renderPlanoSide() {
    return `
      <div class="panel">
        <div class="panel-header"><span class="icon">&#9981;</span><h3>Criar tarefa</h3></div>
        <div class="task-form">
          <div class="field-group"><label>Título da tarefa</label><input class="field" id="side-task-title" placeholder="Nome da tarefa"></div>
          <div class="field-group" style="margin-top:10px"><label>Prioridade</label><select class="field"><option>Média</option><option>Alta</option><option>Urgente</option></select></div>
          <div class="btn-group" style="margin-top:12px"><button class="btn primary" id="side-task-add">Adicionar tarefa</button></div>
          <div class="status-line" id="side-task-status"></div>
        </div>
      </div>`;
  }

  function setupPlano() {
    const btn = document.getElementById('task-add');
    const input = document.getElementById('task-title');
    const sel = document.getElementById('task-priority');

    btn.addEventListener('click', () => {
      const val = input.value.trim();
      if (!val) { setStatus('task-status', 'Digite o título da tarefa.', 'warn'); return; }
      btn.disabled = true;
      setStatus('task-status', 'Adicionando tarefa...', '');
      setTimeout(() => {
        btn.disabled = false;
        input.value = '';
        setStatus('task-status', 'Tarefa adicionada ao plano local.', 'ok');
        const lista = document.querySelector('.task-list');
        const item = document.createElement('div');
        item.className = 'task-item pendente';
        item.innerHTML = `<div class="check pendente">&#9679;</div><div class="info"><div class="title">${escapeHtml(val)}</div><div class="meta">Pendente · agora</div></div><span class="priority">${sel.value}</span>`;
        lista.appendChild(item);
      }, 600);
    });

    // Painel lateral
    const btnSide = document.getElementById('side-task-add');
    const inputSide = document.getElementById('side-task-title');
    if (btnSide) {
      btnSide.addEventListener('click', () => {
        const val = inputSide.value.trim();
        if (!val) { setStatus('side-task-status', 'Digite o título da tarefa.', 'warn'); return; }
        setStatus('side-task-status', 'Tarefa adicionada.', 'ok');
        inputSide.value = '';
      });
    }
  }

  // ==================== MÓDULO: ARQUIVOS ====================
  function renderArquivos() {
    const itensHtml = arquivosRecentes.map(f => {
      const icone = f.tipo === 'svg' ? '&#128214;' : f.tipo === 'png' ? '&#128247;' : f.tipo === 'html' ? '&#128217;' : '&#128193;';
      return `
        <li class="file-item">
          <div class="thumb">${icone}</div>
          <div class="meta">
            <div class="title">${escapeHtml(f.nome)}</div>
            <div class="sub">${escapeHtml(f.tipo).toUpperCase()} · ${escapeHtml(f.tamanho)}</div>
          </div>
        </li>`;
    }).join('');

    return `
      <div class="panel">
        <div class="panel-header">
          <span class="icon">&#128193;</span>
          <h3>Arquivos do projeto</h3>
          <span class="sub">Pasta raiz ORION IA</span>
        </div>
        <div class="field-group" style="margin-bottom:14px">
          <label>Buscar arquivos</label>
          <input class="field" id="file-search" placeholder="Nome do arquivo">
        </div>
        <div class="btn-group" style="margin-bottom:14px">
          <button class="btn primary" id="file-new">Novo arquivo</button>
          <button class="btn" id="file-upload">Enviar arquivo</button>
        </div>
        <div class="status-line" id="file-status"></div>
      </div>

      <div class="panel">
        <div class="panel-header"><span class="icon">&#128200;</span><h3>Arquivos recentes</h3></div>
        <ul class="file-list">${itensHtml}</ul>
      </div>`;
  }

  function setupArquivos() {
    document.getElementById('file-new').addEventListener('click', () => {
      setStatus('file-status', 'Novo arquivo criado (demonstração).', 'ok');
    });
    document.getElementById('file-upload').addEventListener('click', () => {
      setStatus('file-status', 'Arquivo enviado (demonstração).', 'ok');
    });
  }

  // ==================== MÓDULO: EDITOR DE CÓDIGO ====================
  const codigoExemplo = `// ORION IA — app.js
// Exemplo de integração com agente ORION

const ORION = {
  nome: 'ORION IA',
  versao: '0.2.8',
  agente: 'ORION Geral'
};

async function processarEntrada(mensagem) {
  console.log('[ORION] Processando:', mensagem);

  try {
    const resposta = await agenteORION.responder(mensagem);
    exibirResposta(resposta);
  } catch (erro) {
    console.error('[ORION] Erro:', erro);
    exibirErro(erro);
  }
}

function exibirResposta(texto) {
  const elemento = document.createElement('div');
  elemento.className = 'chat-message agent';
  elemento.innerHTML = texto;
  document.querySelector('.chat-messages').appendChild(elemento);
}

function exibirErro(erro) {
  console.error(erro);
  alert('Erro ao processar: ' + erro.message);
}

// Inicializa o agente
processarEntrada('Olá ORION, inicie a sessão.');

// Exporta para uso em outros módulos
window.ORION = ORION;`;

  function renderEditor() {
    const linhas = codigoExemplo.split('\n');
    const numeros = linhas.map((_, i) => `<div class="line">${i + 1}</div>`).join('');
    const codigo = linhas.map(linha => {
      let html = escapeHtml(linha);
      html = html.replace(/\b(const|let|var|function|async|await|return|if|else|for|while|try|catch|class|new|this|export|import|window|document|console)\b/g, '<span class="code-kw">$1</span>');
      html = html.replace(/\b(ORION|processarEntrada|exibirResposta|exibirErro|mensagem|resposta|erro|elemento)\b/g, '<span class="code-var">$1</span>');
      html = html.replace(/'[^']*'/g, '<span class="code-str">$&</span>');
      html = html.replace(/\/\/.*/g, '<span class="code-cmt">$&</span>');
      return '<div class="line-code">' + html + '</div>';
    }).join('');

    return `
      <div class="editor-layout">
        <div class="editor-tabs">
          <button class="editor-tab active">app.js <span class="close-btn">&#215;</span></button>
          <button class="editor-tab">styles.css</button>
          <button class="editor-tab">index.html</button>
        </div>
        <div class="editor-main">
          <div class="editor-toolbar">
            <span>app.js</span>
            <span class="text-muted">· 42 linhas · UTF-8</span>
            <span style="flex:1"></span>
            <span>▕ Salvando</span>
          </div>
          <div class="code-area">
            <div class="line-numbers">${numeros}</div>
            <div class="code-content">${codigo}</div>
          </div>
          <div class="editor-status">
            <span>Linha 1, Coluna 1</span>
            <span>·</span>
            <span>Espaços: 4</span>
            <span>·</span>
            <span>UTF-8</span>
            <span>·</span>
            <span>ORION IA · Agente ativo</span>
          </div>
        </div>
      </div>`;
  }

  function renderEditorSide() {
    return `
      <div class="panel">
        <div class="panel-header"><span class="icon">&#128196;</span><h3>Assistente de código</span></div>
        <p style="color:var(--text-muted);font-size:12.5px;margin-bottom:12px">
          O agente ORION pode sugerir alterações, explicar código e ajudar na edição.
        </p>
        <div class="field-group">
          <label>Comando para o agente</label>
          <textarea class="field" id="editor-cmd" rows="3" placeholder="Exemplo: explique esta função"></textarea>
        </div>
        <div class="btn-group" style="margin-top:10px">
          <button class="btn primary" id="editor-send">Enviar ao agente</button>
        </div>
        <div class="status-line" id="editor-status"></div>
      </div>`;
  }

  function setupEditor() {
    const btn = document.getElementById('editor-send');
    const input = document.getElementById('editor-cmd');
    if (btn) {
      btn.addEventListener('click', () => {
        const val = input.value.trim();
        if (!val) { setStatus('editor-status', 'Digite um comando para o agente.', 'warn'); return; }
        btn.disabled = true;
        setStatus('editor-status', 'Processando com o agente ORION...', '');
        setTimeout(() => {
          btn.disabled = false;
          input.value = '';
          setStatus('editor-status', 'Resposta do agente recebida (demonstração).', 'ok');
        }, 900);
      });
    }
  }

  // ==================== MÓDULO: TERMINAL ====================
  function renderTerminal() {
    return `
      <div class="terminal-panel">
        <div class="terminal-toolbar">
          <span style="font-weight:600">Terminal ORION</span>
          <span style="flex:1"></span>
          <span class="text-muted" style="font-size:11.5px">PowerShell · C:\\ORION IA</span>
        </div>
        <div class="terminal-output" id="terminal-output">
          <div class="terminal-line"><span class="terminal-prompt">ORION&gt;</span><span class="ok">Terminal integrado iniciado.</span></div>
          <div class="terminal-line"><span class="terminal-prompt">ORION&gt;</span>help — Lista de comandos disponíveis</div>
          <div class="terminal-line"><span class="terminal-prompt">ORION&gt;</span>status — Verificar sessão ativa</div>
          <div class="terminal-line"><span class="terminal-prompt">ORION&gt;</span>_</div>
        </div>
        <div class="terminal-input-area">
          <span class="terminal-prompt-label">ORION&gt;</span>
          <input class="terminal-cmd" id="terminal-cmd" placeholder="Digite um comando...">
          <button class="terminal-btn primary" id="terminal-run">Executar</button>
          <button class="terminal-btn danger" id="terminal-stop">Interromper</button>
        </div>
      </div>`;
  }

  function setupTerminal() {
    const output = document.getElementById('terminal-output');
    const input = document.getElementById('terminal-cmd');
    const btnRun = document.getElementById('terminal-run');
    const btnStop = document.getElementById('terminal-stop');

    function adicionarLinha(texto, classe) {
      const div = document.createElement('div');
      div.className = 'terminal-line' + (classe ? ' ' + classe : '');
      div.innerHTML = texto;
      output.appendChild(div);
      output.scrollTop = output.scrollHeight;
    }

    function executar(cmd) {
      const c = cmd.trim().toLowerCase();
      adicionarLinha('<span class="terminal-prompt">ORION&gt;</span>' + escapeHtml(cmd));

      if (!c) {
        adicionarLinha('<span class="terminal-prompt">ORION&gt;</span>_');
        return;
      }

      btnRun.disabled = true;
      setTimeout(() => {
        let resposta = '';
        let classe = '';

        if (c === 'help') {
          resposta = 'Comandos: help, status, clear, version, orion --agente';
          classe = 'ok';
        } else if (c === 'status') {
          resposta = 'Sessão local ativa · ORION Geral · Conectado';
          classe = 'ok';
        } else if (c === 'clear') {
          output.innerHTML = '';
          resposta = '';
          classe = '';
        } else if (c === 'version') {
          resposta = 'ORION IA 0.2.8 · Protótipo HTML · Electron 45.4.1';
          classe = 'ok';
        } else if (c.includes('orion')) {
          resposta = 'Agente ORION Geral pronto para ajudar.';
          classe = 'ok';
        } else {
          resposta = 'Comando não reconhecido: "' + cmd + '"';
          classe = 'error';
        }

        if (resposta) adicionarLinha('<span class="' + classe + '">' + escapeHtml(resposta) + '</span>', classe);
        btnRun.disabled = false;
        adicionarLinha('<span class="terminal-prompt">ORION&gt;</span>_');
        output.scrollTop = output.scrollHeight;
      }, 400);
    }

    btnRun.addEventListener('click', () => executar(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') executar(input.value);
    });

    btnStop.addEventListener('click', () => {
      btnRun.disabled = false;
      adicionarLinha('<span class="warn">Operação interrompida pelo usuário.</span>', 'warn');
    });
  }

  // ==================== MÓDULO: BIBLIOTECA ====================
  function renderBiblioteca() {
    const itensHtml = artifactsBiblioteca.map(a => `
      <div class="artifact-item">
        <div class="thumb">&#128221;</div>
        <div class="info">
          <div class="name">${escapeHtml(a.nome)}</div>
          <div class="type">${escapeHtml(a.tipo)}</div>
        </div>
      </div>`).join('');

    return `
      <div class="panel">
        <div class="panel-header">
          <span class="icon">&#128196;</span>
          <h3>Biblioteca ORION</h3>
          <span class="sub">Artefatos e históricos</span>
        </div>
        <div class="field-group" style="margin-bottom:14px">
          <label>Buscar artefatos</label>
          <input class="field" id="lib-search" placeholder="Nome ou tipo">
        </div>
        <div class="btn-group" style="margin-bottom:14px">
          <button class="btn primary" id="lib-save">Salvar item</button>
          <button class="btn" id="lib-organize">Organizar biblioteca</button>
        </div>
        <div class="status-line" id="lib-status"></div>
      </div>

      <div class="panel">
        <div class="panel-header"><span class="icon">&#128200;</span><h3>Artefatos recentes</h3></div>
        <div class="artifact-list">${itensHtml}</div>
      </div>`;
  }

  function setupBiblioteca() {
    document.getElementById('lib-save').addEventListener('click', () => {
      setStatus('lib-status', 'Item salvo na biblioteca (demonstração).', 'ok');
    });
    document.getElementById('lib-organize').addEventListener('click', () => {
      setStatus('lib-status', 'Biblioteca organizada (demonstração).', 'ok');
    });
  }

  // ==================== MÓDULO: GERAR MÚSICA ====================
  function renderMusica() {
    return `
      <div class="panel">
        <div class="panel-header">
          <span class="icon">&#127925;</span>
          <h3>Gerar música</h3>
          <span class="sub">Transforme uma ideia em faixa original</span>
        </div>
        <div class="field-group">
          <label>Descreva sua música</label>
          <textarea class="field" id="music-desc-main" rows="3" placeholder="Uma trilha inspiradora, com piano, cordas e evolução suave"></textarea>
        </div>
        <div class="field-group" style="margin-top:10px">
          <label>Letra completa (opcional)</label>
          <textarea class="field" id="music-lyrics-main" rows="4" placeholder="Cole aqui a letra inteira da música."></textarea>
        </div>
        <div class="field-group" style="margin-top:10px">
          <label>Estilos musicais</label>
          <textarea class="field" id="music-styles-main" rows="2" placeholder="Cinematográfico, épico, orquestral"></textarea>
        </div>
        <div class="chip-select" style="margin-top:10px">
          <div class="chip active">Épico</div>
          <div class="chip">Orquestral</div>
          <div class="chip">Inspirador</div>
          <div class="chip">Suave</div>
        </div>
        <div class="field-row" style="margin-top:12px">
          <div class="field-group"><label>Estilo</label><select class="field"><option>Cinematográfico</option><option>Orquestral</option><option>Eletrônico</option><option>Acústico</option></select></div>
          <div class="field-group"><label>Duração</label><select class="field"><option>2 minutos</option><option>1 minuto</option><option>3 minutos</option></select></div>
          <div class="field-group"><label>Andamento</label><select class="field"><option>110 BPM</option><option>90 BPM</option><option>120 BPM</option></select></div>
          <div class="field-group"><label>Tom</label><select class="field"><option>Dó maior</option><option>Lá menor</option><option>Sol maior</option></select></div>
        </div>
        <div class="field-row" style="margin-top:10px">
          <div class="field-group compact" style="flex:0;min-width:0;width:auto"><label>Instrumental</label><select class="field"><option>Somente base musical</option><option>Com elementos vocais</option></select></div>
          <div class="field-group"><label>Vocais</label><select class="field"><option>Sem vocais</option><option>Com vocais</option></select></div>
          <div class="field-group"><label>Motor de áudio</label><select class="field"><option>Selecionar integração</option></select></div>
        </div>
        <div class="btn-group" style="margin-top:14px">
          <button class="btn primary" id="music-gen-main">Gerar música</button>
          <button class="btn" id="music-clear-main">Limpar</button>
        </div>
        <div class="status-line" id="music-status-main"><span class="dot warn"></span>Configure um motor de áudio nas configurações.</div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <span class="icon">&#127929;</span>
          <h3>Resultado e histórico</h3>
          <span class="sub">Prévias e exportação</span>
        </div>
        <div class="gen-preview">Prévia de áudio aparecerá aqui após a geração</div>
        <div class="gen-actions">
          <button class="btn small">Salvar</button>
          <button class="btn small">Exportar</button>
        </div>
        <div class="status-line" style="margin-top:8px"><span class="dot"></span>00:31 · 02:00 · A prévia aparecerá aqui após a geração</div>
        <p class="hint">Os arquivos gerados poderão ser salvos na Biblioteca do projeto.</p>
      </div>`;
  }

  function renderMusicaSide() {
    return `
      <div class="panel">
        <div class="panel-header"><span class="icon">&#127925;</span><h3>Configurar música</h3></div>
        <div class="field-group"><label>Descreva sua música</label><textarea class="field" id="music-desc" rows="3" placeholder="Exemplo: trilha cinematográfica com piano e cordas"></textarea></div>
        <div class="field-group" style="margin-top:10px"><label>Letra completa (opcional)</label><textarea class="field" id="music-lyrics" rows="4" placeholder="Cole aqui a letra inteira da música. Letras longas usam rolagem interna."></textarea></div>
        <div class="field-group" style="margin-top:10px"><label>Estilos musicais</label><textarea class="field" id="music-styles" rows="2" placeholder="Exemplo: cinematográfico, épico, orquestral"></textarea></div>
        <div class="chip-select" style="margin-top:10px"><div class="chip active">Épico</div><div class="chip">Orquestral</div><div class="chip">Inspirador</div><div class="chip">Suave</div></div>
        <div class="field-row" style="margin-top:12px">
          <div class="field-group"><label>Duração</label><select class="field"><option>2 minutos</option><option>1 minuto</option><option>3 minutos</option><option>5 minutos</option></select></div>
          <div class="field-group"><label>Andamento</label><select class="field"><option>110 BPM</option><option>90 BPM</option><option>120 BPM</option><option>60 BPM</option></select></div>
        </div>
        <div class="field-row" style="margin-top:10px">
          <div class="field-group"><label>Tom</label><select class="field"><option>Dó maior</option><option>Lá menor</option><option>Sol maior</option><option>Mi menor</option></select></div>
          <div class="field-group compact" style="flex:0;min-width:0;width:auto"><label>Vocais</label><select class="field"><option>Sem vocais</option><option>Com vocais</option><option>Instrumental</option></select></div>
          <div class="field-group"><label>Motor de áudio</label><select class="field"><option>Selecionar integração</option></select></div>
        </div>
        <div class="btn-group" style="margin-top:14px"><button class="btn primary" id="music-gen">Gerar música</button><button class="btn" id="music-clear">Limpar</button></div>
        <div class="status-line" id="music-status"><span class="dot warn"></span>Conecte um motor de áudio para gerar.</div>
      </div>`;
  }

  function setupMusica() {
    const chips = document.querySelectorAll('#content-main .chip, #side-content .chip');
    chips.forEach(c => {
      c.addEventListener('click', () => {
        c.parentElement.querySelectorAll('.chip').forEach(x => x.classList.remove('active'));
        c.classList.add('active');
      });
    });

    const btn = document.getElementById('music-gen-main');
    const clear = document.getElementById('music-clear-main');
    const desc = document.getElementById('music-desc-main');
    const lyrics = document.getElementById('music-lyrics-main');
    const styles = document.getElementById('music-styles-main');

    btn.addEventListener('click', () => {
      const d = desc.value.trim();
      if (!d) { setStatus('music-status-main', 'Descreva a música ou cole a letra.', 'warn'); return; }
      btn.disabled = true;
      setStatus('music-status-main', 'Gerando música (demonstração sem backend real)...', '');
      setTimeout(() => {
        btn.disabled = false;
        setStatus('music-status-main', 'Demonstração: motor de áudio não conectado. Configure nas configurações.', 'warn');
      }, 1200);
    });

    clear.addEventListener('click', () => {
      desc.value = ''; lyrics.value = ''; styles.value = '';
      setStatus('music-status-main', 'Campos limpos.', '');
    });

    const btnSide = document.getElementById('music-gen');
    const clearSide = document.getElementById('music-clear');
    if (btnSide) {
      btnSide.addEventListener('click', () => {
        const d = document.getElementById('music-desc').value.trim();
        if (!d) { setStatus('music-status', 'Descreva a música ou cole a letra.', 'warn'); return; }
        setStatus('music-status', 'Gerando música (demonstração)...', '');
        setTimeout(() => { setStatus('music-status', 'Motor de áudio não conectado. Configure nas configurações.', 'warn'); }, 1000);
      });
      clearSide.addEventListener('click', () => {
        document.getElementById('music-desc').value = '';
        document.getElementById('music-lyrics').value = '';
        document.getElementById('music-styles').value = '';
        setStatus('music-status', 'Campos limpos.', '');
      });
    }
  }

  // ==================== MÓDULO: GERAR VÍDEO ====================
  function renderVideo() {
    return `
      <div class="panel">
        <div class="panel-header">
          <span class="icon">&#127917;</span>
          <h3>Gerar vídeo</h3>
          <span class="sub">Crie uma cena a partir de texto ou imagem</span>
        </div>
        <div style="height:150px;border-radius:var(--radius-sm);border:1px solid #21262d;background:#0b1016;display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:13px;margin-bottom:14px">
          Prévia 16:9 aparecerá aqui após a geração
        </div>
        <div class="field-group">
          <label>Descreva sua cena</label>
          <textarea class="field" id="video-desc-main" rows="3" placeholder="Um nascer do sol sobre montanhas, câmera avançando lentamente"></textarea>
        </div>
        <div class="field-row" style="margin-top:10px">
          <div class="field-group"><label>Formato</label><select class="field"><option>16:9 · Widescreen</option><option>9:16 · Vertical</option></select></div>
          <div class="field-group"><label>Duração</label><select class="field"><option>8 segundos</option><option>4 segundos</option></select></div>
          <div class="field-group"><label>Resolução</label><select class="field"><option>1920 × 1080</option><option>1280 × 720</option></select></div>
          <div class="field-group"><label>Quadros por segundo</label><select class="field"><option>24 fps</option><option>30 fps</option></select></div>
        </div>
        <div class="btn-group" style="margin-top:14px">
          <button class="btn primary" id="video-gen-main">Gerar vídeo</button>
          <button class="btn" id="video-clear-main">Limpar</button>
        </div>
        <div class="status-line" id="video-status-main"><span class="dot warn"></span>Configure um motor de vídeo nas configurações.</div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <span class="icon">&#128221;</span>
          <h3>Criações recentes</h3>
          <span class="sub">Vídeos salvos</span>
        </div>
        <div style="height:100px;background:#0b1016;border:1px solid #21262d;border-radius:8px;display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:13px">Exemplo de cena · 8 s · 1080p · 24 fps</div>
        <div class="btn-group" style="margin-top:10px"><button class="btn small">Salvar</button><button class="btn small">Exportar</button></div>
        <div class="status-line" style="margin-top:8px"><span class="dot"></span>O vídeo ficará disponível para revisão, download e organização na Biblioteca.</div>
      </div>`;
  }

  function renderVideoSide() {
    return `
      <div class="panel">
        <div class="panel-header"><span class="icon">&#127917;</span><h3>Configurar vídeo</h3></div>
        <div class="field-group"><label>Descreva sua cena</label><textarea class="field" id="video-desc" rows="3" placeholder="Exemplo: nascer do sol sobre montanhas, câmera avançando lentamente"></textarea></div>
        <div class="field-group" style="margin-top:10px"><label>Adicionar imagem (opcional)</label><input class="field" type="file" accept="image/*"></div>
        <div class="field-row" style="margin-top:12px">
          <div class="field-group"><label>Formato</label><select class="field"><option>16:9 · Widescreen</option><option>9:16 · Vertical</option><option>1:1 · Quadrado</option></select></div>
          <div class="field-group"><label>Duração</label><select class="field"><option>8 segundos</option><option>4 segundos</option><option>15 segundos</option></select></div>
        </div>
        <div class="field-row" style="margin-top:10px">
          <div class="field-group"><label>Resolução</label><select class="field"><option>1920 × 1080</option><option>1280 × 720</option><option>3840 × 2160</option></select></div>
          <div class="field-group"><label>Quadros por segundo</label><select class="field"><option>24 fps</option><option>30 fps</option><option>60 fps</option></select></div>
        </div>
        <div class="btn-group" style="margin-top:14px"><button class="btn primary" id="video-gen">Gerar vídeo</button><button class="btn" id="video-clear">Limpar</button></div>
        <div class="status-line" id="video-status"><span class="dot warn"></span>Conecte um motor de vídeo para iniciar.</div>
      </div>`;
  }

  function setupVideo() {
    const btn = document.getElementById('video-gen-main');
    const clear = document.getElementById('video-clear-main');
    const desc = document.getElementById('video-desc-main');

    btn.addEventListener('click', () => {
      const d = desc.value.trim();
      if (!d) { setStatus('video-status-main', 'Descreva a cena para gerar o vídeo.', 'warn'); return; }
      btn.disabled = true;
      setStatus('video-status-main', 'Gerando vídeo (demonstração sem backend real)...', '');
      setTimeout(() => {
        btn.disabled = false;
        setStatus('video-status-main', 'Demonstração: motor de vídeo não conectado. Configure nas configurações.', 'warn');
      }, 1200);
    });

    clear.addEventListener('click', () => {
      desc.value = '';
      setStatus('video-status-main', 'Campos limpos.', '');
    });

    const btnSide = document.getElementById('video-gen');
    const clearSide = document.getElementById('video-clear');
    if (btnSide) {
      btnSide.addEventListener('click', () => {
        const d = document.getElementById('video-desc').value.trim();
        if (!d) { setStatus('video-status', 'Descreva a cena para gerar o vídeo.', 'warn'); return; }
        setStatus('video-status', 'Gerando vídeo (demonstração)...', '');
        setTimeout(() => { setStatus('video-status', 'Motor de vídeo não conectado. Configure nas configurações.', 'warn'); }, 1000);
      });
      clearSide.addEventListener('click', () => {
        document.getElementById('video-desc').value = '';
        setStatus('video-status', 'Campos limpos.', '');
      });
    }
  }

  // ==================== SETUP DE INTERAÇÕES POR PAINEL ====================
  function setupInteracoes(painel) {
    if (painel === 'conversa') setupConversa();
    if (painel === 'plano') setupPlano();
    if (painel === 'arquivos') setupArquivos();
    if (painel === 'editor') setupEditor();
    if (painel === 'terminal') setupTerminal();
    if (painel === 'biblioteca') setupBiblioteca();
    if (painel === 'musica') setupMusica();
    if (painel === 'video') setupVideo();
  }

  // ==================== NAVEGAÇÃO TOP TABS ====================
  els.topTabs.forEach(t => {
    t.addEventListener('click', () => renderPanel(t.dataset.panel));
  });

  // ==================== SIDEBAR NAV ====================
  els.navItems.forEach(item => {
    item.addEventListener('click', () => {
      els.navItems.forEach(i => {
        i.classList.remove('active');
        i.setAttribute('aria-pressed', 'false');
      });
      item.classList.add('active');
      item.setAttribute('aria-pressed', 'true');
    });
  });

  // ==================== MODAL CONFIGURAÇÕES ====================
  els.settingsClose.addEventListener('click', () => els.settingsModal.classList.remove('open'));
  els.settingsCancel.addEventListener('click', () => els.settingsModal.classList.remove('open'));
  els.settingsSave.addEventListener('click', () => {
    els.settingsModal.classList.remove('open');
    setStatus('task-status', 'Configurações salvas localmente.', 'ok');
  });
  els.menuBtn.addEventListener('click', () => els.settingsModal.classList.add('open'));

  // ==================== INICIALIZAÇÃO ====================
  renderPanel('conversa');

})();
