'use strict';

const crypto = require('node:crypto');
const net = require('node:net');
const path = require('node:path');
const dns = require('node:dns/promises');
const https = require('node:https');

const PROVIDERS = Object.freeze([
  Object.freeze({
    id: 'nvidia',
    name: 'NVIDIA NIM',
    priority: 1,
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    keyPrefixes: Object.freeze(['nvapi-']),
    requiresAccountId: false
  }),
  Object.freeze({
    id: 'groq',
    name: 'Groq',
    priority: 2,
    baseUrl: 'https://api.groq.com/openai/v1',
    keyPrefixes: Object.freeze(['gsk_']),
    requiresAccountId: false
  }),
  Object.freeze({
    id: 'gemini',
    name: 'Google Gemini',
    priority: 3,
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyPrefixes: Object.freeze(['AIza']),
    requiresAccountId: false
  }),
  Object.freeze({
    id: 'openrouter',
    name: 'OpenRouter',
    priority: 4,
    baseUrl: 'https://openrouter.ai/api/v1',
    keyPrefixes: Object.freeze(['sk-or-v1-']),
    requiresAccountId: false
  }),
  Object.freeze({
    id: 'cloudflare',
    name: 'Cloudflare Workers AI',
    priority: 5,
    baseUrl: 'https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1',
    keyPrefixes: Object.freeze([]),
    requiresAccountId: true
  }),
  Object.freeze({
    id: 'mistral',
    name: 'Mistral',
    priority: 6,
    baseUrl: 'https://api.mistral.ai/v1',
    keyPrefixes: Object.freeze([]),
    requiresAccountId: false
  }),
  Object.freeze({
    id: 'cohere',
    name: 'Cohere',
    priority: 7,
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    keyPrefixes: Object.freeze([]),
    requiresAccountId: false
  }),
  Object.freeze({
    id: 'openai-compatible',
    name: 'Endpoint OpenAI compatível',
    priority: 8,
    baseUrl: '',
    keyPrefixes: Object.freeze([]),
    requiresAccountId: false,
    requiresBaseUrl: true
  })
]);

const PROVIDER_BY_ID = new Map(PROVIDERS.map(provider => [provider.id, provider]));
// O catálogo remoto é exibido integralmente: o único limite é o tamanho máximo
// da resposta HTTP, que já protege contra respostas desproporcionais.

class CloudProviderError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'CloudProviderError';
    this.status = status;
  }
}

function normalizeApiKey(value) {
  let key = typeof value === 'string' ? value.trim() : '';
  // Um usuario pode colar a credencial ja com o esquema HTTP. Removemos o
  // prefixo aqui para que o cabecalho nunca vire "Bearer Bearer <chave>".
  key = key.replace(/^bearer\s+/i, '').trim();
  if (key.length < 8 || key.length > 4096 || !/^[\x21-\x7E]+$/.test(key)) {
    throw new CloudProviderError('Informe uma chave de API valida, sem espacos ou quebras de linha.');
  }
  return key;
}

function detectProvider(apiKey) {
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!key) return null;
  for (const provider of PROVIDERS) {
    for (const prefix of provider.keyPrefixes) {
      if (key.startsWith(prefix)) {
        return {
          providerId: provider.id,
          providerName: provider.name,
          prefix,
          priority: provider.priority
        };
      }
    }
  }
  return null;
}

function maskApiKey(apiKey) {
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!key) return '';
  const detected = detectProvider(key);
  const suffix = key.slice(-4);
  return detected ? `${detected.prefix}••••${suffix}` : `••••${suffix}`;
}

function normalizeAccountId(value) {
  const accountId = typeof value === 'string' ? value.trim() : '';
  if (!/^[a-f0-9]{32}$/i.test(accountId)) {
    throw new CloudProviderError('Informe o Account ID da Cloudflare com 32 caracteres hexadecimais.');
  }
  return accountId;
}

function isNonRemoteHost(hostname) {
  let host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;

  if (net.isIPv4(host)) {
    const [a, b] = host.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) ||
      // Faixas de documentacao/provocacao (RFC 5737) e rede local sem fio.
      (a === 192 && b === 0) || (a === 192 && b === 2) ||
      (a === 198 && b === 51) || (a === 203 && b === 113) || a >= 224;
  }
  if (net.isIPv6(host)) {
    if (host === '::' || host === '::1' || host.startsWith('fe8') || host.startsWith('fe9') ||
        host.startsWith('fea') || host.startsWith('feb') || host.startsWith('fc') || host.startsWith('fd')) return true;
    const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isNonRemoteHost(mapped[1]);
    const mappedHex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const high = parseInt(mappedHex[1], 16);
      const low = parseInt(mappedHex[2], 16);
      return isNonRemoteHost([(high >> 8) & 255, high & 255, (low >> 8) & 255, low & 255].join('.'));
    }
  }
  return false;
}

function normalizeBaseUrl(value, provider, accountId) {
  let raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) {
    if (provider.requiresBaseUrl) {
      throw new CloudProviderError('Informe uma URL base HTTPS compativel com OpenAI.');
    }
    raw = provider.baseUrl;
  }
  if (raw.length > 500) throw new CloudProviderError('A URL base informada e muito longa.');
  if (provider.requiresAccountId) raw = raw.replaceAll('{accountId}', accountId);
  if (raw.includes('{accountId}')) {
    throw new CloudProviderError('A URL base ainda contem o marcador de Account ID.');
  }

  let url;
  try { url = new URL(raw); } catch { throw new CloudProviderError('A URL base do provedor e invalida.'); }
  if (url.protocol !== 'https:') throw new CloudProviderError('A URL base do provedor deve usar HTTPS.');
  if (url.username || url.password) throw new CloudProviderError('A URL base nao pode conter usuario ou senha.');
  if (url.search || url.hash) throw new CloudProviderError('A URL base nao pode conter parametros ou fragmentos.');
  if (isNonRemoteHost(url.hostname)) {
    throw new CloudProviderError('A URL base deve apontar para um provedor remoto, nao para o computador local.');
  }

  let pathname = url.pathname.replace(/\/+$/, '');
  pathname = pathname.replace(/\/(?:chat\/completions|models)$/i, '');
  url.pathname = pathname || '/';
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

function normalizeModelId(value) {
  const modelId = typeof value === 'string' ? value.trim() : '';
  if (!modelId || modelId.length > 200 || !/^[\x21-\x7E]+$/.test(modelId)) {
    throw new CloudProviderError('Identificador de modelo da nuvem invalido.');
  }
  return modelId;
}

function optionalString(value, maxLength = 200) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= maxLength ? text : null;
}

