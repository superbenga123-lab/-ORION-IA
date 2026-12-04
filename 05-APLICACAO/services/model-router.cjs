'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_CONTEXT_TOKENS = 32768;
const FALLBACK_TIMEOUT_MS = 30000;

// ---------------------------------------------------------------------------
// Model Router — seleciona o modelo mais adequado conforme a necessidade da tarefa
// ---------------------------------------------------------------------------

// Perfis operacionais do roteador
const ROUTER_PROFILES = Object.freeze({
  FAST: 'fast',
  TECHNICAL: 'technical',
  DEEP: 'deep'
});

// Estrutura da decisão de rota
const makeDecision = (options = {}) => ({
  provider: options.provider || null,
  model: options.model || null,
  profile: options.profile || ROUTER_PROFILES.FAST,
  justification: options.justification || '',
  verifiedCapabilities: options.verifiedCapabilities || [],
  limitations: options.limitations || [],
  alternativeModels: options.alternativeModels || []
});

// ---------------------------------------------------------------------------
// Loader de configurações de provedores (lido uma vez no init)
// ---------------------------------------------------------------------------

let providersConfig = {};
let localModels = [];

try {
  const cfg = JSON.parse(fs.readFileSync('D:\\ORION IA\\07-CONFIGURACOES\\provedores-nuvem.json', 'utf8'));
  providersConfig = cfg;
} catch (e) {
  // continue with empty config
}

try {
  // Varrer modelos GGUF locais
  const modelsDir = path.resolve('D:\\ORION IA\\02-MODELOS');
  if (fs.existsSync(modelsDir)) {
    const walk = dir => {
      const results = [];
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory() && !entry.name.startsWith('.')) {
          results.push(...walk(full));
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (ext === '.gguf') {
            results.push(path.relative(modelsDir, full));
          }
        }
      }
      return results;
    };
    localModels = walk(modelsDir).map(p => ({
      id: p,
      name: path.basename(p, '.gguf'),
      type: 'local',
      path: path.join(modelsDir, p)
    }));
  }
} catch (e) {
  // continue with empty local models
}

// ---------------------------------------------------------------------------
// Perfil da tarefa — determina o perfil operacional
// ---------------------------------------------------------------------------

const detectProfile = (taskDescription = '') => {
  const lower = String(taskDescription).toLowerCase();

  // Padrões DEEP — engenharia, auditoria, planeamento extensivo
  const deepPatterns = [
    'arquitetura', 'engenharia', 'auditoria', 'investigacao', 'planejamento',
    'multiplas etapas', 'complexo', 'muito complexo', 'analise profunda',
    'evolucao de sistema', 'evolucao arquitetural', 'reestruturacao'
  ];

  // Padrões TECHNICAL — programacao, debug, ferramentas
  const technicalPatterns = [
    'programacao', 'desenvolvimento', 'debug', 'refatoracao', 'correcao de bugs',
    'ferramentas', 'execucao de tarefas', 'integracao de componentes',
    'implementacao', 'funcionalidade', 'alteracao de codigo'
  ];

  // Padrões FAST — resumos, perguntas simples, classificacoes
  const fastPatterns = [
    'resumo', 'pergunta simples', 'classificacao', 'duvida rapida',
    'informacao rapida', 'definicao', 'explicacao rapida'
  ];

  if (deepPatterns.some(p => lower.includes(p))) return ROUTER_PROFILES.DEEP;
  if (technicalPatterns.some(p => lower.includes(p))) return ROUTER_PROFILES.TECHNICAL;
  if (fastPatterns.some(p => lower.includes(p))) return ROUTER_PROFILES.FAST;

  // Default: técnico (mais seguro para tarefas desconhecidas)
  return ROUTER_PROFILES.TECHNICAL;
};

// ---------------------------------------------------------------------------
// Seleção de modelo — provedor cloud (NVIDIA)
// ---------------------------------------------------------------------------