function optionalNumber(value) {
  return Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

function optionalBoolean(value) {
  return typeof value === 'boolean' ? value : null;
}

function optionalStringList(value) {
  if (Array.isArray(value)) {
    const list = value.map(item => optionalString(item, 80)).filter(Boolean).slice(0, 16);
    return list.length ? list : null;
  }
  if (typeof value === 'string') {
    const list = value.split(/[,\s]+/).map(item => optionalString(item, 80)).filter(Boolean).slice(0, 16);
    return list.length ? list : null;
  }
  return null;
}

function pick(source, keys) {
  for (const key of keys) {
    if (!Object.hasOwn(source, key)) continue;
    const value = source[key];
    if (value === null || value === undefined) continue;
    return value;
  }
  return undefined;
}

// Classificação conservadora: apenas campos oficiais da resposta e o próprio
// identificador publicado pelo provedor. Quando a API não declara nada, o
// modelo é marcado como "não declarado", nunca como compatível por palpite.
function classifyModelCard(card) {
  const declared = [card.modelType, ...(Array.isArray(card.capabilities) ? card.capabilities : [])]
    .filter(Boolean).join(' ').toLocaleLowerCase('pt-BR');
  const id = card.id.toLocaleLowerCase('pt-BR');
  const nonChatDeclared = /\b(embed|embedding|rerank|retriever|classif|guard|safety|content[- ]?safety|detect|translate|translat|video|audio|speech|tts|asr|nvclip|image[- ]?text[- ]?to[- ]?text)\b/i;
  if (nonChatDeclared.test(declared) || nonChatDeclared.test(id)) {
    return {
      status: 'incompatible',
      reason: 'A API publicou este modelo com finalidade não conversacional (tipo, capacidade ou identificador oficial).'
    };
  }
  if (card.supportsTools !== null || card.supportsStreaming !== null || card.contextWindow !== null ||
      /\b(vlm|llm|chat|instruct|reasoning|omni)\b/i.test(declared)) {
    return { status: 'available', reason: 'Modelo retornado pela API com capacidade declarada para chat.' };
  }
  return {
    status: 'undeclared',
    reason: 'A API não declarou contexto, streaming, ferramentas ou tipo de chat para este modelo.'
  };
}

function modelCardsFromPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  let items = payload.data;
  if (!Array.isArray(items)) items = payload.models;
  if (!Array.isArray(items)) items = payload.result;
  if (!Array.isArray(items)) items = payload.model_ids;
  if (!Array.isArray(items)) return [];

  const cards = [];
  const seen = new Set();
  for (const item of items) {
    const source = item && typeof item === 'object' && !Array.isArray(item) ? item : {};
    const rawId = typeof item === 'string'
      ? item
      : (typeof source.id === 'string' ? source.id
        : typeof source.name === 'string' ? source.name
          : typeof source.model === 'string' ? source.model : '');
    const id = String(rawId).trim().replace(/^models\//, '');
    if (!id || id.length > 200 || !/^[\x21-\x7E]+$/.test(id) || seen.has(id)) continue;
    seen.add(id);

    const createdValue = pick(source, ['created']);
    const card = {
      id,
      name: optionalString(pick(source, ['name', 'display_name', 'displayName']), 200),
      object: optionalString(source.object, 80),
      created: Number.isSafeInteger(Number(createdValue)) && Number(createdValue) >= 0 ? Number(createdValue) : null,
      ownedBy: optionalString(source.owned_by, 200),
      modelType: optionalString(pick(source, ['model_type', 'type', 'task', 'category', 'purpose']), 80),
      contextWindow: optionalNumber(pick(source, ['context_window', 'max_context', 'max_context_length', 'contextLength'])),
      supportsStreaming: optionalBoolean(pick(source, ['supports_streaming', 'streaming', 'supportsStreaming'])),
      supportsTools: optionalBoolean(pick(source, ['supports_tools', 'tools', 'function_calling', 'supportsTools'])),
      supportsStructuredOutput: optionalBoolean(pick(source, ['supports_structured_output', 'supportsStructuredOutput'])),
      supportsThinking: optionalBoolean(pick(source, ['supports_thinking', 'supportsThinking'])),
      inputModalities: optionalStringList(pick(source, ['input_modalities', 'modalities', 'inputModalities'])),
      capabilities: optionalStringList(pick(source, ['capabilities', 'tags'])),
      attributes: []
    };
    const known = new Set([
      'id', 'name', 'display_name', 'displayName', 'object', 'created', 'owned_by',
      'model_type', 'type', 'task', 'category', 'purpose', 'context_window',
      'max_context', 'max_context_length', 'contextLength', 'supports_streaming',
      'streaming', 'supportsStreaming', 'supports_tools', 'tools', 'function_calling',
      'supportsTools', 'supports_structured_output', 'supportsStructuredOutput',
      'supports_thinking', 'supportsThinking', 'input_modalities', 'modalities',
      'inputModalities', 'capabilities', 'tags'
    ]);
    for (const [key, value] of Object.entries(source)) {
      if (known.has(key) || card.attributes.length >= 12) continue;
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        card.attributes.push({ key: key.slice(0, 60), value: String(value).slice(0, 120) });
      }
    }
    Object.assign(card, classifyModelCard(card));
    cards.push(card);
  }
  cards.sort((left, right) => left.id.localeCompare(right.id, 'pt-BR', { sensitivity: 'base' }));
  return cards;
}

function modelIdsFromPayload(payload) {
  return modelCardsFromPayload(payload).map(card => card.id);
}