const selectCloudModel = (profile, taskHints = []) => {
  const models = providersConfig.providers?.nvidia?.models || [];

  // Mapeamento de perfil -> candidatos prioritários
  const profileCandidates = {
    [ROUTER_PROFILES.FAST]: [
      'fastino/gliner2-pii',
      'minimaxai/minimax-m3.1-flash',
      'google/gemma-3-4b-it',
      'nvidia/nemotron-3.5-bolt-e4b'
    ],
    [ROUTER_PROFILES.TECHNICAL]: [
      'nvidia/nemotron-3-ultra-550b-a55b',
      'nvidia/nemotron-3.5-bolt-e4b',
      'nvidia/nemotron-3.5-lightning-30b-a3b',
      'mistralai/mistral-large-4-1t-a52b',
      'google/gemma-3-12b-it'
    ],
    [ROUTER_PROFILES.DEEP]: [
      'nvidia/nemotron-3-ultra-550b-a55b',
      'nvidia/nemotron-3.5-super-vl-120b-a12b',
      'nvidia/nemotron-3.5-nano-omni-30b-a3b-reasoning',
      'nvidia/llama-3.1-nemoguard-8b-topic-control',
      'moonshotai/kimi-k3.1-pro'
    ]
  };

  const candidates = profileCandidates[profile] || profileCandidates[ROUTER_PROFILES.TECHNICAL];

  // Filtrar apenas modelos que realmente existem na configuração
  const validCandidates = candidates.filter(m => models.includes(m));

  // Se houver candidatos válidos, retornar o primeiro
  if (validCandidates.length > 0) {
    return makeDecision({
      provider: 'nvidia',
      model: validCandidates[0],
      profile,
      justification: `Modelo selecionado para perfil ${profile} entre ${validCandidates.length} candidatos compatíveis`,
      verifiedCapabilities: [], // será preenchido pelo Quality Intelligence
      limitations: ['Modelo cloud — requer autenticação e conexão com API'],
      alternativeModels: validCandidates.slice(1, 4)
    });
  }

  // Fallback: modelo ativo atual
  return makeDecision({
    provider: 'nvidia',
    model: 'nvidia/nemotron-3-ultra-550b-a55b',
    profile,
    justification: 'Modelo padrão ativo (sem candidatos compatíveis para o perfil solicitado)',
    verifiedCapabilities: [],
    limitations: ['Modelo padrão — pode não ser otimizado para esta tarefa específica'],
    alternativeModels: []
  });
};

// ---------------------------------------------------------------------------
// Seleção de modelo local (GGUF)
// ---------------------------------------------------------------------------

const selectLocalModel = (profile) => {
  // Priorizar o modelo atualmente selecionado nas preferências
  let preferredId = null;

  try {
    const prefsContent = fs.readFileSync(
      'D:\\ORION IA\\07-CONFIGURACOES\\preferencias.json', 'utf8'
    );
    const prefs = JSON.parse(prefsContent);
    preferredId = prefs.selectedModelId;
  } catch {
    // ignore
  }

  // Construir mapa de modelos locais por ID (parte do caminho após 02-MODELOS/)
  const localMap = new Map();
  if (localModels.length > 0) {
    localModels.forEach(m => {
      // ID no formato "QWEN3-4B/Qwen3-4B-Q4_K_M.gguf"
      const parts = m.id.split('/');
      if (parts.length >= 2) {
        const key = parts[0].toLowerCase() + '/' + parts[1].toLowerCase();
        if (!localMap.has(key)) localMap.set(key, m);
      }
    });
  }

  // Se houver um modelo preferido e ele existir no catálogo local
  if (preferredId && localMap.has(preferredId.toLowerCase())) {
    const m = localMap.get(preferredId.toLowerCase());
    return makeDecision({
      provider: 'local',
      model: m.id,
      profile,
      justification: `Modelo local preferencial: ${m.name} (${m.type})`,
      verifiedCapabilities: [],
      limitations: ['Modelo local — contexto limitado ao tamanho do arquivo GGUF'],
      alternativeModels: Array.from(localMap.values()).slice(0, 2).map(x => x.id)
    });
  }

  // Se não houver preferência, usar o primeiro modelo local encontrado
  if (localModels.length > 0) {
    const m = localModels[0];
    return makeDecision({
      provider: 'local',
      model: m.id,
      profile,
      justification: `Modelo local disponível: ${m.name} (${m.type})`,
      verifiedCapabilities: [],
      limitations: ['Modelo local — contexto limitado ao tamanho do arquivo GGUF'],
      alternativeModels: localModels.slice(1, 3).map(x => x.id)
    });
  }

  // Nenhum modelo local disponível
  return makeDecision({
    provider: 'local',
    model: null,
    profile,
    justification: 'Nenhum modelo local GGUF disponível no momento',
    verifiedCapabilities: [],
    limitations: ['Sem modelos locais disponíveis'],
    alternativeModels: []
  });
};

// ---------------------------------------------------------------------------
// Roteador principal — decisão estruturada
// ---------------------------------------------------------------------------

/**
 * Seleciona o modelo mais adequado para a tarefa descrita.
 *
 * @param {Object} options
 * @param {string} [options.taskDescription] — descrição livre da tarefa
 * @param {string[]} [options.hintProfiles] — perfis sugeridos (opcional)
 * @param {boolean} [options.preferLocal] — preferir modelo local GGUF
 * @returns {Object} — decisão estruturada de modelo
 */
const selectModel = ({ taskDescription, hintProfiles = [], preferLocal = false }) => {
  // 1. Detectar perfil operacional
  const profile = detectProfile(taskDescription || '');

  // 2. Garantir que o perfil está na lista de dicas, se fornecida
  const effectiveProfiles = hintProfiles.length > 0
    ? hintProfiles.includes(profile) ? hintProfiles : [profile, ...hintProfiles]
    : [profile];

  // 3. Tentar selecionar modelo local se solicitado ou se não houver provedor cloud disponível
  if (preferLocal || !providersConfig.providers) {
    return selectLocalModel(profile);
  }

  // 4. Selecionar modelo cloud pelo perfil
  const cloudDecision = selectCloudModel(profile, taskDescription ? [profile] : []);

  // 5. Se preferir local, substituir
  if (preferLocal) {
    return selectLocalModel(profile);
  }

  return cloudDecision;
};

// ---------------------------------------------------------------------------
// Fallback controlado
// ---------------------------------------------------------------------------

/**
 * Tenta um modelo alternativo quando o primário falha.
 *
 * @param {Object} originalDecision — decisão original do modelRouter
 * @param {string} failureNature — 'temporaria', 'autenticacao', 'limite_uso', 'incompatibilidade', 'indisponivel'
 * @param {Object} userPreferences — preferências do usuário para orientar o fallback
 * @returns {Object} — nova decisão de fallback ou a decisão original se não houver alternativa
 */
const getFallbackDecision = (originalDecision, failureNature, userPreferences = {}) => {
  const { provider, model, profile } = originalDecision;

  // Map da natureza da falha -> estratégia de fallback
  const fallbackStrategies = {
    temporaria: () => {
      // Tentar alternativa compatível do mesmo provedor
      const alternatives = originalDecision.alternativeModels || [];
      if (alternatives.length > 0) {
        return makeDecision({
          provider,
          model: alternatives[0],
          profile,
          justification: `Falha temporária. Alternativa: ${alternatives[0]}`,
          verifiedCapabilities: originalDecision.verifiedCapabilities,
          limitations: originalDecision.limitations,
          alternativeModels: alternatives.slice(1)
        });
      }
      return originalDecision; // sem alternativa
    },

    autenticacao: () => {
      // Tentar modelo local ou provedor diferente se configurado
      if (provider === 'nvidia') {
        // Tentar modelo local
        const localDecision = selectLocalModel(profile);
        if (localDecision.model) {
          return localDecision;
        }
      }
      return originalDecision; // sem alternativa disponível
    },

    limite_uso: () => {
      // Tentar modelo com menor demanda ou modelo local
      const localDecision = selectLocalModel(profile);
      if (localDecision.model) {
        return localDecision;
      }
      // Tentar alternativa da lista original
      const alternatives = originalDecision.alternativeModels || [];
      if (alternatives.length > 0) {
        return makeDecision({
          provider,
          model: alternatives[0],
          profile,
          justification: 'Limite de uso atingido. Alternativa selecionada.',
          verifiedCapabilities: originalDecision.verifiedCapabilities,
          limitations: originalDecision.limitations,
          alternativeModels: alternatives.slice(1)
        });
      }
      return originalDecision;
    },

    incompatibilidade: () => {
      // Tentar alternativa da lista
      const alternatives = originalDecision.alternativeModels || [];
      if (alternatives.length > 0) {
        return makeDecision({
          provider,
          model: alternatives[0],
          profile,
          justification: 'Incompatibilidade detectada. Alternativa selecionada.',
          verifiedCapabilities: originalDecision.verifiedCapabilities,
          limitations: originalDecision.limitations,
          alternativeModels: alternatives.slice(1)
        });
      }
      return originalDecision;
    },

    indisponivel: () => {
      // Tentar modelo local
      const localDecision = selectLocalModel(profile);
      if (localDecision.model) {
        return localDecision;
      }
      // Tentar alternativa
      const alternatives = originalDecision.alternativeModels || [];
      if (alternatives.length > 0) {
        return makeDecision({
          provider,
          model: alternatives[0],
          profile,
          justification: 'Provedor indisponível. Alternativa local ou alternativa selecionada.',
          verifiedCapabilities: originalDecision.verifiedCapabilities,
          limitations: originalDecision.limitations,
          alternativeModels: alternatives.slice(1)
        });
      }
      return originalDecision; // nada disponível
    }
  };

  const strategy = fallbackStrategies[failureNature];
  if (typeof strategy === 'function') {
    return strategy();
  }

  return originalDecision; // natureza desconhecida — manter original
};

// ---------------------------------------------------------------------------
// Exportações
// ---------------------------------------------------------------------------

module.exports = {
  selectModel,
  getFallbackDecision,
  ROUTER_PROFILES,
  makeDecision,
  detectProfile,
  // Para testes / injeção de dependência
  _providersConfig: () => providersConfig,
  _localModels: () => localModels
};

// ---------------------------------------------------------------------------
// Debug / validação rápida (apenas quando requerido)
// ---------------------------------------------------------------------------

if (require.main === module) {
  // eslint-disable-next-line no-console
  console.log('🔧 ModelRouter — módulo carregado');
  // eslint-disable-next-line no-console
  console.log('   Provedores:', Object.keys(providersConfig.providers || {}));
  // eslint-disable-next-line no-console
  console.log('   Modelos cloud:', (providersConfig.providers?.nvidia?.models || []).length);
  // eslint-disable-next-line no-console
  console.log('   Modelos locais:', localModels.length);
  // eslint-disable-next-line no-console
  console.log('   Perfis disponíveis:', Object.values(ROUTER_PROFILES).join(', '));
}