function normalizeStoredCard(raw) {
  if (typeof raw === 'string') {
    const id = raw.trim().replace(/^models\//, '');
    if (!id || id.length > 200 || !/^[\x21-\x7E]+$/.test(id)) return null;
    return modelCardsFromPayload({ data: [{ id }] })[0] || null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const cards = modelCardsFromPayload({ data: [raw] });
  return cards.length ? cards[0] : null;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

class CloudProviderService {
  constructor(options = {}) {
    if (!isPlainObject(options) ||
        typeof options.file !== 'string' || !path.isAbsolute(options.file) ||
        typeof options.loadJson !== 'function' || typeof options.saveJson !== 'function') {
      throw new Error('Configuracao do servico de provedores na nuvem invalida.');
    }
    this.file = options.file;
    this.loadJson = options.loadJson;
    this.saveJson = options.saveJson;
    this.safeStorage = options.safeStorage || null;
    this.fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : globalThis.fetch;
    if (typeof this.fetchImpl !== 'function') throw new Error('Cliente HTTP indisponivel para provedores na nuvem.');
    // Etapa 6 — somente o transporte nativo passa pela checagem de DNS. Os
    // stubs de fetchImpl usados nos testes continuam com o contrato anterior.
    this.requireRemoteDns = this.fetchImpl === globalThis.fetch;
    this.dnsLookup = typeof options.dnsLookup === 'function'
      ? options.dnsLookup
      : (hostname, lookupOptions) => dns.lookup(hostname, lookupOptions);
    this.secureRequestImpl = typeof options.secureRequestImpl === 'function'
      ? options.secureRequestImpl
      : (url, init, addresses) => this._nativeHttpsRequest(url, init, addresses);
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.now = typeof options.now === 'function' ? options.now : () => Date.now();
    this.timeoutMs = Number.isSafeInteger(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 20000;
    this.maxResponseBytes = Number.isSafeInteger(options.maxResponseBytes) && options.maxResponseBytes > 0
      ? options.maxResponseBytes
      : 4 * 1024 * 1024;
    this.userAgent = typeof options.userAgent === 'string' && options.userAgent
      ? options.userAgent
      : 'ORION-IA/0.2.4';
    this.sessionKeys = new Map();
    // Autorizacao operacional remota: existe somente neste processo e vale para
    // um par provedor/modelo. O arquivo pode lembrar selecao e consentimento
    // historico, mas nenhum dos dois entra nesta fonte de verdade da sessao.
    this.sessionId = crypto.randomUUID();
    this.remoteAuthorizations = new Map();
    this.disposed = false;
    // Estado de autenticacao em memoria: nunca persistido e nunca derivado da
    // simples presenca da credencial. Uma chave salva nao prova que o provedor
    // a aceitou; somente uma resposta HTTP 2xx/401/403 define este estado.
    this.authState = new Map();
  }

  _encryptionAvailable() {
    try {
      return Boolean(this.safeStorage && this.safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  _readState() {
    const raw = this.loadJson(this.file, null);
    const source = isPlainObject(raw) ? raw : {};
    const state = {
      schemaVersion: 1,
      active: null,
      providers: {},
      remoteConsent: {}
    };
    if (isPlainObject(source.remoteConsent)) {
      for (const provider of PROVIDERS) {
        const consent = source.remoteConsent[provider.id];
        if (!isPlainObject(consent) || consent.grantedAt !== true && typeof consent.grantedAt !== 'string') continue;
        state.remoteConsent[provider.id] = {
          grantedAt: typeof consent.grantedAt === 'string' ? consent.grantedAt.slice(0, 40) : true,
          noticeVersion: typeof consent.noticeVersion === 'string' ? consent.noticeVersion.slice(0, 40) : '1'
        };
      }
    }

    if (isPlainObject(source.providers)) {
      for (const provider of PROVIDERS) {
        const entry = source.providers[provider.id];
        if (!isPlainObject(entry)) continue;
        const credential = isPlainObject(entry.credential) &&
          entry.credential.scheme === 'safeStorage' &&
          typeof entry.credential.data === 'string' &&
          entry.credential.data.length <= 128 * 1024 &&
          typeof entry.credential.maskedKey === 'string'
          ? {
              scheme: 'safeStorage',
              data: entry.credential.data,
              maskedKey: entry.credential.maskedKey.slice(0, 80),
              updatedAt: typeof entry.credential.updatedAt === 'string' ? entry.credential.updatedAt : null
            }
          : null;
        const baseUrl = typeof entry.baseUrl === 'string' && entry.baseUrl.length <= 500 ? entry.baseUrl : '';
        const accountId = typeof entry.accountId === 'string' && /^[a-f0-9]{32}$/i.test(entry.accountId) ? entry.accountId : '';
        const models = Array.isArray(entry.models)
          ? entry.models.filter(value => typeof value === 'string' && value.length <= 200 && /^[\x21-\x7E]+$/.test(value))
          : [];
        const modelCards = Array.isArray(entry.modelCards)
          ? entry.modelCards.map(normalizeStoredCard).filter(Boolean)
          : models.map(normalizeStoredCard).filter(Boolean);
        const uniqueCards = [];
        const seenCards = new Set();
        for (const card of modelCards) {
          if (seenCards.has(card.id)) continue;
          seenCards.add(card.id);
          uniqueCards.push(card);
        }
        state.providers[provider.id] = {
          baseUrl,
          accountId,
          credential,
          models: [...new Set(models)],
          modelCards: uniqueCards,
          lastValidatedAt: typeof entry.lastValidatedAt === 'string' ? entry.lastValidatedAt : null,
          keyStorage: credential ? 'safeStorage' : 'session'
        };
      }
    }

    if (isPlainObject(source.active) &&
        typeof source.active.providerId === 'string' &&
        PROVIDER_BY_ID.has(source.active.providerId) &&
        typeof source.active.modelId === 'string' &&
        source.active.modelId.length <= 200) {
      const providerEntry = state.providers[source.active.providerId];
      if (providerEntry && providerEntry.models.includes(source.active.modelId)) {
        state.active = {
          providerId: source.active.providerId,
          modelId: source.active.modelId,
          updatedAt: typeof source.active.updatedAt === 'string' ? source.active.updatedAt : null
        };
      }
    }

    return state;
  }

  _writeState(state) {
    this.saveJson(this.file, state);
  }

  _getStoredKey(providerId) {
    if (this.sessionKeys.has(providerId)) return this.sessionKeys.get(providerId);
    const state = this._readState();
    const credential = state.providers[providerId]?.credential;
    if (!credential) return null;
    try {
      const buffer = Buffer.from(credential.data, 'base64');
      if (!buffer.length || buffer.length > 64 * 1024) throw new Error('credencial invalida');
      const key = normalizeApiKey(this.safeStorage.decryptString(buffer));
      this.sessionKeys.set(providerId, key);
      return key;
    } catch {
      // Nao copie mensagens do backend criptografico para os logs.
      this.logger('Nao foi possivel abrir a credencial do provedor ' + providerId + ': credencial indisponivel.');
      return null;
    }
  }

  _storeSessionKey(providerId, key) {
    this.sessionKeys.set(providerId, key);
  }

  // Estados separados: "credencial configurada" (hasKey) != "autenticacao
  // validada" (authenticated) != "modelo ativo" (selected). Nenhum segredo
  // entra nestes objetos.
  _authSnapshot(providerId) {
    const current = providerId ? this.authState.get(providerId) : null;
    const status = current && current.status === 'authenticated' ? 'authenticated'
      : current && current.status === 'auth_failed' ? 'auth_failed' : 'unknown';
    return {
      status,
      authenticated: status === 'authenticated',
      httpStatus: current && Number.isInteger(current.httpStatus) ? current.httpStatus : null,
      message: current && current.message ? current.message : '',
      checkedAt: current && current.checkedAt ? current.checkedAt : null
    };
  }

  _setAuthStatus(providerId, status, { httpStatus = null, message = '' } = {}) {
    if (!providerId || !PROVIDER_BY_ID.has(providerId)) return;
    this.authState.set(providerId, {
      status,
      httpStatus: Number.isInteger(httpStatus) ? httpStatus : null,
      message: String(message || '').slice(0, 300),
      checkedAt: new Date(this.now()).toISOString()
    });
  }

  _clearAuthStatus(providerId) {
    if (!providerId) return;
    this.authState.delete(providerId);
  }

  _isAuthFailure(error) {
    const status = Number(error && error.status) || 0;
    const message = String(error && error.message || '');
    return [401, 403].includes(status) || /recusou a solicitacao \((401|403)\)/i.test(message);
  }

  _markAuthFailure(providerId, error) {
    if (!providerId || !this._isAuthFailure(error)) return;
    const status = Number(error && error.status) || (/\(401\)/.test(String(error?.message || '')) ? 401 : 403);
    this._setAuthStatus(providerId, 'auth_failed', {
      httpStatus: status,
      message: 'A credencial foi recusada pelo provedor (HTTP ' + status + ').'
    });
  }

  _markAuthSuccess(providerId) {
    if (!providerId) return;
    this._setAuthStatus(providerId, 'authenticated');
  }

  _isReady(providerId) {
    return Boolean(this._getStoredKey(providerId)) && this._authSnapshot(providerId).status !== 'auth_failed';
  }

  _publicProvider(provider, entry) {
    const hasKey = Boolean(this._getStoredKey(provider.id));
    return {
      id: provider.id,
      name: provider.name,
      priority: provider.priority,
      defaultBaseUrl: provider.baseUrl,
      baseUrl: entry?.baseUrl || provider.baseUrl,
      accountId: entry?.accountId || '',
      requiresAccountId: provider.requiresAccountId,
      requiresBaseUrl: Boolean(provider.requiresBaseUrl),
      keyPrefixes: [...provider.keyPrefixes],
      hasKey,
      maskedKey: hasKey ? (entry?.credential?.maskedKey || '••••') : '',
      persisted: hasKey && Boolean(entry?.credential),
      sessionOnly: hasKey && !entry?.credential,
      models: entry?.models ? [...entry.models] : [],
      lastValidatedAt: entry?.lastValidatedAt || null
    };
  }

  getPublicState() {
    const panel = this.getPanelState();
    const state = this._readState();
    const providers = PROVIDERS.map(provider => {
      const publicProvider = this._publicProvider(provider, state.providers[provider.id]);
      const cards = state.providers[provider.id]?.modelCards || [];
      return {
        ...publicProvider,
        modelCards: cards,
        models: cards.length ? cards.map(card => card.id) : publicProvider.models
      };
    });
    const operationalActive = this._operationalActive(state);
    const activeProvider = operationalActive ? PROVIDER_BY_ID.get(operationalActive.providerId) : null;
    const active = operationalActive && activeProvider
      ? {
          providerId: operationalActive.providerId,
          providerName: activeProvider.name,
          modelId: operationalActive.modelId,
          ready: this._isReady(operationalActive.providerId),
          updatedAt: operationalActive.updatedAt
        }
      : null;
    return {
      ...panel,
      active,
      savedSelection: state.active ? {
        providerId: state.active.providerId,
        modelId: state.active.modelId,
        updatedAt: state.active.updatedAt
      } : null,
      selectedProvider: active ? active.providerId : 'local',
      providers
    };
  }

  _authorizationKey(providerId, modelId) {
    return providerId + '\u0000' + modelId;
  }

  getSessionAuthorization(providerId, modelId) {
    if (this.disposed || typeof providerId !== 'string' || typeof modelId !== 'string') return null;
    const authorization = this.remoteAuthorizations.get(this._authorizationKey(providerId, modelId));
    if (!authorization || authorization.valid !== true || authorization.sessionId !== this.sessionId) return null;
    return { ...authorization };
  }

  hasRemoteConsent(providerId = 'nvidia', modelId = null) {
    if (this.disposed) return false;
    if (typeof modelId === 'string' && modelId) {
      return Boolean(this.getSessionAuthorization(providerId, modelId));
    }
    for (const authorization of this.remoteAuthorizations.values()) {
      if (authorization.providerId === providerId && authorization.valid === true &&
          authorization.sessionId === this.sessionId) return true;
    }
    return false;
  }

  authorizeRemoteModel(providerId, modelId) {
    const provider = PROVIDER_BY_ID.get(providerId);
    if (!provider) throw new CloudProviderError('Provedor de nuvem desconhecido.');
    if (this.disposed) throw new CloudProviderError('A sessao do ORION foi encerrada.');
    const selectedModelId = normalizeModelId(modelId);
    const authorization = Object.freeze({
      providerId: provider.id,
      modelId: selectedModelId,
      sessionId: this.sessionId,
      grantedAt: new Date(this.now()).toISOString(),
      valid: true
    });
    this.remoteAuthorizations.set(this._authorizationKey(provider.id, selectedModelId), authorization);
    return { ...authorization };
  }

  revokeRemoteAuthorization(providerId = null, modelId = null) {
    for (const [key, authorization] of this.remoteAuthorizations) {
      if (providerId && authorization.providerId !== providerId) continue;
      if (modelId && authorization.modelId !== modelId) continue;
      this.remoteAuthorizations.delete(key);
    }
  }

  _remoteConsentRequired() {
    const error = new CloudProviderError(
      'Confirme o aviso de privacidade para autorizar este provedor e modelo nesta sessao do ORION.'
    );
    error.code = 'REMOTE_CONSENT_REQUIRED';
    return error;
  }

  _operationalActive(state) {
    if (!state.active || this.disposed) return null;
    return this.hasRemoteConsent(state.active.providerId, state.active.modelId) ? state.active : null;
  }

  dispose() {
    if (this.disposed) return;
    this.revokeRemoteAuthorization();
    this.remoteAuthorizations.clear();
    this.disposed = true;
    this.sessionKeys.clear();
    this.authState.clear();
  }

  getPanelState() {
    const state = this._readState();
    const provider = PROVIDER_BY_ID.get('nvidia');
    const entry = state.providers.nvidia || { models: [], modelCards: [] };
    const hasKey = Boolean(this._getStoredKey(provider.id));
    const auth = this._authSnapshot(provider.id);
    const operationalActive = this._operationalActive(state);
    const active = operationalActive && operationalActive.providerId === provider.id
      ? {
          providerId: provider.id,
          providerName: provider.name,
          modelId: operationalActive.modelId,
          ready: this._isReady(provider.id),
          updatedAt: operationalActive.updatedAt || null
        }
      : null;
    const cards = Array.isArray(entry.modelCards) && entry.modelCards.length
      ? entry.modelCards
      : (entry.models || []).map(normalizeStoredCard).filter(Boolean);
    const currentIds = new Set(cards.map(card => card.id));
    const unavailableModels = (entry.models || [])
      .filter(id => !currentIds.has(id))
      .map(id => ({
        id,
        status: 'unavailable',
        reason: 'Modelo salvo anteriormente e não retornado pela consulta atual; pode estar indisponível ou descontinuado.'
      }));
    const connectionStatus = auth.status === 'auth_failed'
      ? 'authentication_failed'
      : !hasKey
        ? 'not_configured'
        : active && active.ready
          ? 'connected'
          : 'configured';
    return {
      schemaVersion: 1,
      encryptionAvailable: this._encryptionAvailable(),
      storage: this._encryptionAvailable() ? 'safeStorage' : 'session-only',
      selectedProvider: active ? 'nvidia' : 'local',
      auth,
      connection: {
        status: connectionStatus,
        hasKey,
        persisted: hasKey && Boolean(entry.credential),
        sessionOnly: hasKey && !entry.credential,
        lastValidatedAt: entry.lastValidatedAt || null,
        authStatus: auth.status,
        authenticated: auth.authenticated,
        authHttpStatus: auth.httpStatus,
        authMessage: auth.message
      },
      // Compatibilidade de nome com a shell: agora significa somente uma
      // concessao valida para o modelo ativo nesta sessao, nunca o arquivo.
      remoteConsent: Boolean(active && this.hasRemoteConsent(provider.id, active.modelId)),
      sessionAuthorization: active ? this.getSessionAuthorization(provider.id, active.modelId) : null,
      active,
      savedSelection: state.active && state.active.providerId === provider.id ? {
        providerId: provider.id,
        modelId: state.active.modelId,
        updatedAt: state.active.updatedAt || null
      } : null,
      provider: {
        id: provider.id,
        name: provider.name,
        defaultBaseUrl: provider.baseUrl,
        baseUrl: entry.baseUrl || provider.baseUrl,
        hasKey,
        maskedKey: hasKey ? (entry.credential?.maskedKey || '••••') : '',
        persisted: hasKey && Boolean(entry.credential),
        sessionOnly: hasKey && !entry.credential,
        modelCards: cards,
        models: [...currentIds],
        unavailableModels,
        lastValidatedAt: entry.lastValidatedAt || null
      }
    };
  }

  getActiveSummary() {
    const state = this._readState();
    const active = this._operationalActive(state);
    if (!active) return null;
    const provider = PROVIDER_BY_ID.get(active.providerId);
    if (!provider) return null;
    const auth = this._authSnapshot(provider.id);
    return {
      providerId: provider.id,
      providerName: provider.name,
      modelId: active.modelId,
      // "ready" continua significando "ha credencial e nao houve recusa". O
      // roteamento exige tambem a concessao volatil do provedor/modelo ativo.
      ready: this._isReady(provider.id),
      configured: Boolean(this._getStoredKey(provider.id)),
      authenticated: auth.authenticated,
      authStatus: auth.status,
      authHttpStatus: auth.httpStatus,
      authMessage: auth.message,
      authenticatedAt: auth.checkedAt
    };
  }

  getActiveRuntime() {
    const state = this._readState();
    const active = this._operationalActive(state);
    if (!active) return null;
    const provider = PROVIDER_BY_ID.get(active.providerId);
    const entry = state.providers[provider.id];
    if (!provider || !entry) throw new CloudProviderError('O provedor ativo nao esta mais configurado.');
    const apiKey = this._getStoredKey(provider.id);
    if (!apiKey) {
      throw new CloudProviderError('A chave do provedor ' + provider.name + ' nao esta disponivel. Salve a chave novamente em Modelos.');
    }
    const baseUrl = normalizeBaseUrl(entry.baseUrl, provider, entry.accountId);
    return {
      providerId: provider.id,
      providerName: provider.name,
      modelId: active.modelId,
      baseUrl,
      apiKey
    };
  }

  async _readResponse(response) {
    const declared = Number(response.headers?.get?.('content-length') || 0);
    if (declared > this.maxResponseBytes) throw new CloudProviderError('A resposta do provedor excedeu o limite permitido.', response.status);
    const reader = response.body?.getReader?.();
    if (!reader) {
      const text = await response.text();
      if (Buffer.byteLength(text, 'utf8') > this.maxResponseBytes) {
        throw new CloudProviderError('A resposta do provedor excedeu o limite permitido.', response.status);
      }
      return text;
    }
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > this.maxResponseBytes) {
        try { await reader.cancel(); } catch {}
        throw new CloudProviderError('A resposta do provedor excedeu o limite permitido.', response.status);
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  _sanitizeMessage(value, apiKey = null) {
    let message = String(value || '').replace(/\s+/g, ' ').trim();
    const secrets = new Set(this.sessionKeys.values());
    if (typeof apiKey === 'string' && apiKey.length >= 8) secrets.add(apiKey);
    for (const secret of [...secrets].sort((left, right) => right.length - left.length)) {
      if (typeof secret === 'string' && secret.length >= 8) {
        message = message.split(secret).join('[REDACTED]');
      }
    }
    message = message.replace(/(Bearer\s+)[^\s,;]+/gi, '$1[REDACTED]');
    return message.slice(0, 300) || 'Falha de comunicacao com o provedor.';
  }

  // Sanitizador publico para mensagens encaminhadas pela camada Electron.
  sanitizeError(value) {
    return this._sanitizeMessage(value);
  }

  async _vettedRemoteAddresses(url) {
    let target;
    try { target = new URL(url); } catch { throw new CloudProviderError('A URL do provedor e invalida.'); }
    if (target.protocol !== 'https:') throw new CloudProviderError('A URL do provedor deve usar HTTPS.');
    const host = target.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
    if (!host || host.length > 253 || isNonRemoteHost(host)) {
      throw new CloudProviderError('O provedor deve apontar para um host remoto, nao para o computador local.');
    }
    if (net.isIP(host)) return Object.freeze([{ address: host, family: net.isIPv6(host) ? 6 : 4 }]);

    let records;
    try {
      records = await this.dnsLookup(host, { all: true, verbatim: true });
    } catch (error) {
      throw new CloudProviderError('Nao foi possivel resolver o provedor: ' + this._sanitizeMessage(error?.message, null));
    }
    if (!Array.isArray(records) || !records.length) {
      throw new CloudProviderError('O provedor nao retornou enderecos IP validos.');
    }
    const vetted = [];
    for (const record of records) {
      const address = typeof record === 'string' ? record : record?.address;
      if (typeof address !== 'string' || !address || isNonRemoteHost(address)) {
        throw new CloudProviderError('O provedor resolveu para um endereco interno; conexao bloqueada (DNS rebinding).');
      }
      vetted.push({ address, family: net.isIPv6(address) ? 6 : 4 });
    }
    return Object.freeze(vetted);
  }

  async _nativeHttpsRequest(url, init = {}, addresses = []) {
    if (typeof Response !== 'function') throw new CloudProviderError('Cliente HTTPS seguro indisponivel.');
    if (!Array.isArray(addresses) || !addresses.length) {
      throw new CloudProviderError('Nenhum endereco remoto validado para a conexao.');
    }
    const target = new URL(url);
    const wantsStream = /\btext\/event-stream\b/i.test(String(init.headers?.Accept || ''));
    const requestHeaders = { ...(init.headers || {}) };
    if (init.body !== undefined && init.body !== null &&
        !Object.keys(requestHeaders).some((name) => name.toLowerCase() === 'content-length')) {
      const payload = typeof init.body === 'string' ? init.body : String(init.body);
      requestHeaders['Content-Length'] = Buffer.byteLength(payload, 'utf8');
    }
    const vetted = addresses.map((item) => {
      const address = typeof item === 'string' ? item : item?.address;
      return {
        address: typeof address === 'string' ? address : '',
        family: Number(item?.family) === 6 ? 6 : 4
      };
    }).filter((item) => net.isIP(item.address) !== 0);
    if (!vetted.length) throw new CloudProviderError('Nenhum endereco remoto validado para a conexao.');
    let cursor = 0;
    // O hostname/SNI original e preservado; apenas o destino do socket e fixado
    // nos enderecos aprovados pela resolucao anterior, fechando a janela de
    // DNS rebinding entre validacao e conexao. O callback tambem aceita a
    // forma de dois argumentos e a opcao `all` usada por versoes recentes do Node.
    const lookup = (_hostname, options, callback) => {
      let lookupOptions = options && typeof options === 'object' ? options : {};
      let done = typeof callback === 'function' ? callback : (typeof options === 'function' ? options : null);
      if (typeof done !== 'function') return;
      const wantedFamily = Number(lookupOptions.family) || 0;
      const compatible = vetted.filter(item => !wantedFamily || item.family === wantedFamily);
      const pool = compatible.length ? compatible : vetted;
      if (lookupOptions.all === true) {
        done(null, pool.map(item => ({ address: item.address, family: item.family })));
        return;
      }
      const selected = pool[cursor++ % pool.length];
      done(null, selected.address, selected.family);
    };
    return new Promise((resolve, reject) => {
      let settled = false;
      let streamClosed = false;
      let controllerRef = null;
      let abortHandler = null;
      const detachAbort = () => {
        if (!abortHandler || !init.signal) return;
        try { init.signal.removeEventListener('abort', abortHandler); } catch {}
        abortHandler = null;
      };
      const fail = (error) => {
        detachAbort();
        if (settled) {
          if (controllerRef && !streamClosed) {
            streamClosed = true;
            try { controllerRef.error(error); } catch {}
          }
          return;
        }
        settled = true;
        reject(error);
      };
      const request = https.request(target, {
        method: init.method || 'GET',
        headers: requestHeaders,
        lookup,
        servername: target.hostname,
        timeout: init.timeoutMs || this.timeoutMs
      }, (response) => {
        const status = response.statusCode || 0;
        if (!wantsStream) {
          const chunks = [];
          let total = 0;
          response.on('data', (chunk) => {
            total += chunk.byteLength || chunk.length || 0;
            if (total > this.maxResponseBytes) {
              try { request.destroy(); } catch {}
              fail(new CloudProviderError('A resposta do provedor excedeu o limite permitido.', status));
              return;
            }
            chunks.push(chunk);
          });
          response.on('error', fail);
          response.on('end', () => {
            if (settled) return;
            settled = true;
            detachAbort();
            const body = status === 204 || status === 205 ? null : Buffer.concat(chunks);
            try { resolve(new Response(body, { status })); } catch (error) { reject(error); }
          });
          return;
        }
        // SSE real: o Response é resolvido nos cabeçalhos e cada chunk recebido
        // é repassado imediatamente ao leitor, sem acumular a resposta inteira.
        const body = new ReadableStream({
          start: (controller) => {
            controllerRef = controller;
            let total = 0;
            response.on('data', (chunk) => {
              if (streamClosed) return;
              total += chunk.byteLength || chunk.length || 0;
              if (total > this.maxResponseBytes) {
                streamClosed = true;
                try { request.destroy(); } catch {}
                try {
                  controller.error(new CloudProviderError('A resposta do provedor excedeu o limite permitido.', status));
                } catch {}
                detachAbort();
                return;
              }
              try { controller.enqueue(new Uint8Array(chunk)); } catch {}
            });
            response.on('error', (error) => {
              if (streamClosed) return;
              streamClosed = true;
              detachAbort();
              try { controller.error(error); } catch {}
            });
            response.on('end', () => {
              if (streamClosed) return;
              streamClosed = true;
              detachAbort();
              try { controller.close(); } catch {}
            });
            // `start` executa sincronamente durante a construcao do ReadableStream;
            // `body` so esta inicializado apos o construtor retornar.
            queueMicrotask(() => {
              if (settled) return;
              settled = true;
              resolve(new Response(body, { status }));
            });
          },
          cancel: () => {
            streamClosed = true;
            detachAbort();
            try { request.destroy(); } catch {}
          }
        });
      });
      request.on('error', fail);
      request.on('timeout', () => request.destroy(new Error('tempo limite excedido')));
      if (init.signal) {
        if (init.signal.aborted) request.destroy(new Error('AbortError'));
        else {
          abortHandler = () => request.destroy(new Error('AbortError'));
          init.signal.addEventListener('abort', abortHandler, { once: true });
        }
      }
      if (init.body !== undefined && init.body !== null) request.write(init.body);
      request.end();
    });
  }

  async _requestJson(url, { method = 'GET', apiKey, headers = {}, body = null, timeoutMs = this.timeoutMs, onStatus = null,
    providerId = null } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const requestHeaders = {
        Accept: 'application/json',
        'User-Agent': this.userAgent,
        ...headers
      };
      if (apiKey) requestHeaders.Authorization = 'Bearer ' + apiKey;
      if (body !== null) requestHeaders['Content-Type'] = 'application/json';
      const requestInit = {
        method,
        headers: requestHeaders,
        body: body === null ? undefined : JSON.stringify(body),
        redirect: 'error',
        cache: 'no-store',
        signal: controller.signal,
        timeoutMs
      };
      let response;
      if (this.requireRemoteDns) {
        const addresses = await this._vettedRemoteAddresses(url);
        response = await this.secureRequestImpl(url, requestInit, addresses);
      } else {
        response = await this.fetchImpl(url, requestInit);
      }
      if (typeof onStatus === 'function') {
        try { onStatus(response.status); } catch {}
      }
      if (response.ok && apiKey) this._markAuthSuccess(providerId);
      const text = await this._readResponse(response);
      let payload = null;
      if (text) {
        try { payload = JSON.parse(text); } catch { payload = null; }
      }
      if (!response.ok) {
        const providerMessage = payload?.error?.message || payload?.message || payload?.errors?.[0]?.message || text;
        const error = new CloudProviderError(
          'O provedor recusou a solicitacao (' + response.status + '): ' + this._sanitizeMessage(providerMessage, apiKey),
          response.status
        );
        this._markAuthFailure(providerId, error);
        throw error;
      }
      if (!payload || typeof payload !== 'object') {
        throw new CloudProviderError('O provedor retornou uma resposta JSON invalida.', response.status);
      }
      return payload;
    } catch (error) {
      if (error instanceof CloudProviderError) throw error;
      const reason = error?.name === 'AbortError' ? 'tempo limite excedido' : error?.message;
      throw new CloudProviderError('Falha ao consultar o provedor: ' + this._sanitizeMessage(reason, apiKey));
    } finally {
      clearTimeout(timer);
    }
  }

  _catalogResult(cards) {
    const models = cards.map(card => card.id);
    if (!models.length) throw new CloudProviderError('O provedor nao retornou modelos de texto disponiveis.');
    return { models, cards };
  }

  async _listOpenAiModels(baseUrl, apiKey, providerId = null) {
    const payload = await this._requestJson(baseUrl + '/models', { apiKey, providerId });
    return this._catalogResult(modelCardsFromPayload(payload));
  }

  async _listNativeModels(provider, baseUrl, apiKey, accountId) {
    if (provider.id === 'gemini') {
      const payload = await this._requestJson('https://generativelanguage.googleapis.com/v1beta/models', {
        apiKey: null,
        headers: { 'x-goog-api-key': apiKey }
      });
      return modelCardsFromPayload(payload).filter(card => !card.id.startsWith('models/'));
    }
    if (provider.id === 'cohere') {
      const payload = await this._requestJson('https://api.cohere.ai/v1/models?page_size=1000', { apiKey });
      return modelCardsFromPayload(payload);
    }
    if (provider.id === 'cloudflare') {
      if (!accountId) throw new CloudProviderError('O Account ID da Cloudflare e obrigatorio.');
      const url = 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) +
        '/ai/models/search?per_page=100&page=1&task=Text%20Generation';
      const payload = await this._requestJson(url, { apiKey });
      return modelCardsFromPayload(payload).filter(card => card.id.startsWith('@cf/'));
    }
    return [];
  }

  async _validateAndList(provider, { baseUrl, apiKey, accountId, trackAuth = true }) {
    const providerId = trackAuth ? provider.id : null;
    try {
      return await this._listOpenAiModels(baseUrl, apiKey, providerId);
    } catch (error) {
      if (![404, 405].includes(error.status)) throw error;
      const cards = await this._listNativeModels(provider, baseUrl, apiKey, accountId);
      if (!cards.length) throw error;
      this._markAuthSuccess(providerId);
      return this._catalogResult(cards);
    }
  }

  async saveProvider(input) {
    if (!isPlainObject(input)) throw new CloudProviderError('Dados do provedor invalidos.');
    const provider = PROVIDER_BY_ID.get(input.providerId);
    if (!provider) throw new CloudProviderError('Provedor de nuvem desconhecido.');
    const apiKey = normalizeApiKey(input.apiKey);
    const detected = detectProvider(apiKey);
    if (detected && detected.providerId !== provider.id) {
      throw new CloudProviderError(
        'Esta chave pertence ao provedor ' + detected.providerName + '. Selecione esse provedor em vez de ' + provider.name + '.'
      );
    }

    const accountId = provider.requiresAccountId ? normalizeAccountId(input.accountId) : '';
    const baseUrl = normalizeBaseUrl(input.baseUrl, provider, accountId);

    // A validacao da chave candidata nao pode alterar authState da credencial
    // atualmente efetivada.
    const previousKey = this._getStoredKey(provider.id);
    const { models, cards } = await this._validateAndList(provider, {
      baseUrl, apiKey, accountId, trackAuth: false
    });

    const state = this._readState();
    const previous = state.providers[provider.id] || null;
    const previousActiveModel = state.active?.providerId === provider.id
      ? state.active.modelId : null;
    const maskedKey = maskApiKey(apiKey);
    let credential = null;
    let keyStorage = 'session';

    if (this._encryptionAvailable()) {
      try {
        const encrypted = this.safeStorage.encryptString(apiKey);
        if (!Buffer.isBuffer(encrypted) || !encrypted.length) throw new Error('retorno invalido');
        credential = {
          scheme: 'safeStorage',
          data: encrypted.toString('base64'),
          maskedKey,
          updatedAt: new Date(this.now()).toISOString()
        };
        keyStorage = 'safeStorage';
      } catch (error) {
        this.logger(
          'Nao foi possivel criptografar a chave do provedor ' + provider.id + ': ' +
          this._sanitizeMessage(error?.message, apiKey)
        );
      }
    }

    state.providers[provider.id] = {
      baseUrl,
      accountId,
      credential,
      models,
      modelCards: cards,
      lastValidatedAt: new Date(this.now()).toISOString(),
      keyStorage
    };

    if (previousActiveModel && !models.includes(previousActiveModel)) state.active = null;

    // Persistencia primeiro: falha de disco nao altera a chave em memoria nem
    // o estado de autenticacao da credencial que ja estava efetivada.
    this._writeState(state);

    this._storeSessionKey(provider.id, apiKey);
    if (!previousKey || previousKey !== apiKey) {
      this.revokeRemoteAuthorization(provider.id);
    }
    if (previousActiveModel && !models.includes(previousActiveModel)) {
      this.revokeRemoteAuthorization(provider.id, previousActiveModel);
    }
    this._markAuthSuccess(provider.id);

    if (!previous) this.logger('Provedor de nuvem configurado: ' + provider.name);
    return this.getPublicState();
  }

  async testConnection(input = {}) {
    const source = isPlainObject(input) ? input : {};
    const provider = PROVIDER_BY_ID.get(source.providerId || 'nvidia');
    if (!provider) throw new CloudProviderError('Provedor de nuvem desconhecido.');
    const state = this._readState();
    const entry = state.providers[provider.id] || null;
    const suppliedKey = typeof source.apiKey === 'string' && source.apiKey.trim() ? source.apiKey.trim() : null;
    const apiKey = suppliedKey || this._getStoredKey(provider.id);
    if (!apiKey) {
      if (!suppliedKey) this._clearAuthStatus(provider.id);
      return {
        status: 'not_configured',
        providerId: provider.id,
        message: 'Nenhuma credencial foi informada ou encontrada.',
        catalog: { count: 0, updatedAt: null }
      };
    }
    let normalized;
    try { normalized = normalizeApiKey(apiKey); } catch {
      if (!suppliedKey) this._clearAuthStatus(provider.id);
      return {
        status: 'invalid_credential',
        providerId: provider.id,
        message: 'A credencial informada é inválida.',
        catalog: { count: 0, updatedAt: null }
      };
    }
    const detected = detectProvider(normalized);
    if (detected && detected.providerId !== provider.id) {
      if (!suppliedKey) this._clearAuthStatus(provider.id);
      return {
        status: 'invalid_credential',
        providerId: provider.id,
        message: 'A credencial informada pertence a outro provedor.',
        catalog: { count: 0, updatedAt: null }
      };
    }
    const accountId = provider.requiresAccountId
      ? normalizeAccountId(source.accountId || entry?.accountId || '')
      : '';
    let baseUrl;
    try {
      baseUrl = normalizeBaseUrl(source.baseUrl || entry?.baseUrl, provider, accountId);
    } catch (error) {
      return {
        status: 'communication_error',
        providerId: provider.id,
        message: this._sanitizeMessage(error.message, normalized),
        catalog: { count: 0, updatedAt: null }
      };
    }
    try {
      const catalog = await this._validateAndList(provider, {
        baseUrl, apiKey: normalized, accountId, trackAuth: !suppliedKey
      });
      const updatedAt = new Date(this.now()).toISOString();
      if (!suppliedKey && entry) {
        entry.models = catalog.models;
        entry.modelCards = catalog.cards;
        entry.lastValidatedAt = updatedAt;
        if (state.active?.providerId === provider.id && !catalog.models.includes(state.active.modelId)) {
          state.active = null;
        }
        this._writeState(state);
      }
      return {
        status: 'catalog_updated',
        providerId: provider.id,
        message: suppliedKey
          ? 'Conexão autenticada e catálogo consultado. Salve a credencial para persistir o catálogo.'
          : 'Conexão autenticada e catálogo atualizado.',
        catalog: { count: catalog.models.length, updatedAt }
      };
    } catch (error) {
      const message = this._sanitizeMessage(error.message, normalized);
      if ([401, 403].includes(error.status) || /recusou a solicitacao \(401|recusou a solicitacao \(403/i.test(message)) {
        if (!suppliedKey) this._markAuthFailure(provider.id, error);
        return {
          status: 'invalid_credential',
          providerId: provider.id,
          message: 'A credencial foi recusada pelo provedor.',
          catalog: { count: 0, updatedAt: null }
        };
      }
      if ([429, 500, 502, 503, 504].includes(error.status) || /tempo limite|timeout|conexao|conexão/i.test(message)) {
        return {
          status: 'service_unavailable',
          providerId: provider.id,
          message,
          catalog: { count: 0, updatedAt: null }
        };
      }
      return {
        status: 'communication_error',
        providerId: provider.id,
        message,
        catalog: { count: 0, updatedAt: null }
      };
    }
  }

  async refreshProviderModels(providerId) {
    const provider = PROVIDER_BY_ID.get(providerId);
    if (!provider) throw new CloudProviderError('Provedor de nuvem desconhecido.');
    const state = this._readState();
    const entry = state.providers[provider.id];
    if (!entry) throw new CloudProviderError('Salve a chave do provedor antes de atualizar os modelos.');
    const apiKey = this._getStoredKey(provider.id);
    if (!apiKey) throw new CloudProviderError('A chave salva do provedor nao esta disponivel. Salve a chave novamente.');
    const detected = detectProvider(apiKey);
    if (detected && detected.providerId !== provider.id) {
      throw new CloudProviderError('A chave salva nao pertence mais a este provedor. Remova e salve novamente.');
    }
    const accountId = provider.requiresAccountId ? normalizeAccountId(entry.accountId) : '';
    const baseUrl = normalizeBaseUrl(entry.baseUrl, provider, accountId);
    const { models, cards } = await this._validateAndList(provider, { baseUrl, apiKey, accountId });
    entry.models = models;
    entry.modelCards = cards;
    entry.lastValidatedAt = new Date(this.now()).toISOString();
    const removedModelId = state.active?.modelId || null;
    if (state.active?.providerId === provider.id && !models.includes(state.active.modelId)) {
      state.active = null;
      this.revokeRemoteAuthorization(provider.id, removedModelId);
    }
    this._writeState(state);
    return this.getPublicState();
  }

  selectProviderModel(providerId, modelId, { consent = false } = {}) {
    const provider = PROVIDER_BY_ID.get(providerId);
    if (!provider) throw new CloudProviderError('Provedor de nuvem desconhecido.');
    if (this.disposed) throw new CloudProviderError('A sessao do ORION foi encerrada.');
    const selectedModelId = normalizeModelId(modelId);
    const state = this._readState();
    const entry = state.providers[provider.id];
    if (!entry) throw new CloudProviderError('Salve a chave do provedor antes de ativar um modelo.');
    if (!this._getStoredKey(provider.id)) {
      throw new CloudProviderError('A chave do provedor nao esta disponivel. Salve a chave novamente.');
    }
    if (!entry.models.includes(selectedModelId)) {
      throw new CloudProviderError('O modelo selecionado nao esta na lista validada deste provedor.');
    }
    if (consent === true) this.authorizeRemoteModel(provider.id, selectedModelId);
    if (!this.hasRemoteConsent(provider.id, selectedModelId)) throw this._remoteConsentRequired();
    state.active = {
      providerId: provider.id,
      modelId: selectedModelId,
      updatedAt: new Date(this.now()).toISOString()
    };
    // Somente a selecao lembrada e persistida. A concessao criada acima fica
    // exclusivamente no Map da sessao e nao entra no objeto gravado.
    this._writeState(state);
    this.logger('Modelo na nuvem ativado: ' + provider.name + ' / ' + selectedModelId);
    return this.getPublicState();
  }

  restoreActiveModel(snapshot) {
    if (!isPlainObject(snapshot) ||
        typeof snapshot.providerId !== 'string' ||
        typeof snapshot.modelId !== 'string') {
      throw new CloudProviderError('Snapshot de nuvem invalido para restauracao.');
    }
    const provider = PROVIDER_BY_ID.get(snapshot.providerId);
    if (!provider) throw new CloudProviderError('Provedor de nuvem desconhecido.');
    const modelId = normalizeModelId(snapshot.modelId);
    const state = this._readState();
    if (!state.providers[provider.id]) {
      throw new CloudProviderError('O provedor de nuvem nao esta mais configurado.');
    }
    if (!this.hasRemoteConsent(provider.id, modelId)) throw this._remoteConsentRequired();
    state.active = {
      providerId: provider.id,
      modelId,
      updatedAt: new Date(this.now()).toISOString()
    };
    this._writeState(state);
    this.logger('Selecao de nuvem restaurada: ' + provider.name + ' / ' + modelId);
    return this.getPublicState();
  }

  useLocalModel({ preserveAuthorization = false } = {}) {
    // A preservacao so e usada durante uma transicao local que ainda pode
    // precisar restaurar a nuvem. O chamador revoga a autorizacao no commit.
    if (preserveAuthorization !== true) this.revokeRemoteAuthorization();
    const state = this._readState();
    if (!state.active) return this.getPublicState();
    state.active = null;
    this._writeState(state);
    this.logger('Roteamento de conversa restaurado para o modelo local.');
    return this.getPublicState();
  }

  removeProvider(providerId) {
    const provider = PROVIDER_BY_ID.get(providerId);
    if (!provider) throw new CloudProviderError('Provedor de nuvem desconhecido.');
    const state = this._readState();
    if (!state.providers[provider.id]) throw new CloudProviderError('Este provedor ainda nao foi configurado.');

    delete state.providers[provider.id];
    if (isPlainObject(state.remoteConsent)) delete state.remoteConsent[provider.id];
    if (state.active?.providerId === provider.id) state.active = null;

    // O disco e atualizado antes de limpar os caches em memoria. Se a escrita
    // falhar, a credencial efetiva e a autorizacao da sessao permanecem intactas.
    this._writeState(state);

    this.revokeRemoteAuthorization(providerId);
    this.sessionKeys.delete(provider.id);
    this._clearAuthStatus(provider.id);
    this.logger('Provedor de nuvem removido: ' + provider.name);
    return this.getPublicState();
  }

  _chatRequestBody(runtime, payload, stream) {
    const body = {
      model: runtime.modelId,
      messages: payload.messages,
      temperature: payload.temperature,
      max_tokens: payload.max_tokens,
      stream
    };
    // Nemotron 3 Ultra requires these template flags for reliable reasoning + structured tool calls.
    // Casar por padrao normalizado cobre aliases do mesmo modelo em endpoints compativeis.
    const modelKey = runtime.modelId.toLowerCase();
    if (runtime.providerId === 'nvidia' && modelKey.includes('nemotron') &&
        modelKey.includes('ultra') && modelKey.includes('550b')) {
      body.chat_template_kwargs = {
        enable_thinking: true,
        force_nonempty_content: true
      };
    }
    if (Array.isArray(payload.tools) && payload.tools.length) {
      body.tools = payload.tools;
      body.tool_choice = ['auto', 'none', 'required'].includes(payload.tool_choice)
        ? payload.tool_choice : 'auto';
    }
    return body;
  }

  _composeSignal(externalSignal, timeoutMs) {
    const controller = new AbortController();
    let timeoutFired = false;
    let externalHandler = null;
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else {
        externalHandler = () => controller.abort();
        externalSignal.addEventListener('abort', externalHandler, { once: true });
      }
    }
    const timer = setTimeout(() => {
      timeoutFired = true;
      controller.abort();
    }, timeoutMs);
    return {
      signal: controller.signal,
      timedOut: () => timeoutFired,
      cleanup: () => {
        clearTimeout(timer);
        if (externalHandler && externalSignal) {
          try { externalSignal.removeEventListener('abort', externalHandler); } catch {}
        }
      }
    };
  }

  async _requestSse(url, { apiKey, body, signal, timeoutMs, providerId = null }) {
    const composed = this._composeSignal(signal, timeoutMs);
    let released = false;
    // O timeout e o repasse de cancelamento precisam permanecer ativos ate o
    // ultimo byte do stream; cleanup antigo encerrava o sinal nos cabecalhos.
    const release = () => {
      if (released) return;
      released = true;
      composed.cleanup();
    };
    try {
      const requestHeaders = {
        Accept: 'text/event-stream',
        'User-Agent': this.userAgent,
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json'
      };
      const init = {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify(body),
        redirect: 'error',
        cache: 'no-store',
        signal: composed.signal,
        timeoutMs
      };
      let response;
      if (this.requireRemoteDns) {
        const addresses = await this._vettedRemoteAddresses(url);
        response = await this.secureRequestImpl(url, init, addresses);
      } else {
        response = await this.fetchImpl(url, init);
      }
      if (!response.ok) {
        const text = await this._readResponse(response);
        let payload = null;
        try { payload = JSON.parse(text); } catch {}
        const providerMessage = payload?.error?.message || payload?.message || text;
        const error = new CloudProviderError(
          'O provedor recusou a solicitacao (' + response.status + '): ' + this._sanitizeMessage(providerMessage, apiKey),
          response.status
        );
        this._markAuthFailure(providerId, error);
        throw error;
      }
      if (apiKey) this._markAuthSuccess(providerId);
      return { response, release };
    } catch (error) {
      release();
      if (composed.signal.aborted && !composed.timedOut()) {
        const cancelled = new CloudProviderError('Geração interrompida.');
        cancelled.code = 'ABORTED';
        throw cancelled;
      }
      if (error instanceof CloudProviderError) throw error;
      const reason = composed.timedOut() ? 'tempo limite excedido' : error?.message;
      throw new CloudProviderError('Falha ao consultar o provedor: ' + this._sanitizeMessage(reason, apiKey));
    }
  }

  async chatStream(payload, { signal = null, onEvent = null } = {}) {
    if (!isPlainObject(payload) || !Array.isArray(payload.messages) || !payload.messages.length) {
      throw new CloudProviderError('Mensagens invalidas para o provedor na nuvem.');
    }
    const runtime = this.getActiveRuntime();
    if (!runtime) throw new CloudProviderError('Nenhum modelo na nuvem esta ativo.');
    const body = this._chatRequestBody(runtime, payload, true);
    const emit = (event) => {
      if (typeof onEvent !== 'function') return;
      try { onEvent(event); } catch {}
    };
    emit({ type: 'start', model: runtime.modelId, provider: runtime.providerId });
    const { response, release } = await this._requestSse(runtime.baseUrl + '/chat/completions', {
      apiKey: runtime.apiKey,
      body,
      signal,
      timeoutMs: 240000,
      providerId: runtime.providerId
    });
    let releaseCalled = false;
    const releaseSse = () => {
      if (releaseCalled) return;
      releaseCalled = true;
      release();
    };
    const reader = response.body?.getReader?.();
    if (!reader) {
      releaseSse();
      throw new CloudProviderError('O provedor nao retornou um stream SSE valido.');
    }
    const decoder = new TextDecoder();
    const toolCalls = new Map();
    let buffer = '';
    let content = '';
    let finishReason = null;
    let usage = null;
    let byteCount = 0;
    let eventCount = 0;
    const failAborted = () => {
      const cancelled = new CloudProviderError('Geração interrompida.');
      cancelled.code = 'ABORTED';
      return cancelled;
    };
    const handleData = (line) => {
      if (!line || line === '[DONE]') return true;
      eventCount += 1;
      if (eventCount > 20000) throw new CloudProviderError('O stream do provedor excedeu o limite de eventos.');
      let chunk;
      try { chunk = JSON.parse(line); } catch { return false; }
      usage = chunk.usage || usage;
      const choice = Array.isArray(chunk.choices) ? chunk.choices[0] : null;
      if (!choice) return false;
      finishReason = choice.finish_reason || finishReason;
      const delta = choice.delta || choice.message || {};
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content;
        emit({ type: 'delta', content: delta.content });
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const call of delta.tool_calls) {
          const index = Number.isInteger(call.index) ? call.index : 0;
          const current = toolCalls.get(index) || { id: '', type: 'function', function: { name: '', arguments: '' } };
          if (typeof call.id === 'string' && call.id) current.id = call.id;
          if (call.type) current.type = call.type;
          if (call.function && typeof call.function === 'object') {
            if (typeof call.function.name === 'string') current.function.name += call.function.name;
            if (typeof call.function.arguments === 'string') current.function.arguments += call.function.arguments;
          }
          toolCalls.set(index, current);
        }
      }
      return false;
    };
    try {
      while (true) {
        if (signal?.aborted) throw failAborted();
        const { done, value } = await reader.read();
        if (done) break;
        byteCount += value.byteLength;
        if (byteCount > this.maxResponseBytes) {
          try { await reader.cancel(); } catch {}
          throw new CloudProviderError('O stream do provedor excedeu o limite permitido.');
        }
        buffer += decoder.decode(value, { stream: true });
        let boundary;
        while ((boundary = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, boundary).replace(/\r$/, '').trim();
          buffer = buffer.slice(boundary + 1);
          if (!line.startsWith('data:')) continue;
          if (handleData(line.slice(5).trim())) {
            try { reader.cancel(); } catch {}
            emit({ type: 'done', content, finishReason: finishReason || 'stop' });
            return {
              content,
              toolCalls: [...toolCalls.entries()].sort((a, b) => a[0] - b[0]).map(([, call]) => call),
              finishReason: finishReason || 'stop',
              usage,
              message: { role: 'assistant', content }
            };
          }
        }
      }
      if (buffer.trim().startsWith('data:')) handleData(buffer.trim().slice(5).trim());
      emit({ type: 'done', content, finishReason: finishReason || 'stop' });
      return {
        content,
        toolCalls: [...toolCalls.entries()].sort((a, b) => a[0] - b[0]).map(([, call]) => call),
        finishReason: finishReason || 'stop',
        usage,
        message: { role: 'assistant', content }
      };
    } catch (error) {
      if (signal?.aborted && error?.code !== 'ABORTED') throw failAborted();
      throw error;
    } finally {
      releaseSse();
      if (typeof reader.releaseLock === 'function') {
        try { reader.releaseLock(); } catch {}
      }
    }
  }

  // Teste controlado de um modelo do catálogo: requisição mínima, sem histórico,
  // sem anexos e sem alterar o modelo ativo. Um teste bem-sucedido não marca o
  // modelo como homologado — apenas confirma que respondeu nesta ocasião.
  async testModel(modelId) {
    const id = String(modelId || '').trim();
    if (!id || id.length > 300 || /[\r\n\u0000-\u001f]/.test(id)) {
      throw new CloudProviderError('Identificador de modelo invalido.');
    }
    const panel = this.getPanelState();
    if (!panel.connection.hasKey) {
      throw new CloudProviderError('Nenhuma credencial NVIDIA NIM esta configurada.');
    }
    const cards = [
      ...(Array.isArray(panel.provider.modelCards) ? panel.provider.modelCards : []),
      ...(Array.isArray(panel.provider.unavailableModels) ? panel.provider.unavailableModels : [])
    ];
    const card = cards.find((item) => item && item.id === id) || null;
    if (!card) {
      throw new CloudProviderError('Modelo nao encontrado no catalogo atual; atualize o catalogo antes de testar.');
    }
    if (card.status === 'incompatible') {
      throw new CloudProviderError('Modelo classificado como incompativel com conversas; nao pode ser testado no fluxo de chat.');
    }
    if (card.status === 'unavailable') {
      throw new CloudProviderError('Modelo indisponivel no catalogo atual; atualize o catalogo antes de testar.');
    }
    const state = this._readState();
    const provider = PROVIDER_BY_ID.get('nvidia');
    const entry = state.providers[provider.id];
    if (!entry) throw new CloudProviderError('Provedor NVIDIA NIM nao esta configurado.');
    const apiKey = this._getStoredKey(provider.id);
    if (!apiKey) throw new CloudProviderError('A chave salva do NVIDIA NIM nao esta disponivel.');
    const baseUrl = normalizeBaseUrl(entry.baseUrl, provider, entry.accountId);
    const minimal = {
      messages: [{ role: 'user', content: 'Responda apenas OK.' }],
      temperature: 0,
      max_tokens: 16
    };
    let httpStatus = null;
    const payload = await this._requestJson(baseUrl + '/chat/completions', {
      method: 'POST',
      apiKey,
      body: this._chatRequestBody({ providerId: provider.id, modelId: id }, minimal, false),
      timeoutMs: 30000,
      providerId: provider.id,
      onStatus: (status) => { httpStatus = status; }
    });
    if (!Array.isArray(payload.choices) || !payload.choices.length) {
      throw new CloudProviderError('O modelo respondeu sem escolhas validas.');
    }
    const result = {
      status: 'model_tested',
      providerId: provider.id,
      modelId: id,
      httpStatus,
      stream: null,
      streamMessage: 'Streaming nao declarado para este modelo.',
      declaredCapabilities: card.status,
      message: 'Modelo respondeu a uma requisicao minima de validacao.'
    };
    if (card && card.supportsStreaming === true) {
      try {
        const { response, release } = await this._requestSse(baseUrl + '/chat/completions', {
          apiKey,
          body: this._chatRequestBody({ providerId: provider.id, modelId: id }, minimal, true),
          timeoutMs: 30000,
          providerId: provider.id
        });
        const reader = response.body?.getReader?.();
        if (!reader) throw new CloudProviderError('Stream SSE nao disponivel.');
        const decoder = new TextDecoder();
        let buffer = '';
        let confirmed = false;
        try {
          while (!confirmed) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let boundary;
            while ((boundary = buffer.indexOf('\n')) >= 0) {
              const line = buffer.slice(0, boundary).replace(/\r$/, '').trim();
              buffer = buffer.slice(boundary + 1);
              if (!line.startsWith('data:')) continue;
              const data = line.slice(5).trim();
              if (!data || data === '[DONE]') continue;
              const chunk = JSON.parse(data);
              if (Array.isArray(chunk.choices) && chunk.choices.length) { confirmed = true; break; }
            }
          }
        } finally {
          try { await reader.cancel(); } catch {}
          try { reader.releaseLock(); } catch {}
          release();
        }
        result.stream = confirmed;
        result.streamMessage = confirmed ? 'Streaming confirmado.' : 'Streaming nao retornou eventos validos.';
      } catch (error) {
        result.stream = false;
        result.streamMessage = 'Falha no streaming: ' + this._sanitizeMessage(error?.message, apiKey);
      }
    }
    return result;
  }

  async chat(payload) {
    if (!isPlainObject(payload) || !Array.isArray(payload.messages) || !payload.messages.length) {
      throw new CloudProviderError('Mensagens invalidas para o provedor na nuvem.');
    }
    const runtime = this.getActiveRuntime();
    if (!runtime) throw new CloudProviderError('Nenhum modelo na nuvem esta ativo.');
    const body = this._chatRequestBody(runtime, payload, false);
    const response = await this._requestJson(runtime.baseUrl + '/chat/completions', {
      method: 'POST',
      apiKey: runtime.apiKey,
      body,
      timeoutMs: 240000,
      providerId: runtime.providerId
    });
    if (!Array.isArray(response.choices) || !response.choices.length) {
      throw new CloudProviderError('O provedor na nuvem retornou uma resposta vazia.');
    }
    return response;
  }
}

module.exports = {
  CloudProviderService,
  CloudProviderError,
  PROVIDERS,
  detectProvider,
  maskApiKey,
  normalizeBaseUrl,
  modelCardsFromPayload
};
