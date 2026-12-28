(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});
  const { utils, aiTools, aiStore } = MP;

  const REQUEST_TIMEOUT_MS = 40000;
  const MAX_TOOL_ROUNDS = 5;
  const MAX_HISTORY_TURNS = 16;
  const DEFAULT_PRIORITY_ORDER = ['k1_primary', 'k1_fallback', 'k2_primary', 'k2_fallback'];
  const PRIORITY_SLOT_LABELS = {
    k1_primary: 'Clave 1 · Opción 1',
    k1_fallback: 'Clave 1 · Opción 2',
    k2_primary: 'Clave 2 · Opción 1',
    k2_fallback: 'Clave 2 · Opción 2'
  };

  const PROVIDERS = {
    gemini: {
      id: 'gemini',
      label: 'Google Gemini',
      shortLabel: 'Gemini',
      protocol: 'gemini',
      modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
      chatBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      limitsUrl: 'https://aistudio.google.com/rate-limit',
      limitsLabel: 'Ver límites en Google AI Studio ↗',
      privacyNote: 'Al usar el nivel gratuito de Google AI Studio, Google puede usar los mensajes enviados para mejorar sus modelos (en API de pago no).'
    },
    anthropic: {
      id: 'anthropic',
      label: 'Anthropic Claude',
      shortLabel: 'Claude',
      protocol: 'anthropic',
      modelsUrl: 'https://api.anthropic.com/v1/models?limit=100',
      chatUrl: 'https://api.anthropic.com/v1/messages',
      limitsUrl: 'https://console.anthropic.com/settings/limits',
      limitsLabel: 'Ver planes y límites en Anthropic ↗',
      privacyNote: 'Anthropic no entrena sus modelos con datos enviados por API comercial, aunque tus consultas pasan por sus servidores.'
    },
    openai: {
      id: 'openai',
      label: 'OpenAI (ChatGPT)',
      shortLabel: 'OpenAI',
      protocol: 'openai',
      modelsUrl: 'https://api.openai.com/v1/models',
      chatUrl: 'https://api.openai.com/v1/chat/completions',
      limitsUrl: 'https://platform.openai.com/settings/organization/limits',
      limitsLabel: 'Ver planes y límites en OpenAI ↗',
      privacyNote: 'OpenAI no entrena sus modelos con datos de la API por defecto, aunque tus consultas pasan por sus servidores.'
    },
    openrouter: {
      id: 'openrouter',
      label: 'OpenRouter (Multi-modelo)',
      shortLabel: 'OpenRouter',
      protocol: 'openai',
      modelsUrl: 'https://openrouter.ai/api/v1/models',
      chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
      limitsUrl: 'https://openrouter.ai/settings/credits',
      limitsLabel: 'Ver créditos y límites en OpenRouter ↗',
      privacyNote: 'OpenRouter enruta tus consultas al proveedor del modelo elegido. Revisa la política de privacidad si usas modelos gratuitos (:free).'
    },
    deepseek: {
      id: 'deepseek',
      label: 'DeepSeek',
      shortLabel: 'DeepSeek',
      protocol: 'openai',
      modelsUrl: 'https://api.deepseek.com/models',
      chatUrl: 'https://api.deepseek.com/chat/completions',
      limitsUrl: 'https://platform.deepseek.com/usage',
      limitsLabel: 'Ver saldo y uso en DeepSeek ↗',
      privacyNote: 'Tus consultas pasan por los servidores de DeepSeek. Con lectura bajo demanda nunca se envían notas ni referencias catastrales.'
    },
    xai: {
      id: 'xai',
      label: 'xAI (Grok)',
      shortLabel: 'Grok',
      protocol: 'openai',
      modelsUrl: 'https://api.x.ai/v1/models',
      chatUrl: 'https://api.x.ai/v1/chat/completions',
      limitsUrl: 'https://console.x.ai/',
      limitsLabel: 'Ver planes y límites en xAI Console ↗',
      privacyNote: 'Tus consultas pasan por los servidores de xAI. Con lectura bajo demanda nunca se envían notas ni referencias catastrales.'
    }
  };

  const EXCLUDED_GEMINI_PATTERNS = [
    /tts/i, /live/i, /image/i, /audio/i, /embedding/i, /robotics/i,
    /computer-use/i, /transcribe/i, /translate/i, /banana/i, /lyria/i,
    /genie/i, /deep-research/i, /vision/i, /aqa/i, /gemini-1\.0/i, /gemini-1\.5/i
  ];

  const EXCLUDED_OPENAI_PATTERNS = [
    /whisper/i, /tts/i, /dall-e/i, /embedding/i, /moderation/i, /realtime/i,
    /audio/i, /transcribe/i, /sora/i, /image/i, /instruct/i, /babbage/i,
    /davinci/i, /omni-moderation/i, /search-preview/i
  ];

  const $ = (id) => document.getElementById(id);

  let host = null;
  let currentConv = null;
  let loadedRealHistory = false;
  let convSessionSeq = 0;
  let isSending = false;
  let sendSeq = 0;
  let isApplyingAction = false;
  let activeAbortController = null;
  let setupModalSeq = 0;
  let isSavingSetup = false;
  const testSeqBySlot = { 1: 0, 2: 0 };
  const testAbortBySlot = { 1: null, 2: null };
  const verifiedKeyBySlot = {
    1: { provider: '', key: '' },
    2: { provider: '', key: '' }
  };
  const cachedModelsByKey = {
    1: { provider: '', key: '', models: [] },
    2: { provider: '', key: '', models: [] }
  };
  let draftPriorityOrder = [...DEFAULT_PRIORITY_ORDER];

  function normalizePriorityOrder(rawOrder) {
    if (MP.storage && typeof MP.storage.normalizeAiPriorityOrder === 'function') {
      return MP.storage.normalizeAiPriorityOrder(rawOrder);
    }
    const valid = new Set(DEFAULT_PRIORITY_ORDER);
    const out = [];
    if (Array.isArray(rawOrder)) {
      rawOrder.forEach((slot) => {
        if (typeof slot === 'string' && valid.has(slot) && !out.includes(slot)) out.push(slot);
      });
    }
    DEFAULT_PRIORITY_ORDER.forEach((slot) => {
      if (!out.includes(slot)) out.push(slot);
    });
    return out;
  }

  function isNoAccessOrZeroQuotaMessage(msg) {
    const text = String(msg || '').toLowerCase();
    return (
      /limit:\s*0\b/.test(text) ||
      text.includes('insufficient_quota') ||
      text.includes('credit balance') ||
      text.includes('insufficient balance') ||
      text.includes('billing') ||
      text.includes('not available in your') ||
      text.includes('does not have access') ||
      text.includes('plan') && text.includes('upgrade')
    );
  }

  function isInvalidAuthError(err) {
    const status = Number(err?.status || 0);
    if (status === 401) return true;
    return status === 400 && /api[_ ]?key|invalid.*key|auth/i.test(String(err?.message || ''));
  }

  function init(hostApi) {
    host = hostApi;
  }

  function getProviderMeta(providerId) {
    return PROVIDERS[providerId] || PROVIDERS.gemini;
  }

  function detectProviderFromKey(rawKey, currentProvider = 'gemini') {
    const key = String(rawKey || '').trim();
    if (!key) return currentProvider && PROVIDERS[currentProvider] ? currentProvider : 'gemini';
    if (key.startsWith('AIza')) return 'gemini';
    if (key.startsWith('sk-ant-')) return 'anthropic';
    if (key.startsWith('sk-or-')) return 'openrouter';
    if (key.startsWith('xai-')) return 'xai';
    if (key.startsWith('sk-proj-')) return 'openai';
    if (key.startsWith('sk-')) {
      return currentProvider === 'deepseek' ? 'deepseek' : 'openai';
    }
    return currentProvider && PROVIDERS[currentProvider] ? currentProvider : 'gemini';
  }

  function getAiSettings() {
    const st = host?.getState ? host.getState() : null;
    const raw = st?.settings?.ai || {};
    const provider = PROVIDERS[raw.provider] ? raw.provider : 'gemini';
    const provider2 = PROVIDERS[raw.provider2] ? raw.provider2 : 'gemini';
    return {
      enabled: Boolean(raw.enabled),
      provider,
      apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
      model: typeof raw.model === 'string' ? raw.model.trim() : '',
      fallbackModel: typeof raw.fallbackModel === 'string' ? raw.fallbackModel.trim() : '',
      dualKeysEnabled: Boolean(raw.dualKeysEnabled),
      provider2,
      apiKey2: typeof raw.apiKey2 === 'string' ? raw.apiKey2.trim() : '',
      model2: typeof raw.model2 === 'string' ? raw.model2.trim() : '',
      fallbackModel2: typeof raw.fallbackModel2 === 'string' ? raw.fallbackModel2.trim() : '',
      priorityOrder: normalizePriorityOrder(raw.priorityOrder),
      autoFallback: raw.autoFallback !== false,
      allowReadPortfolio: raw.allowReadPortfolio !== false,
      allowActions: raw.allowActions !== false,
      anonymizeNames: Boolean(raw.anonymizeNames)
    };
  }

  function buildExecutionChain(settings) {
    const s = settings || {};
    const prov1 = PROVIDERS[s.provider] ? s.provider : 'gemini';
    const key1 = typeof s.apiKey === 'string' ? s.apiKey.trim() : '';
    const model1 = typeof s.model === 'string' ? s.model.trim() : '';
    const fb1 = typeof s.fallbackModel === 'string' ? s.fallbackModel.trim() : '';

    const dualOn = Boolean(s.dualKeysEnabled);
    const prov2 = PROVIDERS[s.provider2] ? s.provider2 : 'gemini';
    const key2 = typeof s.apiKey2 === 'string' ? s.apiKey2.trim() : '';
    const model2 = typeof s.model2 === 'string' ? s.model2.trim() : '';
    const fb2 = typeof s.fallbackModel2 === 'string' ? s.fallbackModel2.trim() : '';

    const slotMap = {
      k1_primary: { slot: 'k1_primary', keyIndex: 1, provider: prov1, apiKey: key1, model: model1 },
      k1_fallback: { slot: 'k1_fallback', keyIndex: 1, provider: prov1, apiKey: key1, model: fb1 },
      k2_primary: { slot: 'k2_primary', keyIndex: 2, provider: prov2, apiKey: key2, model: model2 },
      k2_fallback: { slot: 'k2_fallback', keyIndex: 2, provider: prov2, apiKey: key2, model: fb2 }
    };

    const order = dualOn ? normalizePriorityOrder(s.priorityOrder) : ['k1_primary', 'k1_fallback'];
    const seen = new Set();
    const chain = [];

    for (const slot of order) {
      const entry = slotMap[slot];
      if (!entry || !entry.apiKey || !entry.model) continue;
      const dedupKey = `${entry.provider}::${entry.apiKey}::${entry.model}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      chain.push(entry);
    }

    if (s.autoFallback === false && chain.length > 1) {
      return [chain[0]];
    }
    return chain;
  }

  function getVaultKeyForStore() {
    if (!host?.getVaultKey) return null;
    return host.getVaultKey();
  }

  function isDemo() {
    return Boolean(host?.isDemoMode && host.isDemoMode());
  }

  // =========================================================================
  // Utilidad fetch con timeout y AbortController enlazado
  // =========================================================================
  async function fetchWithSignal(url, options, timeoutMs, externalSignal = null) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onExtAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', onExtAbort, { once: true });
    }
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
      if (timedOut && !externalSignal?.aborted) {
        const timeoutErr = new Error('Tiempo de espera agotado.');
        timeoutErr.name = 'TimeoutError';
        timeoutErr.isTimeout = true;
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onExtAbort);
    }
  }

  // =========================================================================
  // Descubrimiento en vivo de modelos reales por proveedor
  // =========================================================================
  function scoreModelPriority(providerId, id) {
    const lower = id.toLowerCase();
    let score = 0;

    if (providerId === 'gemini') {
      if (lower.includes('flash-lite')) score += 500;
      else if (lower.includes('flash')) score += 300;
      else if (lower.includes('hydrogen')) score += 280;
      else score += 100;
      const ver = lower.match(/gemini-(\d+(?:\.\d+)?)/);
      if (ver) score += Math.round(parseFloat(ver[1]) * 20);
      if (lower.includes('preview') || lower.includes('exp')) score -= 3;
      return score;
    }

    if (providerId === 'anthropic') {
      if (lower.includes('sonnet')) score += 400;
      else if (lower.includes('haiku')) score += 350;
      else if (lower.includes('opus')) score += 300;
      const ver = lower.match(/claude-(?:[a-z]+-)?(\d+(?:[.-]\d+)?)/);
      if (ver) score += Math.round(parseFloat(ver[1].replace('-', '.')) * 20);
      return score;
    }

    if (providerId === 'openai') {
      if (lower.includes('mini')) score += 400;
      else if (lower.includes('nano')) score += 360;
      else if (/^gpt-/.test(lower)) score += 320;
      else if (/^o\d/.test(lower)) score += 260;
      const ver = lower.match(/gpt-(\d+(?:\.\d+)?)/);
      if (ver) score += Math.round(parseFloat(ver[1]) * 20);
      if (/\d{4}-\d{2}-\d{2}/.test(lower)) score -= 25; // Preferir alias cortos
      return score;
    }

    if (providerId === 'openrouter') {
      if (lower.endsWith(':free')) score += 350;
      if (lower.includes('gemini') || lower.includes('claude') || lower.includes('gpt') || lower.includes('deepseek')) score += 150;
      if (lower.includes('flash') || lower.includes('mini') || lower.includes('haiku')) score += 80;
      return score;
    }

    if (providerId === 'deepseek') {
      if (lower === 'deepseek-chat') score += 500;
      if (lower === 'deepseek-reasoner') score += 300;
      return score;
    }

    if (providerId === 'xai') {
      if (lower.includes('fast') || lower.includes('mini')) score += 350;
      if (lower.includes('grok')) score += 200;
      return score;
    }

    return score;
  }

  function pickDefaultModels(providerId, models) {
    if (!Array.isArray(models) || models.length === 0) {
      return { primary: '', fallback: '' };
    }
    if (providerId === 'gemini') {
      const lite = models.filter((m) => m.id.toLowerCase().includes('flash-lite'));
      const primary = (lite[0] || models[0]).id;
      const fallback = lite[1]?.id || models.find((m) => m.id !== primary)?.id || primary;
      return { primary, fallback };
    }
    const primary = models[0].id;
    const fallback = models[1]?.id || primary;
    return { primary, fallback };
  }

  function buildAuthHeaders(providerId, apiKey) {
    const meta = getProviderMeta(providerId);
    if (meta.protocol === 'gemini') {
      return { 'x-goog-api-key': apiKey };
    }
    if (meta.protocol === 'anthropic') {
      return {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      };
    }
    const headers = { Authorization: `Bearer ${apiKey}` };
    if (providerId === 'openrouter') {
      headers['X-Title'] = 'MiPatrimonio';
    }
    return headers;
  }

  async function fetchAvailableModels(providerId, apiKey, externalSignal = null, keyIndex = 1) {
    const cleanKey = String(apiKey || '').trim();
    const meta = getProviderMeta(providerId);
    if (!cleanKey) {
      throw new Error('Introduce primero tu clave API.');
    }

    try {
      const resp = await fetchWithSignal(
        meta.modelsUrl,
        { method: 'GET', headers: buildAuthHeaders(meta.id, cleanKey) },
        15000,
        externalSignal
      );
      if (!resp.ok) {
        const msg = resp.status === 400 || resp.status === 401 || resp.status === 403
          ? `Clave API no válida o sin permisos en ${meta.label}.`
          : `Error al conectar con ${meta.label} (HTTP ${resp.status}).`;
        const httpErr = new Error(msg);
        httpErr.status = resp.status;
        throw httpErr;
      }

      const data = await resp.json();
      let filtered = [];

      if (meta.protocol === 'gemini') {
        const raw = Array.isArray(data?.models) ? data.models : [];
        filtered = raw
          .filter((m) => {
            if (!m || typeof m.name !== 'string') return false;
            const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
            if (!methods.includes('generateContent')) return false;
            const id = m.name.replace(/^models\//, '');
            return /^gemini-/i.test(id) && !EXCLUDED_GEMINI_PATTERNS.some((re) => re.test(id));
          })
          .map((m) => {
            const id = m.name.replace(/^models\//, '');
            return {
              id,
              displayName: (typeof m.displayName === 'string' && m.displayName.trim()) ? m.displayName.trim() : id,
              tag: id.toLowerCase().includes('flash-lite') ? 'Flash Lite' : ''
            };
          });
      } else if (meta.protocol === 'anthropic') {
        const raw = Array.isArray(data?.data) ? data.data : [];
        filtered = raw
          .filter((m) => m && typeof m.id === 'string' && /^claude-/i.test(m.id))
          .map((m) => ({
            id: m.id,
            displayName: (typeof m.display_name === 'string' && m.display_name.trim()) ? m.display_name.trim() : m.id,
            tag: ''
          }));
      } else {
        const raw = Array.isArray(data?.data) ? data.data : [];
        filtered = raw
          .filter((m) => {
            if (!m || typeof m.id !== 'string') return false;
            const id = m.id.trim();
            if (!id) return false;
            if (EXCLUDED_OPENAI_PATTERNS.some((re) => re.test(id))) return false;
            if (meta.id === 'openai') {
              return /^(gpt-|o[1-9]|chatgpt-)/i.test(id);
            }
            if (meta.id === 'xai') {
              return /^grok/i.test(id) && !/image|imagine/i.test(id);
            }
            return true;
          })
          .map((m) => ({
            id: m.id.trim(),
            displayName: (typeof m.name === 'string' && m.name.trim()) ? m.name.trim() : m.id.trim(),
            tag: m.id.endsWith(':free') ? 'Gratis' : ''
          }));
      }

      filtered.sort((a, b) => scoreModelPriority(meta.id, b.id) - scoreModelPriority(meta.id, a.id));
      if (meta.id === 'openrouter' && filtered.length > 120) {
        filtered = filtered.slice(0, 120);
      }

      const cacheSlot = keyIndex === 2 ? 2 : 1;
      cachedModelsByKey[cacheSlot] = { provider: meta.id, key: cleanKey, models: filtered };
      return filtered;
    } catch (err) {
      if (err?.isTimeout || err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        const abortErr = new Error(`Tiempo de espera agotado al conectar con ${meta.label}.`);
        abortErr.name = err?.isTimeout ? 'TimeoutError' : 'AbortError';
        if (err?.isTimeout) abortErr.isTimeout = true;
        throw abortErr;
      }
      throw err;
    }
  }

  // =========================================================================
  // Adaptadores de llamada con herramientas (Gemini, Anthropic, OpenAI-compat)
  // =========================================================================
  function getCleanHistoryMessages(messages, options = {}) {
    const anonymizeNames = Boolean(options?.anonymizeNames);
    const statusLabels = {
      confirmed: 'Confirmada',
      discarded: 'Descartada',
      pending: 'Pendiente'
    };
    const mapped = (Array.isArray(messages) ? messages : [])
      .filter((m) => m && !m.isError && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
      .slice(-MAX_HISTORY_TURNS)
      .map((m) => {
        let text = m.text;
        if (m.role === 'assistant' && Array.isArray(m.actions) && m.actions.length > 0) {
          const validActions = m.actions.filter((a) => a && typeof a.summary === 'string' && a.summary.trim());
          if (validActions.length > 0) {
            if (anonymizeNames) {
              const counts = {};
              validActions.forEach((a) => {
                const lbl = statusLabels[a.status] || 'Pendiente';
                counts[lbl] = (counts[lbl] || 0) + 1;
              });
              const parts = Object.entries(counts).map(([lbl, cnt]) => `${cnt} ${lbl}`);
              text = `${text}\n[Estado de propuestas: ${parts.join(', ')}]`;
            } else {
              const parts = validActions.map((a) => `"${a.summary.trim()}" → ${statusLabels[a.status] || 'Pendiente'}`);
              text = `${text}\n[Estado de propuestas: ${parts.join(' | ')}]`;
            }
          }
        }
        return { role: m.role, text };
      });

    // Garantizar que el historial empieza por 'user', alterna estrictamente y no termina en 'user' huérfano
    while (mapped.length > 0 && mapped[0].role !== 'user') {
      mapped.shift();
    }
    const alternating = [];
    for (const entry of mapped) {
      const prev = alternating[alternating.length - 1];
      if (prev && prev.role === entry.role) {
        prev.text = `${prev.text}\n${entry.text}`;
      } else {
        alternating.push({ role: entry.role, text: entry.text });
      }
    }
    while (alternating.length > 0 && alternating[alternating.length - 1].role === 'user') {
      alternating.pop();
    }
    return alternating;
  }

  function buildProviderErrorPayload(err, providerId) {
    const meta = getProviderMeta(providerId);
    if (err?.isTimeout || err?.name === 'TimeoutError') {
      return {
        text: `**${meta.label}** tardó demasiado en responder (tiempo de espera agotado). Puedes volver a intentarlo o cambiar de modelo.`,
        limitsUrl: '',
        limitsLabel: '',
        showConfigBtn: true,
        canRetry: true
      };
    }
    if (err?.name === 'AbortError') {
      return { text: 'Solicitud cancelada o tiempo de espera agotado.', limitsUrl: '', limitsLabel: '', showConfigBtn: false, canRetry: true };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { text: 'No hay conexión a internet. El Asistente IA requiere conexión.', limitsUrl: '', limitsLabel: '', showConfigBtn: false, canRetry: true };
    }

    const status = Number(err?.status || 0);
    const rawMsg = String(err?.message || '');

    if (isInvalidAuthError(err)) {
      return {
        text: `Tu clave API de **${meta.label}** no es válida o ha caducado. Revísala en Ajustes.`,
        limitsUrl: meta.limitsUrl,
        limitsLabel: meta.limitsLabel,
        showConfigBtn: true,
        canRetry: false
      };
    }

    if (
      status === 402 ||
      status === 403 ||
      status === 404 ||
      (status === 429 && isNoAccessOrZeroQuotaMessage(rawMsg)) ||
      (status === 400 && isNoAccessOrZeroQuotaMessage(rawMsg))
    ) {
      return {
        text: `No tienes acceso o cuota disponible para este modelo en **${meta.label}**. Revisa a qué planes y modelos tienes acceso en tu cuenta o cambia de modelo.`,
        limitsUrl: meta.limitsUrl,
        limitsLabel: meta.limitsLabel,
        showConfigBtn: true,
        canRetry: false
      };
    }

    if (status === 503 || status === 529 || /high demand|overloaded|unavailable/i.test(rawMsg)) {
      return {
        text: `**${meta.label}** tiene alta demanda en este momento. Puedes volver a intentarlo ahora mismo o cambiar a otro modelo.`,
        limitsUrl: '',
        limitsLabel: '',
        showConfigBtn: true,
        canRetry: true
      };
    }

    if (status === 429) {
      return {
        text: `Has alcanzado el límite temporal de peticiones en **${meta.label}**. Espera unos segundos, vuelve a intentarlo o revisa tus límites.`,
        limitsUrl: meta.limitsUrl,
        limitsLabel: meta.limitsLabel,
        showConfigBtn: true,
        canRetry: true
      };
    }

    return {
      text: `No se pudo contactar con **${meta.label}** (${rawMsg || 'error de red'}).`,
      limitsUrl: '',
      limitsLabel: '',
      showConfigBtn: false,
      canRetry: true
    };
  }

  async function invokeWith429Fallback(callFn, primaryModel, fallbackModel, canFallback) {
    try {
      const data = await callFn(primaryModel);
      return { data, modelUsed: primaryModel };
    } catch (err) {
      const retryable = err?.status === 429 || err?.status === 503 || err?.status === 529;
      if (retryable && canFallback && fallbackModel && fallbackModel !== primaryModel) {
        const data = await callFn(fallbackModel);
        return { data, modelUsed: fallbackModel };
      }
      throw err;
    }
  }

  async function runGeminiProtocol({ userText, historyMessages, state, settings, signal }) {
    const apiKey = settings.apiKey;
    const primaryModel = settings.model;
    const fallbackModel = settings.fallbackModel;
    const canFallback = settings.autoFallback && fallbackModel && fallbackModel !== primaryModel;
    let activeModel = primaryModel;

    const toolDeclarations = aiTools.getToolDeclarations({
      allowReadPortfolio: settings.allowReadPortfolio,
      allowActions: settings.allowActions
    });
    const systemInstruction = aiTools.buildSystemInstruction({
      allowReadPortfolio: settings.allowReadPortfolio,
      allowActions: settings.allowActions,
      anonymizeNames: settings.anonymizeNames
    });

    const turnContents = [
      ...getCleanHistoryMessages(historyMessages, { anonymizeNames: settings.anonymizeNames }).map((m) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.text }]
      })),
      { role: 'user', parts: [{ text: userText }] }
    ];

    const accessedScopes = [];
    const proposals = [];
    let finalText = '';

    const callOne = async (modelId, allowTools = true) => {
      const body = {
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: turnContents,
        generationConfig: { temperature: 0.25, maxOutputTokens: 4096 }
      };
      if (toolDeclarations.length > 0) {
        body.tools = [{ functionDeclarations: toolDeclarations }];
        if (!allowTools) {
          body.toolConfig = { functionCallingConfig: { mode: 'NONE' } };
        }
      }
      const resp = await fetchWithSignal(
        `${PROVIDERS.gemini.chatBaseUrl}/models/${encodeURIComponent(modelId)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify(body)
        },
        REQUEST_TIMEOUT_MS,
        signal
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const err = new Error(data?.error?.message || `Error HTTP ${resp.status}`);
        err.status = resp.status;
        throw err;
      }
      return data;
    };

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const allowTools = round < MAX_TOOL_ROUNDS;
      const { data, modelUsed } = await invokeWith429Fallback((m) => callOne(m, allowTools), activeModel, fallbackModel, canFallback);
      activeModel = modelUsed;

      const modelContent = data?.candidates?.[0]?.content;
      const parts = Array.isArray(modelContent?.parts) ? modelContent.parts : [];
      const fnCalls = parts.filter((p) => p && p.functionCall && typeof p.functionCall.name === 'string');
      const textChunk = parts
        .filter((p) => typeof p?.text === 'string' && !p.thought)
        .map((p) => p.text)
        .join('')
        .trim();

      if (fnCalls.length === 0 || round === MAX_TOOL_ROUNDS) {
        finalText = textChunk;
        break;
      }

      turnContents.push(modelContent);
      const fnResponseParts = fnCalls.map((part) => {
        const { name, args } = part.functionCall;
        const exec = aiTools.executeToolCall(name, args || {}, state, settings);
        if (exec.accessedScope && !accessedScopes.includes(exec.accessedScope)) {
          accessedScopes.push(exec.accessedScope);
        }
        if (exec.proposal) proposals.push(exec.proposal);
        if (Array.isArray(exec.proposals)) proposals.push(...exec.proposals);
        return { functionResponse: { name, response: { result: exec.response } } };
      });
      turnContents.push({ role: 'user', parts: fnResponseParts });
    }

    return finalizeTurnResult(finalText, proposals, accessedScopes, activeModel);
  }

  async function runAnthropicProtocol({ userText, historyMessages, state, settings, signal }) {
    const apiKey = settings.apiKey;
    const primaryModel = settings.model;
    const fallbackModel = settings.fallbackModel;
    const canFallback = settings.autoFallback && fallbackModel && fallbackModel !== primaryModel;
    let activeModel = primaryModel;

    const tools = aiTools.getAnthropicTools({
      allowReadPortfolio: settings.allowReadPortfolio,
      allowActions: settings.allowActions
    });
    const systemInstruction = aiTools.buildSystemInstruction({
      allowReadPortfolio: settings.allowReadPortfolio,
      allowActions: settings.allowActions,
      anonymizeNames: settings.anonymizeNames
    });

    const messages = [
      ...getCleanHistoryMessages(historyMessages, { anonymizeNames: settings.anonymizeNames }).map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.text
      })),
      { role: 'user', content: userText }
    ];

    const accessedScopes = [];
    const proposals = [];
    let finalText = '';

    const callOne = async (modelId, allowTools = true) => {
      const body = {
        model: modelId,
        max_tokens: 2048,
        system: systemInstruction,
        messages
      };
      if (tools.length > 0) {
        body.tools = tools;
        if (!allowTools) {
          body.tool_choice = { type: 'none' };
        }
      }
      const resp = await fetchWithSignal(
        PROVIDERS.anthropic.chatUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildAuthHeaders('anthropic', apiKey)
          },
          body: JSON.stringify(body)
        },
        REQUEST_TIMEOUT_MS,
        signal
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const err = new Error(data?.error?.message || `Error HTTP ${resp.status}`);
        err.status = resp.status;
        throw err;
      }
      return data;
    };

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const allowTools = round < MAX_TOOL_ROUNDS;
      const { data, modelUsed } = await invokeWith429Fallback((m) => callOne(m, allowTools), activeModel, fallbackModel, canFallback);
      activeModel = modelUsed;

      const blocks = Array.isArray(data?.content) ? data.content : [];
      const toolUses = blocks.filter((b) => b && b.type === 'tool_use' && typeof b.name === 'string');
      const textChunk = blocks
        .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('')
        .trim();

      if (toolUses.length === 0 || round === MAX_TOOL_ROUNDS) {
        finalText = textChunk;
        break;
      }

      messages.push({ role: 'assistant', content: blocks });
      const toolResults = toolUses.map((tu) => {
        const exec = aiTools.executeToolCall(tu.name, tu.input || {}, state, settings);
        if (exec.accessedScope && !accessedScopes.includes(exec.accessedScope)) {
          accessedScopes.push(exec.accessedScope);
        }
        if (exec.proposal) proposals.push(exec.proposal);
        if (Array.isArray(exec.proposals)) proposals.push(...exec.proposals);
        return {
          type: 'tool_result',
          tool_use_id: tu.id,
          content: JSON.stringify(exec.response)
        };
      });
      messages.push({ role: 'user', content: toolResults });
    }

    return finalizeTurnResult(finalText, proposals, accessedScopes, activeModel);
  }

  async function runOpenAiCompatibleProtocol({ userText, historyMessages, state, settings, signal }) {
    const meta = getProviderMeta(settings.provider);
    const apiKey = settings.apiKey;
    const primaryModel = settings.model;
    const fallbackModel = settings.fallbackModel;
    const canFallback = settings.autoFallback && fallbackModel && fallbackModel !== primaryModel;
    let activeModel = primaryModel;

    const tools = aiTools.getOpenAiTools({
      allowReadPortfolio: settings.allowReadPortfolio,
      allowActions: settings.allowActions
    });
    const systemInstruction = aiTools.buildSystemInstruction({
      allowReadPortfolio: settings.allowReadPortfolio,
      allowActions: settings.allowActions,
      anonymizeNames: settings.anonymizeNames
    });

    const messages = [
      { role: 'system', content: systemInstruction },
      ...getCleanHistoryMessages(historyMessages, { anonymizeNames: settings.anonymizeNames }).map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.text
      })),
      { role: 'user', content: userText }
    ];

    const accessedScopes = [];
    const proposals = [];
    let finalText = '';

    const callOne = async (modelId, allowTools = true) => {
      const isOpenAiReasoning = (meta.id === 'openai' || meta.id === 'openrouter') && /^(?:openai\/)?(o[1-9]|gpt-5)/i.test(modelId);
      const body = {
        model: modelId,
        messages
      };
      if (!isOpenAiReasoning) {
        body.temperature = 0.25;
        body.max_tokens = 2048;
      } else {
        body.max_completion_tokens = 4096;
      }
      if (tools.length > 0) {
        body.tools = tools;
        body.tool_choice = allowTools ? 'auto' : 'none';
      }
      const resp = await fetchWithSignal(
        meta.chatUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildAuthHeaders(meta.id, apiKey)
          },
          body: JSON.stringify(body)
        },
        REQUEST_TIMEOUT_MS,
        signal
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const err = new Error(data?.error?.message || `Error HTTP ${resp.status}`);
        err.status = resp.status;
        throw err;
      }
      return data;
    };

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const allowTools = round < MAX_TOOL_ROUNDS;
      const { data, modelUsed } = await invokeWith429Fallback((m) => callOne(m, allowTools), activeModel, fallbackModel, canFallback);
      activeModel = modelUsed;

      const msg = data?.choices?.[0]?.message;
      const toolCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];
      const textChunk = typeof msg?.content === 'string' ? msg.content.trim() : '';

      if (toolCalls.length === 0 || round === MAX_TOOL_ROUNDS) {
        finalText = textChunk;
        break;
      }

      messages.push(msg);
      for (const tc of toolCalls) {
        const fnName = tc?.function?.name || '';
        let parsedArgs = {};
        let parseFailed = false;
        if (tc?.function?.arguments) {
          try {
            const parsed = JSON.parse(tc.function.arguments);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              parsedArgs = parsed;
            } else {
              parseFailed = true;
            }
          } catch {
            parseFailed = true;
          }
        }
        if (parseFailed) {
          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify({
              ok: false,
              error: 'Los argumentos JSON de la herramienta están incompletos o malformados. Reintenta con JSON válido.'
            })
          });
          continue;
        }
        const exec = aiTools.executeToolCall(fnName, parsedArgs, state, settings);
        if (exec.accessedScope && !accessedScopes.includes(exec.accessedScope)) {
          accessedScopes.push(exec.accessedScope);
        }
        if (exec.proposal) proposals.push(exec.proposal);
        if (Array.isArray(exec.proposals)) proposals.push(...exec.proposals);
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(exec.response)
        });
      }
    }

    return finalizeTurnResult(finalText, proposals, accessedScopes, activeModel);
  }

  function formatAccessedScopesLabel(accessedScopes) {
    const raw = Array.isArray(accessedScopes) ? accessedScopes.filter((s) => typeof s === 'string' && s.trim()) : [];
    if (raw.length === 0) return 'Sin consultar tus datos';

    const singleNames = [];
    const singleSubNames = [];
    const otherScopes = [];
    for (const scope of raw) {
      const m = scope.match(/^1 activo \((.+)\)$/);
      const mSub = !m ? scope.match(/^1 suscripción \((.+)\)$/) : null;
      if (m) {
        singleNames.push(m[1].trim());
      } else if (mSub) {
        singleSubNames.push(mSub[1].trim());
      } else if (!otherScopes.includes(scope)) {
        otherScopes.push(scope);
      }
    }

    const parts = [...otherScopes];
    if (singleNames.length === 1) {
      parts.push(`1 activo (${singleNames[0]})`);
    } else if (singleNames.length === 2) {
      const short = singleNames.map((n) => (n.length > 18 ? `${n.slice(0, 17).trim()}…` : n));
      parts.push(`2 activos (${short.join(', ')})`);
    } else if (singleNames.length >= 3) {
      parts.push(`${singleNames.length} activos`);
    }

    if (singleSubNames.length === 1) {
      parts.push(`1 suscripción (${singleSubNames[0]})`);
    } else if (singleSubNames.length === 2) {
      const short = singleSubNames.map((n) => (n.length > 18 ? `${n.slice(0, 17).trim()}…` : n));
      parts.push(`2 suscripciones (${short.join(', ')})`);
    } else if (singleSubNames.length >= 3) {
      parts.push(`${singleSubNames.length} suscripciones`);
    }

    const capped = parts.length > 3
      ? [...parts.slice(0, 3), `+${parts.length - 3} más`]
      : parts;
    return `Consultó: ${capped.join(' · ')}`;
  }

  function finalizeTurnResult(finalText, proposals, accessedScopes, activeModel) {
    let text = finalText;
    if (!text) {
      if (proposals.length > 0) {
        text = 'He preparado el cambio solicitado. Revísalo abajo y pulsa **Confirmar** para aplicarlo.';
      } else {
        text = 'No recibí una respuesta de texto del modelo. Intenta reformular tu pregunta.';
      }
    }
    const privacyUsedData = accessedScopes.length > 0;
    const privacyLabel = formatAccessedScopesLabel(accessedScopes);

    return {
      text,
      actions: proposals,
      privacyUsedData,
      privacyLabel,
      modelUsed: activeModel
    };
  }

  function isFailoverEligibleError(err, currentStep, nextStep) {
    if (!nextStep) return false;
    if (err?.isTimeout || err?.name === 'TimeoutError') return true;
    if (err?.name === 'AbortError') return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

    const status = Number(err?.status || 0);
    if (
      status === 429 ||
      status === 500 ||
      status === 502 ||
      status === 503 ||
      status === 504 ||
      status === 529 ||
      status === 402 ||
      status === 403 ||
      status === 404
    ) {
      return true;
    }
    if (status === 400 && isNoAccessOrZeroQuotaMessage(err?.message)) {
      return true;
    }
    if (isInvalidAuthError(err)) {
      return nextStep.apiKey !== currentStep.apiKey || nextStep.provider !== currentStep.provider;
    }
    if (status === 0) {
      return nextStep.provider !== currentStep.provider || nextStep.apiKey !== currentStep.apiKey;
    }
    return false;
  }

  async function runSingleProviderTurn(step, params) {
    const stepSettings = {
      ...params.settings,
      provider: step.provider,
      apiKey: step.apiKey,
      model: step.model,
      fallbackModel: '',
      autoFallback: false
    };
    const meta = getProviderMeta(step.provider);
    if (meta.protocol === 'anthropic') {
      return runAnthropicProtocol({ ...params, settings: stepSettings });
    }
    if (meta.protocol === 'openai') {
      return runOpenAiCompatibleProtocol({ ...params, settings: stepSettings });
    }
    return runGeminiProtocol({ ...params, settings: stepSettings });
  }

  async function runAiTurn(params) {
    const chain = buildExecutionChain(params.settings);
    if (chain.length === 0) {
      throw new Error('No hay ningún modelo seleccionado. Abre Ajustes → Asistente IA y pulsa «Probar y cargar modelos».');
    }

    const failedAuthKeys = new Set();
    const authKeyId = (s) => `${s.provider}::${s.apiKey}`;
    let lastError = null;

    for (let i = 0; i < chain.length; i++) {
      const step = chain[i];
      if (failedAuthKeys.has(authKeyId(step))) continue;

      try {
        const res = await runSingleProviderTurn(step, params);
        const usedFallback = i > 0;
        const provMeta = getProviderMeta(step.provider);
        return {
          ...res,
          providerUsed: step.provider,
          modelUsed: step.model,
          slotUsed: step.slot,
          usedFallback,
          fallbackLabel: usedFallback ? `Respaldo: ${provMeta.shortLabel} · ${step.model}` : ''
        };
      } catch (err) {
        if (err && typeof err === 'object') {
          err.providerId = step.provider;
        }
        lastError = err;
        const isNetworkProviderFailure =
          !err?.isTimeout &&
          err?.name !== 'TimeoutError' &&
          err?.name !== 'AbortError' &&
          (typeof navigator === 'undefined' || navigator.onLine !== false) &&
          Number(err?.status || 0) === 0;
        if (isInvalidAuthError(err) || isNetworkProviderFailure) {
          failedAuthKeys.add(authKeyId(step));
        }
        let nextStep = null;
        for (let j = i + 1; j < chain.length; j++) {
          if (!failedAuthKeys.has(authKeyId(chain[j]))) {
            nextStep = chain[j];
            break;
          }
        }
        if (isFailoverEligibleError(err, step, nextStep)) {
          continue;
        }
        throw err;
      }
    }

    throw lastError || new Error('No se pudo completar la consulta con los modelos configurados.');
  }

  // =========================================================================
  // Renderizado seguro (anti-XSS) y UI del chat
  // =========================================================================
  function formatAiTextToHtml(rawText) {
    const safe = utils.escapeHtml(String(rawText || ''));
    const lines = safe.split(/\r?\n/);
    const htmlBlocks = [];
    let listTag = null;

    const closeList = () => {
      if (listTag) {
        htmlBlocks.push(`</${listTag}>`);
        listTag = null;
      }
    };

    const formatInline = (line) => line
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');

    for (const line of lines) {
      const bulletMatch = line.match(/^\s*[-*•]\s+(.+)$/);
      const numMatch = line.match(/^\s*\d+\.\s+(.+)$/);
      const headMatch = line.match(/^\s*#{1,4}\s+(.+)$/);

      if (bulletMatch) {
        if (listTag !== 'ul') {
          closeList();
          htmlBlocks.push('<ul>');
          listTag = 'ul';
        }
        htmlBlocks.push(`<li>${formatInline(bulletMatch[1])}</li>`);
      } else if (numMatch) {
        if (listTag !== 'ol') {
          closeList();
          htmlBlocks.push('<ol>');
          listTag = 'ol';
        }
        htmlBlocks.push(`<li>${formatInline(numMatch[1])}</li>`);
      } else {
        closeList();
        if (headMatch) {
          htmlBlocks.push(`<p class="ai-msg-heading"><strong>${formatInline(headMatch[1])}</strong></p>`);
        } else if (line.trim() === '') {
          htmlBlocks.push('<div class="ai-msg-spacer"></div>');
        } else {
          htmlBlocks.push(`<p>${formatInline(line)}</p>`);
        }
      }
    }
    closeList();
    return htmlBlocks.join('');
  }

  function ensureConversation() {
    if (!currentConv) {
      currentConv = {
        id: utils.generateId('chat'),
        title: 'Nueva conversación',
        updatedAt: Date.now(),
        messages: []
      };
    }
    return currentConv;
  }

  async function persistConversation(conv) {
    if (isDemo() || !conv || !Array.isArray(conv.messages)) return;
    const cleanMsgs = conv.messages.filter((m) => !m.isError);
    if (cleanMsgs.length === 0) return;
    const vaultKey = getVaultKeyForStore();
    // Fail-closed: nunca guardar chats sin cifrar si el bloqueo AES-256 está activado
    if (host?.isLockEnabled && host.isLockEnabled() && !vaultKey) return;
    conv.updatedAt = Date.now();
    await aiStore.saveConversation({ ...conv, messages: cleanMsgs }, vaultKey);
  }

  async function persistCurrentConversation() {
    return persistConversation(currentConv);
  }

  function buildActionCardHtml(action) {
    const typeMeta = {
      create: { badge: 'Nuevo activo', cls: 'is-create', btn: 'Confirmar' },
      update: { badge: 'Actualizar', cls: 'is-update', btn: 'Aplicar cambio' },
      delete: { badge: 'Eliminar', cls: 'is-delete', btn: 'Eliminar' },
      snapshot: { badge: 'Snapshot', cls: 'is-snapshot', btn: 'Guardar foto' },
      'bulk-dates': { badge: 'Fechas en bloque', cls: 'is-update', btn: 'Actualizar fechas' },
      goal: { badge: 'Objetivo', cls: 'is-update', btn: 'Actualizar meta' },
      'bulk-update': { badge: 'Edición en lote', cls: 'is-update', btn: 'Aplicar cambios' },
      folder: { badge: 'Carpeta', cls: 'is-update', btn: 'Guardar carpeta' },
      tag: { badge: 'Etiqueta', cls: action.payload?.accion === 'eliminar' ? 'is-delete' : 'is-create', btn: action.payload?.accion === 'eliminar' ? 'Eliminar' : 'Crear etiqueta' },
      'sub-create': { badge: 'Nueva suscripción', cls: 'is-create', btn: 'Confirmar' },
      'sub-update': { badge: 'Actualizar suscripción', cls: 'is-update', btn: 'Aplicar cambio' },
      'sub-delete': { badge: 'Eliminar suscripción', cls: 'is-delete', btn: 'Eliminar' }
    }[action.type] || { badge: 'Acción', cls: 'is-create', btn: 'Confirmar' };

    const detailsRows = [];
    if (action.type === 'create' && action.payload?.item) {
      const it = action.payload.item;
      const catLabel = utils.CATEGORIES?.[it.category]?.title || it.category;
      detailsRows.push(`<div class="ai-action-meta">${utils.escapeHtml(catLabel)} · ${utils.escapeHtml(action.payload.effectiveTag || it.tag || 'Auto')}</div>`);
      detailsRows.push(`<div class="ai-action-amount tabular">${utils.escapeHtml(utils.formatCurrency(it.value))}</div>`);
      const extras = [];
      if (it.ticker) extras.push(`$${it.ticker}`);
      if (it.shares > 0 && it.unitPrice > 0) extras.push(`${it.shares} ud × ${utils.formatUnitPrice(it.unitPrice)}`);
      if (it.originalCost > 0) extras.push(`Coste: ${utils.formatCurrency(it.originalCost)}`);
      if (it.location) extras.push(it.location);
      if (it.areaSqm > 0) extras.push(`${it.areaSqm} m²`);
      if (it.ownershipPct > 0) extras.push(`${it.ownershipPct}% prop.`);
      if (it.purchaseYear > 0) extras.push(`Compra ${it.purchaseYear}`);
      if (it.monthlyRent > 0) extras.push(`Alquiler ${utils.formatCurrency(it.monthlyRent)}/mes`);
      if (it.annualExpenses !== undefined) extras.push(`Gastos ${utils.formatCurrency(it.annualExpenses)}/año`);
      if (it.cadastralRef) extras.push(`Catastro: ${it.cadastralRef}`);
      if (it.category === 'pasivos') {
        extras.push(it.direction === 'cobrar' ? 'A cobrar' : 'A pagar');
        if (it.installmentAmount > 0) extras.push(`Cuota ${utils.formatCurrency(it.installmentAmount)}${it.paymentFrequency ? ` (${it.paymentFrequency})` : ''}`);
        if (it.interestRate !== undefined) extras.push(`${it.interestRate}% TAE`);
        if (it.originalDebt > 0) extras.push(`Original ${utils.formatCurrency(it.originalDebt)}`);
        if (it.dueDate) extras.push(`Fin ${utils.formatDateES(it.dueDate)}`);
      }
      if (it.date && it.date !== utils.getTodayISO()) extras.push(`Fecha ${utils.formatDateES(it.date)}`);
      if (extras.length > 0) {
        detailsRows.push(`<div class="ai-action-extra tabular">${utils.escapeHtml(extras.join(' · '))}</div>`);
      }
      if (it.notes) {
        detailsRows.push(`<div class="ai-action-note">Nota: ${utils.escapeHtml(it.notes)}</div>`);
      }
    } else if (action.type === 'update' && action.diff) {
      Object.entries(action.diff).forEach(([field, change]) => {
        const labelMap = {
          value: 'Importe', name: 'Nombre', category: 'Categoría', tag: 'Etiqueta', notes: 'Nota',
          originalCost: 'Coste original', ticker: 'Ticker', shares: 'Unidades', unitPrice: 'Precio ud.',
          location: 'Ubicación', cadastralRef: 'Catastro', areaSqm: 'Superficie', ownershipPct: 'Propiedad',
          monthlyRent: 'Alquiler/mes', annualExpenses: 'Gastos/año', purchaseYear: 'Año compra',
          direction: 'Tipo', paymentFrequency: 'Periodicidad', installmentAmount: 'Cuota',
          interestRate: 'TAE', originalDebt: 'Deuda original', dueDate: 'Vencimiento',
          date: 'Fecha', groupByTag: 'Agrupar', includeInPortfolio: 'En cartera'
        };
        const fmtVal = (v) => {
          if (field === 'value' || field === 'originalCost' || field === 'monthlyRent' || field === 'annualExpenses' || field === 'installmentAmount' || field === 'originalDebt') {
            return utils.formatCurrency(v);
          }
          if (field === 'areaSqm') return `${v} m²`;
          if (field === 'ownershipPct' || field === 'interestRate') return v === '—' ? '—' : `${v}%`;
          if (typeof v === 'boolean') return v ? 'Sí' : 'No';
          return String(v);
        };
        detailsRows.push(
          `<div class="ai-action-diff tabular"><span>${utils.escapeHtml(labelMap[field] || field)}:</span> ${utils.escapeHtml(fmtVal(change.from))} → <strong>${utils.escapeHtml(fmtVal(change.to))}</strong></div>`
        );
      });
    } else if (action.type === 'delete' && action.payload) {
      const catLabel = utils.CATEGORIES?.[action.payload.category]?.title || action.payload.category;
      detailsRows.push(`<div class="ai-action-meta">${utils.escapeHtml(catLabel)} · ${utils.escapeHtml(utils.formatCurrency(action.payload.value))}</div>`);
    } else if (action.type === 'snapshot' && action.payload) {
      detailsRows.push(`<div class="ai-action-meta">Patrimonio neto: <strong class="tabular">${utils.escapeHtml(utils.formatCurrency(action.payload.totalNet))}</strong></div>`);
    } else if (action.type === 'bulk-dates' && action.payload) {
      const sample = Array.isArray(action.payload.sampleNames) ? action.payload.sampleNames : [];
      const extra = action.payload.count > sample.length ? ` y ${action.payload.count - sample.length} más` : '';
      if (sample.length > 0) {
        detailsRows.push(`<div class="ai-action-meta">${utils.escapeHtml(sample.join(', ') + extra)}</div>`);
      }
    } else if (action.type === 'goal' && action.diff) {
      if (action.diff.title) {
        detailsRows.push(`<div class="ai-action-diff"><span>Título:</span> ${utils.escapeHtml(action.diff.title.from)} → <strong>${utils.escapeHtml(action.diff.title.to)}</strong></div>`);
      }
      if (action.diff.target) {
        detailsRows.push(`<div class="ai-action-diff tabular"><span>Meta:</span> ${utils.escapeHtml(utils.formatCurrency(action.diff.target.from))} → <strong>${utils.escapeHtml(utils.formatCurrency(action.diff.target.to))}</strong></div>`);
      }
    } else if (action.type === 'bulk-update' && Array.isArray(action.payload?.entries)) {
      action.payload.entries.slice(0, 6).forEach((ent) => {
        detailsRows.push(`<div class="ai-action-diff tabular">• ${utils.escapeHtml(ent.summary)}</div>`);
      });
      if (action.payload.entries.length > 6) {
        detailsRows.push(`<div class="ai-action-meta">… y ${action.payload.entries.length - 6} cambios más</div>`);
      }
    } else if (action.type === 'sub-create' && action.payload?.subscription) {
      const sub = action.payload.subscription;
      const S = MP.subscriptions;
      const catTitle = S?.SUB_CATEGORIES?.[sub.category]?.title || sub.category;
      const periodLbl = S?.formatIntervalLabel ? S.formatIntervalLabel(sub.intervalMonths, sub.autoRenew) : `Cada ${sub.intervalMonths} m`;
      detailsRows.push(`<div class="ai-action-meta">${utils.escapeHtml(catTitle)} · ${utils.escapeHtml(periodLbl)}</div>`);
      detailsRows.push(`<div class="ai-action-amount tabular">${utils.escapeHtml(utils.formatCurrency(sub.amount))}</div>`);
      const extras = [];
      if (S?.computeEquivalentCents) {
        const eq = S.computeEquivalentCents(sub.amount, sub.intervalMonths);
        extras.push(`${utils.formatCurrency(utils.fromCents(eq.monthlyC))}/mes`);
        extras.push(`${utils.formatCurrency(utils.fromCents(eq.annualC))}/año`);
      }
      if (sub.intervalMonths > 1 && S?.toMonthIndex && S?.fromMonthIndex && S?.formatCycleRange) {
        const endYm = S.fromMonthIndex(S.toMonthIndex(sub.startMonth) + sub.intervalMonths - 1);
        extras.push(`Cubre ${S.formatCycleRange(sub.startMonth, endYm)}`);
      } else if (sub.startMonth && S?.formatYearMonthShort) {
        extras.push(`Desde ${S.formatYearMonthShort(sub.startMonth)}`);
      }
      if (extras.length > 0) {
        detailsRows.push(`<div class="ai-action-extra tabular">${utils.escapeHtml(extras.join(' · '))}</div>`);
      }
      if (sub.notes) {
        detailsRows.push(`<div class="ai-action-note">Nota: ${utils.escapeHtml(sub.notes)}</div>`);
      }
    } else if (action.type === 'sub-update' && action.diff) {
      const S = MP.subscriptions;
      const subLabels = {
        name: 'Nombre',
        amount: 'Importe',
        intervalMonths: 'Periodicidad',
        startMonth: 'Mes pago/inicio',
        autoRenew: 'Renovación',
        category: 'Categoría',
        paused: 'Estado',
        notes: 'Nota'
      };
      Object.entries(action.diff).forEach(([field, change]) => {
        const fmtVal = (v) => {
          if (field === 'amount') return utils.formatCurrency(v);
          if (field === 'intervalMonths') return Number(v) === 1 ? '1 mes' : `${v} meses`;
          if (field === 'startMonth') return S?.formatYearMonthShort ? S.formatYearMonthShort(v) : String(v);
          if (field === 'autoRenew') return v ? 'Automático' : 'Manual';
          if (field === 'paused') return v ? 'Pausada' : 'Activa';
          return String(v);
        };
        detailsRows.push(
          `<div class="ai-action-diff tabular"><span>${utils.escapeHtml(subLabels[field] || field)}:</span> ${utils.escapeHtml(fmtVal(change.from))} → <strong>${utils.escapeHtml(fmtVal(change.to))}</strong></div>`
        );
      });
    } else if (action.type === 'sub-delete' && action.payload) {
      const S = MP.subscriptions;
      const catTitle = S?.SUB_CATEGORIES?.[action.payload.category]?.title || action.payload.category || 'Suscripción';
      const periodLbl = S?.formatIntervalLabel
        ? S.formatIntervalLabel(action.payload.intervalMonths, action.payload.autoRenew)
        : '';
      const metaParts = [catTitle, periodLbl, utils.formatCurrency(action.payload.amount)].filter(Boolean);
      detailsRows.push(`<div class="ai-action-meta tabular">${utils.escapeHtml(metaParts.join(' · '))}</div>`);
    }

    let footerHtml = '';
    if (action.status === 'confirmed') {
      footerHtml = `<div class="ai-action-status is-confirmed">Aplicado ✓</div>`;
    } else if (action.status === 'discarded') {
      footerHtml = `<div class="ai-action-status is-discarded">Descartado</div>`;
    } else {
      const isDangerAction = action.type === 'delete' || action.type === 'sub-delete';
      footerHtml = `
        <div class="ai-action-btns">
          <button type="button" class="ai-action-btn is-secondary" data-ai-discard="${utils.escapeHtml(action.id)}">Descartar</button>
          <button type="button" class="ai-action-btn ${isDangerAction ? 'is-danger' : 'is-primary'}" data-ai-confirm="${utils.escapeHtml(action.id)}">${utils.escapeHtml(typeMeta.btn)}</button>
        </div>
      `;
    }

    const isEditable = action.status === 'pending' && (
      action.type === 'create' ||
      action.type === 'update' ||
      action.type === 'sub-create' ||
      action.type === 'sub-update'
    );
    const editBtnHtml = isEditable
      ? `<button type="button" class="ai-action-edit-btn" data-ai-edit="${utils.escapeHtml(action.id)}">Revisar / Editar</button>`
      : '';

    return `
      <div class="ai-action-card ${typeMeta.cls}${isEditable ? ' is-editable' : ''}" data-action-id="${utils.escapeHtml(action.id)}"${isEditable ? ` data-ai-edit-card="${utils.escapeHtml(action.id)}"` : ''}>
        <div class="ai-action-head">
          <span class="ai-action-badge">${utils.escapeHtml(typeMeta.badge)}</span>
          ${editBtnHtml}
        </div>
        <div class="ai-action-summary">${utils.escapeHtml(action.summary)}</div>
        ${detailsRows.join('')}
        ${footerHtml}
      </div>
    `;
  }

  function renderChatView() {
    const settings = getAiSettings();
    const setupEmpty = $('ai-setup-empty');
    const chatShell = $('ai-chat-shell');
    const modelPill = $('ai-active-model-pill');
    const demoNote = $('ai-demo-note');
    const messagesEl = $('ai-messages');
    const suggestionsEl = $('ai-suggestions');
    const sendBtn = $('btn-ai-send');

    if (!setupEmpty || !chatShell || !messagesEl) return;

    const chain = buildExecutionChain(settings);
    const isConfigured = chain.length > 0;
    setupEmpty.classList.toggle('hidden', isConfigured);
    chatShell.classList.toggle('hidden', !isConfigured);
    if (demoNote) demoNote.classList.toggle('hidden', !isDemo());

    if (modelPill) {
      if (chain.length > 0) {
        const first = chain[0];
        const provMeta = getProviderMeta(first.provider);
        const extraCount = settings.dualKeysEnabled && chain.length > 1 ? ` (+${chain.length - 1})` : '';
        modelPill.textContent = `${provMeta.shortLabel} · ${first.model}${extraCount}`;
      } else {
        modelPill.textContent = 'Sin modelo';
      }
    }

    if (!isConfigured) return;

    const conv = ensureConversation();
    const hasMsgs = conv.messages.length > 0;
    if (suggestionsEl) {
      suggestionsEl.classList.toggle('hidden', hasMsgs || isSending);
    }

    messagesEl.innerHTML = '';
    if (!hasMsgs && !isSending) {
      const welcome = document.createElement('div');
      welcome.className = 'ai-welcome-box';
      const permNotes = [];
      if (settings.allowReadPortfolio) {
        permNotes.push(settings.anonymizeNames ? 'Lectura anónima bajo demanda' : 'Lectura bajo demanda');
      } else {
        permNotes.push('Sin lectura de cartera');
      }
      permNotes.push(settings.allowActions ? 'Cambios con confirmación' : 'Solo consultas');
      welcome.innerHTML = `
        <div class="ai-welcome-star" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2c.7 5.2 4.8 9.3 10 10-5.2.7-9.3 4.8-10 10-.7-5.2-4.8-9.3-10-10 5.2-.7 9.3-4.8 10-10z"></path>
          </svg>
        </div>
        <h3>¿En qué te ayudo con tu patrimonio?</h3>
        <p>Por defecto no envío ningún dato tuyo. Solo consulto lo estrictamente necesario si me pides un cálculo o ajuste.</p>
        <div class="ai-perm-strip">${utils.escapeHtml(permNotes.join(' · '))}</div>
      `;
      messagesEl.appendChild(welcome);
    } else {
      const frag = document.createDocumentFragment();
      conv.messages.forEach((msg) => {
        const bubble = document.createElement('div');
        bubble.className = `ai-msg ${msg.role === 'user' ? 'is-user' : 'is-assistant'}`;

        if (msg.role === 'user') {
          bubble.innerHTML = `<div class="ai-msg-body">${utils.escapeHtml(msg.text).replace(/\n/g, '<br>')}</div>`;
        } else {
          const pendingActions = Array.isArray(msg.actions) ? msg.actions.filter((a) => a.status === 'pending') : [];
          const batchBarHtml = pendingActions.length >= 2
            ? `
              <div class="ai-batch-actions">
                <button type="button" class="ai-action-btn is-primary" data-ai-approve-all="${utils.escapeHtml(msg.id)}">✓ Aprobar todas (${pendingActions.length})</button>
                <button type="button" class="ai-action-btn is-secondary" data-ai-discard-all="${utils.escapeHtml(msg.id)}">Descartar todas</button>
              </div>
            `
            : '';
          const actionsHtml = Array.isArray(msg.actions) && msg.actions.length > 0
            ? `<div class="ai-actions-stack">${batchBarHtml}${msg.actions.map(buildActionCardHtml).join('')}</div>`
            : '';
          const errorActionParts = [];
          if (msg.canRetry && msg.retryPrompt) {
            errorActionParts.push(`<button type="button" class="ai-retry-btn" data-ai-retry="${utils.escapeHtml(msg.id)}">↻ Reintentar</button>`);
          }
          if (msg.errorLimitsUrl && msg.errorLimitsLabel) {
            errorActionParts.push(
              `<a class="ai-error-link" href="${utils.escapeHtml(msg.errorLimitsUrl)}" target="_blank" rel="noopener noreferrer">${utils.escapeHtml(msg.errorLimitsLabel)}</a>`
            );
          }
          if (msg.showConfigBtn) {
            errorActionParts.push('<button type="button" class="ai-error-config-btn" data-ai-open-setup="1">Cambiar modelo</button>');
          }
          const errorActionsHtml = errorActionParts.length > 0
            ? `<div class="ai-error-actions">${errorActionParts.join('')}</div>`
            : '';
          const privacyIcon = msg.privacyUsedData ? '👁' : '🔒';
          const privacyHtml = msg.privacyLabel
            ? `<div class="ai-privacy-pill ${msg.privacyUsedData ? 'is-read' : 'is-zero'}">${privacyIcon} ${utils.escapeHtml(msg.privacyLabel)}</div>`
            : '';
          const fallbackHtml = msg.fallbackLabel
            ? `<div class="ai-fallback-pill">↳ ${utils.escapeHtml(msg.fallbackLabel)}</div>`
            : '';
          const metaGroupHtml = (privacyHtml || fallbackHtml)
            ? `<div class="ai-msg-footer-meta">${privacyHtml}${fallbackHtml}</div>`
            : '';
          const copyHtml = msg.text && !msg.isError
            ? `<button type="button" class="ai-copy-btn" data-ai-copy="${utils.escapeHtml(msg.id)}" title="Copiar respuesta">Copiar</button>`
            : '';
          const footerHtml = (metaGroupHtml || copyHtml)
            ? `<div class="ai-msg-footer">${metaGroupHtml}${copyHtml}</div>`
            : '';
          bubble.innerHTML = `
            <div class="ai-msg-body">${formatAiTextToHtml(msg.text)}</div>
            ${actionsHtml}
            ${errorActionsHtml}
            ${footerHtml}
          `;
        }
        frag.appendChild(bubble);
      });

      if (isSending) {
        const typing = document.createElement('div');
        typing.className = 'ai-msg is-assistant is-typing';
        typing.innerHTML = '<div class="ai-typing-dots"><span></span><span></span><span></span></div>';
        frag.appendChild(typing);
      }
      messagesEl.appendChild(frag);
    }

    if (sendBtn) sendBtn.disabled = isSending;
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  async function onViewActivated() {
    const settings = getAiSettings();
    if (buildExecutionChain(settings).length === 0) {
      renderChatView();
      return;
    }
    if (!isDemo() && !loadedRealHistory) {
      const mySessionSeq = convSessionSeq;
      loadedRealHistory = true;
      const list = await aiStore.listConversations(getVaultKeyForStore());
      if (
        mySessionSeq !== convSessionSeq ||
        isDemo() ||
        (host?.isLockEnabled && host.isLockEnabled() && !getVaultKeyForStore())
      ) {
        return;
      }
      if (list.length > 0 && !(currentConv && currentConv.messages.length > 0)) {
        const latest = await aiStore.getConversation(list[0].id, getVaultKeyForStore());
        if (
          mySessionSeq !== convSessionSeq ||
          isDemo() ||
          (host?.isLockEnabled && host.isLockEnabled() && !getVaultKeyForStore())
        ) {
          return;
        }
        if (latest && !(currentConv && currentConv.messages.length > 0)) {
          currentConv = latest;
        }
      }
    }
    renderChatView();
  }

  function abortActiveTurn() {
    sendSeq += 1;
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    isSending = false;
  }

  function startNewConversation() {
    convSessionSeq += 1;
    abortActiveTurn();
    currentConv = {
      id: utils.generateId('chat'),
      title: 'Nueva conversación',
      updatedAt: Date.now(),
      messages: []
    };
    renderChatView();
    const input = $('ai-input');
    if (input) input.focus();
  }

  async function handleSendPrompt(rawText, { reuseLastUserMsg = false } = {}) {
    const text = String(rawText || '').trim();
    if (!text || isSending) return;

    const settings = getAiSettings();
    const activeChain = buildExecutionChain(settings);
    if (activeChain.length === 0) {
      host?.showToast('Configura primero tu clave API y modelo en Ajustes.', 'info');
      openSetupModal();
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      host?.showToast('Sin conexión a internet. Conéctate para usar el Asistente IA.', 'error');
      return;
    }

    const conv = ensureConversation();
    let prevHistory;
    if (reuseLastUserMsg && conv.messages.length > 0 && conv.messages[conv.messages.length - 1].role === 'user') {
      prevHistory = conv.messages.slice(0, -1).filter((m) => !m.isError);
    } else {
      prevHistory = conv.messages.filter((m) => !m.isError);
      if (conv.messages.length === 0) {
        conv.title = text.slice(0, 52);
      }
      conv.messages.push({
        id: utils.generateId('msg'),
        role: 'user',
        text,
        createdAt: Date.now()
      });
    }

    const input = $('ai-input');
    if (input && !reuseLastUserMsg) {
      input.value = '';
      input.style.height = '';
      input.style.overflowY = 'hidden';
    }

    const mySeq = ++sendSeq;
    isSending = true;
    activeAbortController = new AbortController();
    renderChatView();

    try {
      const result = await runAiTurn({
        userText: text,
        historyMessages: prevHistory,
        state: host.getState(),
        settings,
        signal: activeAbortController.signal
      });
      if (mySeq !== sendSeq || currentConv !== conv) return;
      conv.messages.push({
        id: utils.generateId('msg'),
        role: 'assistant',
        text: result.text,
        actions: result.actions,
        privacyUsedData: result.privacyUsedData,
        privacyLabel: result.privacyLabel,
        modelUsed: result.modelUsed,
        providerUsed: result.providerUsed,
        fallbackLabel: result.fallbackLabel || '',
        createdAt: Date.now()
      });
      await persistConversation(conv);
    } catch (err) {
      if (mySeq !== sendSeq || currentConv !== conv) return;
      if (err?.isTimeout || err?.name !== 'AbortError') {
        const errPayload = buildProviderErrorPayload(err, err?.providerId || activeChain[0]?.provider || settings.provider);
        conv.messages.push({
          id: utils.generateId('msg'),
          role: 'assistant',
          isError: true,
          text: errPayload.text,
          errorLimitsUrl: errPayload.limitsUrl,
          errorLimitsLabel: errPayload.limitsLabel,
          showConfigBtn: errPayload.showConfigBtn,
          canRetry: errPayload.canRetry,
          retryPrompt: errPayload.canRetry ? text : '',
          privacyUsedData: false,
          privacyLabel: 'Sin consultar tus datos',
          createdAt: Date.now()
        });
      }
    } finally {
      if (mySeq === sendSeq) {
        isSending = false;
        activeAbortController = null;
        renderChatView();
        host?.checkPendingSwReload?.();
      }
    }
  }

  async function handleRetryMessage(errorMsgId) {
    if (isSending || !currentConv || !Array.isArray(currentConv.messages)) return;
    const idx = currentConv.messages.findIndex((m) => m.id === errorMsgId);
    if (idx === -1) return;
    const errMsg = currentConv.messages[idx];
    const prompt = errMsg?.retryPrompt;
    if (!prompt) return;
    if (buildExecutionChain(getAiSettings()).length === 0) {
      host?.showToast('Configura primero tu clave API y modelo en Ajustes.', 'info');
      openSetupModal();
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      host?.showToast('Sin conexión a internet. Conéctate para usar el Asistente IA.', 'error');
      return;
    }
    currentConv.messages.splice(idx, 1);
    const hasTrailingSameUser = currentConv.messages.length > 0 &&
      currentConv.messages[currentConv.messages.length - 1].role === 'user' &&
      currentConv.messages[currentConv.messages.length - 1].text === prompt;
    await handleSendPrompt(prompt, { reuseLastUserMsg: hasTrailingSameUser });
  }

  async function handleCopyMessage(msgId, btnEl) {
    if (!currentConv || !Array.isArray(currentConv.messages)) return;
    const msg = currentConv.messages.find((m) => m.id === msgId);
    if (!msg || !msg.text) return;
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(msg.text);
        copied = true;
      }
    } catch {}
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = msg.text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch {}
    }
    if (copied) {
      if (btnEl) {
        btnEl.textContent = 'Copiado ✓';
        setTimeout(() => { if (btnEl.isConnected) btnEl.textContent = 'Copiar'; }, 1800);
      }
      host?.showToast('Respuesta copiada.', 'success');
    } else {
      host?.showToast('No se pudo copiar automáticamente; puedes seleccionar el texto directamente.', 'info');
    }
  }

  async function handleBatchActionDecision(msgId, confirm) {
    if (isApplyingAction) return;
    const targetConv = currentConv;
    if (!targetConv || !Array.isArray(targetConv.messages)) return;
    const msg = targetConv.messages.find((m) => m.id === msgId);
    if (!msg || !Array.isArray(msg.actions)) return;
    const pending = msg.actions.filter((a) => a.status === 'pending');
    if (pending.length === 0) return;

    isApplyingAction = true;
    try {
      if (!confirm) {
        pending.forEach((a) => { a.status = 'discarded'; });
        await persistConversation(targetConv);
        if (currentConv === targetConv) renderChatView();
        return;
      }

      const res = host?.executeAiActionsBatch
        ? await host.executeAiActionsBatch(pending)
        : { ok: false, error: 'Operación en lote no disponible.' };

      if (res?.ok) {
        pending.forEach((a) => { a.status = 'confirmed'; });
        await persistConversation(targetConv);
        if (currentConv === targetConv) renderChatView();
      } else if (res?.error) {
        host?.showToast(res.error, 'error');
      }
    } finally {
      isApplyingAction = false;
      host?.checkPendingSwReload?.();
    }
  }

  function findActionInCurrentConv(actionId) {
    if (!currentConv || !Array.isArray(currentConv.messages)) return null;
    for (const msg of currentConv.messages) {
      if (!Array.isArray(msg.actions)) continue;
      const found = msg.actions.find((a) => a.id === actionId);
      if (found) return found;
    }
    return null;
  }

  function handleEditPendingAction(actionId) {
    const targetConv = currentConv;
    const action = findActionInCurrentConv(actionId);
    if (!targetConv || !action || action.status !== 'pending') return;

    if (action.type === 'sub-create' || action.type === 'sub-update') {
      const draftSub = action.type === 'sub-create' ? action.payload?.subscription : action.payload?.nextSub;
      if (!draftSub || !host?.openAiSubActionEditor) return;
      host.openAiSubActionEditor(draftSub, {
        title: 'Revisar',
        saveLabel: 'Guardar',
        showPaused: action.type === 'sub-update',
        onSaveDraft: async (editedSub) => {
          aiTools.rebuildActionFromEditedSubscription(host.getState(), action, editedSub);
          await persistConversation(targetConv);
          if (currentConv === targetConv) renderChatView();
          host.showToast('Tarjeta actualizada. Pulsa Confirmar para guardarla.', 'info');
        },
        onSaveAndApply: async (editedSub) => {
          if (isApplyingAction || action.status !== 'pending') return;
          isApplyingAction = true;
          try {
            aiTools.rebuildActionFromEditedSubscription(host.getState(), action, editedSub);
            const res = await host.executeAiAction(action);
            if (res?.ok) {
              action.status = 'confirmed';
              await persistConversation(targetConv);
              if (currentConv === targetConv) renderChatView();
            } else {
              await persistConversation(targetConv);
              if (currentConv === targetConv) renderChatView();
              if (res?.error) host.showToast(res.error, 'error');
            }
          } finally {
            isApplyingAction = false;
          }
        }
      });
      return;
    }

    if (action.type !== 'create' && action.type !== 'update') return;
    const draftItem = action.type === 'create' ? action.payload?.item : action.payload?.nextItem;
    if (!draftItem || !host?.openAiActionEditor) return;

    host.openAiActionEditor(draftItem, {
      title: 'Revisar',
      saveLabel: 'Guardar',
      onSaveDraft: async (editedItem) => {
        aiTools.rebuildActionFromEditedItem(host.getState(), action, editedItem);
        await persistConversation(targetConv);
        if (currentConv === targetConv) renderChatView();
        host.showToast('Tarjeta actualizada. Pulsa Confirmar para guardarla.', 'info');
      },
      onSaveAndApply: async (editedItem) => {
        if (isApplyingAction || action.status !== 'pending') return;
        isApplyingAction = true;
        try {
          aiTools.rebuildActionFromEditedItem(host.getState(), action, editedItem);
          const res = await host.executeAiAction(action);
          if (res?.ok) {
            action.status = 'confirmed';
            await persistConversation(targetConv);
            if (currentConv === targetConv) renderChatView();
          } else {
            await persistConversation(targetConv);
            if (currentConv === targetConv) renderChatView();
            if (res?.error) host.showToast(res.error, 'error');
          }
        } finally {
          isApplyingAction = false;
        }
      }
    });
  }

  async function handleActionDecision(actionId, confirm) {
    if (isApplyingAction) return;
    const targetConv = currentConv;
    const action = findActionInCurrentConv(actionId);
    if (!targetConv || !action || action.status !== 'pending') return;

    isApplyingAction = true;
    try {
      if (!confirm) {
        action.status = 'discarded';
        await persistConversation(targetConv);
        if (currentConv === targetConv) renderChatView();
        return;
      }

      const res = await host.executeAiAction(action);
      if (res?.ok) {
        action.status = 'confirmed';
        await persistConversation(targetConv);
        if (currentConv === targetConv) renderChatView();
      } else if (res?.error) {
        host?.showToast(res.error, 'error');
      }
    } finally {
      isApplyingAction = false;
      host?.checkPendingSwReload?.();
    }
  }

  // =========================================================================
  // Modal: Historial de conversaciones (IndexedDB)
  // =========================================================================
  async function openHistoryModal() {
    const listEl = $('ai-history-list');
    const clearBtn = $('btn-ai-clear-history');
    if (!listEl) return;

    if (isDemo()) {
      listEl.innerHTML = '<p class="form-helper">En Modo Demo las conversaciones son temporales y no se guardan en tu historial real.</p>';
      if (clearBtn) clearBtn.classList.add('hidden');
      host?.openModal('modal-ai-history');
      return;
    }

    const items = await aiStore.listConversations(getVaultKeyForStore());
    if (clearBtn) clearBtn.classList.toggle('hidden', items.length === 0);

    if (items.length === 0) {
      listEl.innerHTML = '<p class="form-helper">Aún no tienes conversaciones guardadas.</p>';
    } else {
      listEl.innerHTML = items.map((c) => {
        const isCurrent = currentConv && currentConv.id === c.id;
        const d = new Date(c.updatedAt);
        const dateStr = Number.isFinite(d.getTime())
          ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
          : '';
        return `
          <div class="ai-history-item${isCurrent ? ' is-current' : ''}">
            <button type="button" class="ai-history-open" data-ai-open-chat="${utils.escapeHtml(c.id)}">
              <span class="ai-history-title">${utils.escapeHtml(c.title)}</span>
              <span class="ai-history-meta">${utils.escapeHtml(dateStr)} · ${c.messageCount} msgs</span>
            </button>
            <button type="button" class="icon-btn ai-history-del" data-ai-del-chat="${utils.escapeHtml(c.id)}" aria-label="Eliminar conversación">✕</button>
          </div>
        `;
      }).join('');
    }
    host?.openModal('modal-ai-history');
  }

  // =========================================================================
  // Modal: Configuración Multi-Proveedor (1 o 2 claves + prioridad 1 → 4)
  // =========================================================================
  function getKeyDomRefs(keyIndex) {
    const isSecond = keyIndex === 2;
    return {
      provSelect: $(isSecond ? 'ai-select-provider-2' : 'ai-select-provider'),
      keyInput: $(isSecond ? 'ai-input-key-2' : 'ai-input-key'),
      toggleBtn: $(isSecond ? 'btn-ai-toggle-key-2' : 'btn-ai-toggle-key'),
      testBtn: $(isSecond ? 'btn-ai-test-key-2' : 'btn-ai-test-key'),
      statusEl: $(isSecond ? 'ai-test-status-2' : 'ai-test-status'),
      selPrimary: $(isSecond ? 'ai-select-model-2' : 'ai-select-model'),
      selFallback: $(isSecond ? 'ai-select-fallback-2' : 'ai-select-fallback')
    };
  }

  function updatePrivacyNoticeForProvider(providerId) {
    const el = $('ai-privacy-notice-text');
    if (!el) return;
    const meta = getProviderMeta(providerId);
    el.textContent = `Tus claves se guardan solo en este dispositivo (cifradas con AES-256 si activas bloqueo con PIN) y nunca entran en copias de seguridad. ${meta.privacyNote}`;
  }

  function populateModelSelectsForKey(keyIndex, providerId, models, selectedPrimary, selectedFallback) {
    const { selPrimary, selFallback } = getKeyDomRefs(keyIndex);
    if (!selPrimary || !selFallback) return;

    const list = Array.isArray(models) ? models.slice() : [];
    const ensurePresent = (id) => {
      if (id && !list.some((m) => m.id === id)) {
        list.unshift({ id, displayName: id, tag: '' });
      }
    };
    ensurePresent(selectedPrimary);
    ensurePresent(selectedFallback);

    if (list.length === 0) {
      const emptyOpt = keyIndex === 2
        ? '<option value="">— Prueba tu clave 2 para cargar modelos —</option>'
        : '<option value="">— Prueba tu clave para cargar modelos —</option>';
      selPrimary.innerHTML = emptyOpt;
      selFallback.innerHTML = emptyOpt;
      selPrimary.disabled = true;
      selFallback.disabled = true;
      renderPriorityList();
      return;
    }

    selPrimary.disabled = false;
    selFallback.disabled = false;
    const buildOptions = (selected) => list.map((m) => {
      const extraTag = m.tag ? ` (${m.tag})` : '';
      const label = m.displayName === m.id ? `${m.id}${extraTag}` : `${m.displayName} (${m.id})${extraTag}`;
      return `<option value="${utils.escapeHtml(m.id)}"${m.id === selected ? ' selected' : ''}>${utils.escapeHtml(label)}</option>`;
    }).join('');

    const defaults = pickDefaultModels(providerId, list);
    selPrimary.innerHTML = buildOptions(selectedPrimary || defaults.primary);
    selFallback.innerHTML = buildOptions(selectedFallback || defaults.fallback);
    renderPriorityList();
  }

  function getSlotPreviewFromModal(slot) {
    const isSecond = slot.startsWith('k2_');
    const isFallback = slot.endsWith('_fallback');
    const refs = getKeyDomRefs(isSecond ? 2 : 1);
    const keyVal = String(refs.keyInput?.value || '').trim();
    const provId = refs.provSelect?.value || 'gemini';
    const modelVal = String((isFallback ? refs.selFallback?.value : refs.selPrimary?.value) || '').trim();
    const provMeta = getProviderMeta(provId);

    if (keyVal && modelVal) {
      return {
        slotLabel: PRIORITY_SLOT_LABELS[slot] || slot,
        detailText: `${provMeta.shortLabel} · ${modelVal}`,
        isEmpty: false
      };
    }
    return {
      slotLabel: PRIORITY_SLOT_LABELS[slot] || slot,
      detailText: keyVal ? 'Falta cargar modelo' : 'Sin configurar',
      isEmpty: true
    };
  }

  function syncPriorityRowMetadata(listEl) {
    if (!listEl) return;
    const rows = Array.from(listEl.querySelectorAll('.ai-priority-row'));
    rows.forEach((row, idx) => {
      const rankEl = row.querySelector('.ai-priority-rank');
      if (rankEl) rankEl.textContent = String(idx + 1);
      const upBtn = row.querySelector('[data-priority-move-up]');
      const downBtn = row.querySelector('[data-priority-move-down]');
      if (upBtn) upBtn.disabled = idx === 0;
      if (downBtn) downBtn.disabled = idx === rows.length - 1;
    });
  }

  function renderPriorityList() {
    const listEl = $('ai-priority-list');
    if (!listEl) return;
    if (!$('ai-toggle-dual-keys')?.checked) return;

    const autoFallbackOn = $('ai-toggle-autofallback')?.checked !== false;
    draftPriorityOrder = normalizePriorityOrder(draftPriorityOrder);
    const previews = draftPriorityOrder.map((slot) => ({ slot, info: getSlotPreviewFromModal(slot) }));
    const firstConfiguredIdx = previews.findIndex((p) => !p.info.isEmpty);
    listEl.innerHTML = previews.map(({ slot, info }, idx) => {
      const isPaused = !autoFallbackOn && !info.isEmpty && firstConfiguredIdx !== -1 && idx > firstConfiguredIdx;
      const detailText = isPaused
        ? (info.isEmpty ? info.detailText : `${info.detailText} · pausado (respaldo desactivado)`)
        : info.detailText;
      return `
        <div class="ai-priority-row${info.isEmpty || isPaused ? ' is-empty' : ''}" data-priority-slot="${utils.escapeHtml(slot)}">
          <span class="ai-priority-handle" data-priority-drag="${utils.escapeHtml(slot)}" title="Arrastra para reordenar" aria-label="Arrastrar ${utils.escapeHtml(info.slotLabel)}">⠿</span>
          <span class="ai-priority-rank tabular">${idx + 1}</span>
          <div class="ai-priority-info">
            <span class="ai-priority-slot">${utils.escapeHtml(info.slotLabel)}</span>
            <span class="ai-priority-model">${utils.escapeHtml(detailText)}</span>
          </div>
          <div class="ai-priority-arrows">
            <button type="button" class="ai-priority-move-btn" data-priority-move-up="${utils.escapeHtml(slot)}" aria-label="Subir prioridad"${idx === 0 ? ' disabled' : ''}>↑</button>
            <button type="button" class="ai-priority-move-btn" data-priority-move-down="${utils.escapeHtml(slot)}" aria-label="Bajar prioridad"${idx === draftPriorityOrder.length - 1 ? ' disabled' : ''}>↓</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function movePrioritySlot(slot, delta) {
    const idx = draftPriorityOrder.indexOf(slot);
    if (idx === -1) return;
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= draftPriorityOrder.length) return;
    const copy = draftPriorityOrder.slice();
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    draftPriorityOrder = copy;
    renderPriorityList();
  }

  function syncDualKeysUi() {
    const dualOn = Boolean($('ai-toggle-dual-keys')?.checked);
    $('ai-key1-card')?.classList.toggle('is-plain', !dualOn);
    $('ai-key1-heading')?.classList.toggle('hidden', !dualOn);
    const lblModel1 = $('ai-label-model-1');
    if (lblModel1) lblModel1.textContent = dualOn ? 'OPCIÓN 1 (PRINCIPAL · CLAVE 1)' : 'MODELO PRINCIPAL';
    const lblFb1 = $('ai-label-fallback-1');
    if (lblFb1) lblFb1.textContent = dualOn ? 'OPCIÓN 2 (RESPALDO · CLAVE 1)' : 'MODELO DE RESPALDO (SI SE AGOTA LA CUOTA)';
    $('ai-key2-section')?.classList.toggle('hidden', !dualOn);
    $('ai-priority-section')?.classList.toggle('hidden', !dualOn);
    if (dualOn) renderPriorityList();
  }

  function abortTestForSlot(keyIndex) {
    const slot = keyIndex === 2 ? 2 : 1;
    testSeqBySlot[slot] += 1;
    if (testAbortBySlot[slot]) {
      testAbortBySlot[slot].abort();
      testAbortBySlot[slot] = null;
    }
    const refs = getKeyDomRefs(slot);
    if (refs.testBtn) refs.testBtn.disabled = false;
  }

  function clearKeyInputsInDom() {
    [1, 2].forEach((slot) => {
      const refs = getKeyDomRefs(slot);
      if (refs.keyInput) {
        refs.keyInput.value = '';
        refs.keyInput.type = 'password';
      }
      if (refs.toggleBtn) refs.toggleBtn.textContent = 'Mostrar';
    });
  }

  function onSetupModalClosed() {
    setupModalSeq += 1;
    abortTestForSlot(1);
    abortTestForSlot(2);
    clearKeyInputsInDom();
  }

  function openSetupModal() {
    if (host?.guardNotDemoMode && host.guardNotDemoMode()) return;
    setupModalSeq += 1;
    abortTestForSlot(1);
    abortTestForSlot(2);
    const settings = getAiSettings();
    draftPriorityOrder = normalizePriorityOrder(settings.priorityOrder);

    verifiedKeyBySlot[1] = (settings.apiKey && settings.model)
      ? { provider: settings.provider, key: settings.apiKey }
      : { provider: '', key: '' };
    verifiedKeyBySlot[2] = (settings.apiKey2 && settings.model2)
      ? { provider: settings.provider2, key: settings.apiKey2 }
      : { provider: '', key: '' };

    const refs1 = getKeyDomRefs(1);
    if (refs1.provSelect) refs1.provSelect.value = settings.provider;
    if (refs1.keyInput) {
      refs1.keyInput.value = settings.apiKey;
      refs1.keyInput.type = 'password';
    }
    if (refs1.toggleBtn) refs1.toggleBtn.textContent = 'Mostrar';
    if (refs1.statusEl) {
      refs1.statusEl.textContent = settings.apiKey
        ? 'Pulsa «Probar y cargar modelos» para refrescar la lista de tu cuenta.'
        : 'Pega tu clave API y pulsa «Probar y cargar modelos».';
    }

    const refs2 = getKeyDomRefs(2);
    if (refs2.provSelect) refs2.provSelect.value = settings.provider2;
    if (refs2.keyInput) {
      refs2.keyInput.value = settings.apiKey2;
      refs2.keyInput.type = 'password';
    }
    if (refs2.toggleBtn) refs2.toggleBtn.textContent = 'Mostrar';
    if (refs2.statusEl) {
      refs2.statusEl.textContent = settings.apiKey2
        ? 'Pulsa «Probar y cargar modelos» para refrescar la lista de tu cuenta 2.'
        : 'Pega tu segunda clave API y pulsa «Probar y cargar modelos».';
    }

    const dualToggle = $('ai-toggle-dual-keys');
    if (dualToggle) dualToggle.checked = Boolean(settings.dualKeysEnabled);

    $('ai-toggle-autofallback').checked = settings.autoFallback;
    $('ai-toggle-allow-read').checked = settings.allowReadPortfolio;
    $('ai-toggle-allow-actions').checked = settings.allowActions;
    $('ai-toggle-anonymize').checked = settings.anonymizeNames;
    $('ai-disconnect-wrap')?.classList.toggle('hidden', !settings.apiKey && !(settings.dualKeysEnabled && settings.apiKey2));

    updatePrivacyNoticeForProvider(settings.provider);
    const models1 = (cachedModelsByKey[1].provider === settings.provider && cachedModelsByKey[1].key === settings.apiKey)
      ? cachedModelsByKey[1].models
      : [];
    populateModelSelectsForKey(1, settings.provider, models1, settings.model, settings.fallbackModel);
    const models2 = (cachedModelsByKey[2].provider === settings.provider2 && cachedModelsByKey[2].key === settings.apiKey2)
      ? cachedModelsByKey[2].models
      : [];
    populateModelSelectsForKey(2, settings.provider2, models2, settings.model2, settings.fallbackModel2);
    syncDualKeysUi();
    host?.openModal('modal-ai-setup');
  }

  async function handleTestApiKeyForSlot(keyIndex = 1) {
    const slot = keyIndex === 2 ? 2 : 1;
    const refs = getKeyDomRefs(slot);
    const apiKey = String(refs.keyInput?.value || '').trim();
    if (!apiKey) {
      if (refs.statusEl) refs.statusEl.textContent = slot === 2 ? 'Introduce primero la clave API 2.' : 'Introduce primero una clave API.';
      return null;
    }

    const detected = detectProviderFromKey(apiKey, refs.provSelect?.value || 'gemini');
    if (refs.provSelect) refs.provSelect.value = detected;
    if (slot === 1) updatePrivacyNoticeForProvider(detected);

    abortTestForSlot(slot);
    const myTestSeq = testSeqBySlot[slot];
    const controller = new AbortController();
    testAbortBySlot[slot] = controller;

    const meta = getProviderMeta(detected);
    if (refs.testBtn) refs.testBtn.disabled = true;
    if (refs.statusEl) refs.statusEl.textContent = `Conectando con ${meta.label}...`;
    try {
      const models = await fetchAvailableModels(detected, apiKey, controller.signal, slot);
      if (myTestSeq !== testSeqBySlot[slot]) return null;
      if (models.length === 0) {
        verifiedKeyBySlot[slot] = { provider: '', key: '' };
        populateModelSelectsForKey(slot, detected, [], '', '');
        if (refs.statusEl) refs.statusEl.textContent = `Conexión correcta, pero no se detectaron modelos de texto en ${meta.label}.`;
        return [];
      }
      verifiedKeyBySlot[slot] = { provider: detected, key: apiKey };
      const defaults = pickDefaultModels(detected, models);
      const currentSettings = getAiSettings();
      const prevProv = slot === 2 ? currentSettings.provider2 : currentSettings.provider;
      const prevPrimary = slot === 2 ? currentSettings.model2 : currentSettings.model;
      const prevFallback = slot === 2 ? currentSettings.fallbackModel2 : currentSettings.fallbackModel;
      const sameProv = prevProv === detected;
      const preferredPrimary = sameProv && models.some((m) => m.id === prevPrimary) ? prevPrimary : defaults.primary;
      const preferredFallback = sameProv && models.some((m) => m.id === prevFallback) ? prevFallback : defaults.fallback;
      populateModelSelectsForKey(slot, detected, models, preferredPrimary, preferredFallback);
      if (refs.statusEl) {
        refs.statusEl.textContent = `Conexión correcta con ${meta.label} ✓ · ${models.length} modelos cargados.`;
      }
      return models;
    } catch (err) {
      if (myTestSeq !== testSeqBySlot[slot]) return null;
      const isAuthFailure = isInvalidAuthError(err) || Number(err?.status) === 403;
      const isSameVerifiedKey = verifiedKeyBySlot[slot].key === apiKey && verifiedKeyBySlot[slot].provider === detected;
      // Conservar modelos ya válidos ante cortes de red puntuales; limpiar si la clave cambió o falló la autenticación
      if (isAuthFailure || !isSameVerifiedKey) {
        verifiedKeyBySlot[slot] = { provider: '', key: '' };
        populateModelSelectsForKey(slot, detected, [], '', '');
      }
      if (refs.statusEl) refs.statusEl.textContent = err?.message || 'Error al probar la conexión.';
      return null;
    } finally {
      if (myTestSeq === testSeqBySlot[slot]) {
        testAbortBySlot[slot] = null;
        if (refs.testBtn) refs.testBtn.disabled = false;
      }
    }
  }

  async function handleSaveSetup() {
    if (isSavingSetup) return;
    if (host?.guardNotDemoMode && host.guardNotDemoMode()) return;

    const myModalSeq = setupModalSeq;
    const saveBtn = $('btn-save-ai-setup');
    const discBtn = $('btn-ai-disconnect');
    isSavingSetup = true;
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Guardando...';
    }
    if (discBtn) discBtn.disabled = true;

    try {
      const refs1 = getKeyDomRefs(1);
      const apiKey = String(refs1.keyInput?.value || '').trim().slice(0, 200);
      let provider = detectProviderFromKey(apiKey, refs1.provSelect?.value || 'gemini');
      if (refs1.provSelect) refs1.provSelect.value = provider;

      let model = String(refs1.selPrimary?.value || '').trim().slice(0, 120);
      let fallbackModel = String(refs1.selFallback?.value || '').trim().slice(0, 120);

      const needsVerify1 = Boolean(apiKey) && (
        !model ||
        apiKey !== verifiedKeyBySlot[1].key ||
        provider !== verifiedKeyBySlot[1].provider
      );
      if (needsVerify1) {
        const loaded = await handleTestApiKeyForSlot(1);
        if (myModalSeq !== setupModalSeq) return;
        if (!loaded || loaded.length === 0) return;
        provider = detectProviderFromKey(apiKey, refs1.provSelect?.value || provider);
        model = String(refs1.selPrimary?.value || '').trim().slice(0, 120);
        fallbackModel = String(refs1.selFallback?.value || '').trim().slice(0, 120);
      }

      const dualKeysEnabled = Boolean($('ai-toggle-dual-keys')?.checked);
      const refs2 = getKeyDomRefs(2);
      const apiKey2 = String(refs2.keyInput?.value || '').trim().slice(0, 200);
      let provider2 = detectProviderFromKey(apiKey2, refs2.provSelect?.value || 'gemini');
      if (refs2.provSelect) refs2.provSelect.value = provider2;

      let model2 = String(refs2.selPrimary?.value || '').trim().slice(0, 120);
      let fallbackModel2 = String(refs2.selFallback?.value || '').trim().slice(0, 120);

      const needsVerify2 = dualKeysEnabled && Boolean(apiKey2) && (
        !model2 ||
        apiKey2 !== verifiedKeyBySlot[2].key ||
        provider2 !== verifiedKeyBySlot[2].provider
      );
      if (needsVerify2) {
        const loaded2 = await handleTestApiKeyForSlot(2);
        if (myModalSeq !== setupModalSeq) return;
        if (!loaded2 || loaded2.length === 0) return;
        provider2 = detectProviderFromKey(apiKey2, refs2.provSelect?.value || provider2);
        model2 = String(refs2.selPrimary?.value || '').trim().slice(0, 120);
        fallbackModel2 = String(refs2.selFallback?.value || '').trim().slice(0, 120);
      }

      if (myModalSeq !== setupModalSeq) return;

      const autoFallback = Boolean($('ai-toggle-autofallback')?.checked);
      const allowReadPortfolio = Boolean($('ai-toggle-allow-read')?.checked);
      const allowActions = Boolean($('ai-toggle-allow-actions')?.checked);
      const anonymizeNames = Boolean($('ai-toggle-anonymize')?.checked);

      const hasAnyActiveKey = Boolean(apiKey || (dualKeysEnabled && apiKey2));
      const finalApiKey2 = dualKeysEnabled ? apiKey2 : '';
      const st = host.getState();
      const prevAi = JSON.parse(JSON.stringify(st.settings.ai || {}));
      st.settings.ai = {
        enabled: hasAnyActiveKey ? true : Boolean(st.settings.ai?.enabled),
        provider,
        apiKey,
        model: apiKey ? model : '',
        fallbackModel: apiKey ? fallbackModel : '',
        dualKeysEnabled,
        provider2: dualKeysEnabled ? provider2 : 'gemini',
        apiKey2: finalApiKey2,
        model2: finalApiKey2 ? model2 : '',
        fallbackModel2: finalApiKey2 ? fallbackModel2 : '',
        priorityOrder: normalizePriorityOrder(draftPriorityOrder),
        autoFallback,
        allowReadPortfolio,
        allowActions,
        anonymizeNames
      };

      if (!(await host.persistState())) {
        st.settings.ai = prevAi;
        return;
      }

      if (!dualKeysEnabled) {
        cachedModelsByKey[2] = { provider: '', key: '', models: [] };
        verifiedKeyBySlot[2] = { provider: '', key: '' };
      }

      host.closeModal('modal-ai-setup');
      host.onAiSettingsChanged();
      renderChatView();
      const activeChain = buildExecutionChain(st.settings.ai);
      const firstMeta = getProviderMeta(activeChain[0]?.provider || provider);
      let toastText;
      if (activeChain.length === 0) {
        toastText = 'Ajustes guardados (sin claves activas para el chat).';
      } else if (dualKeysEnabled && apiKey && apiKey2) {
        toastText = autoFallback
          ? `Asistente IA conectado con 2 claves (${activeChain.length} ${activeChain.length === 1 ? 'ruta activa' : 'rutas activas'}).`
          : `Asistente IA conectado (solo prioridad #1: ${firstMeta.shortLabel} · respaldo desactivado).`;
      } else {
        toastText = `Asistente IA conectado con ${firstMeta.label}.`;
      }
      host.showToast(toastText, 'success');
    } finally {
      isSavingSetup = false;
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Guardar';
      }
      if (discBtn) discBtn.disabled = false;
      host?.checkPendingSwReload?.();
    }
  }

  async function handleDisconnectAi() {
    if (isSavingSetup) return;
    if (host?.guardNotDemoMode && host.guardNotDemoMode()) return;

    const saveBtn = $('btn-save-ai-setup');
    const discBtn = $('btn-ai-disconnect');
    isSavingSetup = true;
    if (saveBtn) saveBtn.disabled = true;
    if (discBtn) discBtn.disabled = true;

    try {
      abortActiveTurn();
      abortTestForSlot(1);
      abortTestForSlot(2);
      const st = host.getState();
      const prevAi = JSON.parse(JSON.stringify(st.settings.ai || {}));
      st.settings.ai = {
        ...prevAi,
        enabled: false,
        apiKey: '',
        model: '',
        fallbackModel: '',
        dualKeysEnabled: false,
        apiKey2: '',
        model2: '',
        fallbackModel2: '',
        priorityOrder: [...DEFAULT_PRIORITY_ORDER]
      };
      if (!(await host.persistState())) {
        st.settings.ai = prevAi;
        return;
      }
      cachedModelsByKey[1] = { provider: '', key: '', models: [] };
      cachedModelsByKey[2] = { provider: '', key: '', models: [] };
      verifiedKeyBySlot[1] = { provider: '', key: '' };
      verifiedKeyBySlot[2] = { provider: '', key: '' };
      draftPriorityOrder = [...DEFAULT_PRIORITY_ORDER];
      host.closeModal('modal-ai-setup');
      host.onAiSettingsChanged();
      host.showToast('Claves borradas y Asistente IA desactivado.', 'info');
    } finally {
      isSavingSetup = false;
      if (saveBtn) saveBtn.disabled = false;
      if (discBtn) discBtn.disabled = false;
      host?.checkPendingSwReload?.();
    }
  }

  function clearTransientSession({ resetHistoryFlag = true } = {}) {
    convSessionSeq += 1;
    abortActiveTurn();
    setupModalSeq += 1;
    abortTestForSlot(1);
    abortTestForSlot(2);
    isApplyingAction = false;
    cachedModelsByKey[1] = { provider: '', key: '', models: [] };
    cachedModelsByKey[2] = { provider: '', key: '', models: [] };
    verifiedKeyBySlot[1] = { provider: '', key: '' };
    verifiedKeyBySlot[2] = { provider: '', key: '' };
    clearKeyInputsInDom();
    currentConv = null;
    if (resetHistoryFlag) loadedRealHistory = false;
    const msgsEl = $('ai-messages');
    if (msgsEl) msgsEl.innerHTML = '';
    const historyEl = $('ai-history-list');
    if (historyEl) historyEl.innerHTML = '';
    const inputEl = $('ai-input');
    if (inputEl) {
      inputEl.value = '';
      inputEl.style.height = '';
    }
  }

  function bindEvents() {
    const input = $('ai-input');
    const form = $('form-ai-composer');
    const messagesEl = $('ai-messages');
    const suggestionsEl = $('ai-suggestions');

    if (input) {
      input.addEventListener('input', () => {
        input.style.height = 'auto';
        const nextHeight = Math.min(input.scrollHeight, 110);
        input.style.height = `${nextHeight}px`;
        input.style.overflowY = input.scrollHeight > 110 ? 'auto' : 'hidden';
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          handleSendPrompt(input.value);
        }
      });
    }

    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        handleSendPrompt(input?.value || '');
      });
    }

    if (suggestionsEl) {
      suggestionsEl.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-ai-prompt]');
        if (!chip) return;
        handleSendPrompt(chip.dataset.aiPrompt);
      });
    }

    if (messagesEl) {
      messagesEl.addEventListener('click', (e) => {
        const retryBtn = e.target.closest('[data-ai-retry]');
        if (retryBtn) {
          handleRetryMessage(retryBtn.dataset.aiRetry);
          return;
        }
        const copyBtn = e.target.closest('[data-ai-copy]');
        if (copyBtn) {
          handleCopyMessage(copyBtn.dataset.aiCopy, copyBtn);
          return;
        }
        const approveAllBtn = e.target.closest('[data-ai-approve-all]');
        if (approveAllBtn) {
          handleBatchActionDecision(approveAllBtn.dataset.aiApproveAll, true);
          return;
        }
        const discardAllBtn = e.target.closest('[data-ai-discard-all]');
        if (discardAllBtn) {
          handleBatchActionDecision(discardAllBtn.dataset.aiDiscardAll, false);
          return;
        }
        const openSetupBtn = e.target.closest('[data-ai-open-setup]');
        if (openSetupBtn) {
          openSetupModal();
          return;
        }
        const confirmBtn = e.target.closest('[data-ai-confirm]');
        if (confirmBtn) {
          handleActionDecision(confirmBtn.dataset.aiConfirm, true);
          return;
        }
        const discardBtn = e.target.closest('[data-ai-discard]');
        if (discardBtn) {
          handleActionDecision(discardBtn.dataset.aiDiscard, false);
          return;
        }
        const editBtn = e.target.closest('[data-ai-edit]');
        if (editBtn) {
          handleEditPendingAction(editBtn.dataset.aiEdit);
          return;
        }
        const editCard = e.target.closest('[data-ai-edit-card]');
        if (editCard && !e.target.closest('button, a')) {
          handleEditPendingAction(editCard.dataset.aiEditCard);
        }
      });
    }

    $('btn-ai-new-chat')?.addEventListener('click', startNewConversation);
    $('btn-ai-open-history')?.addEventListener('click', openHistoryModal);
    $('btn-ai-open-setup-empty')?.addEventListener('click', openSetupModal);
    $('btn-ai-open-setup-top')?.addEventListener('click', openSetupModal);

    $('ai-history-list')?.addEventListener('click', async (e) => {
      const delBtn = e.target.closest('[data-ai-del-chat]');
      if (delBtn) {
        const id = delBtn.dataset.aiDelChat;
        if (currentConv && currentConv.id === id) {
          convSessionSeq += 1;
          abortActiveTurn();
          currentConv = null;
        }
        await aiStore.deleteConversation(id);
        if ($('modal-ai-history')?.classList.contains('is-open')) {
          await openHistoryModal();
        }
        renderChatView();
        return;
      }
      const openBtn = e.target.closest('[data-ai-open-chat]');
      if (openBtn) {
        convSessionSeq += 1;
        const mySeq = convSessionSeq;
        abortActiveTurn();
        const conv = await aiStore.getConversation(openBtn.dataset.aiOpenChat, getVaultKeyForStore());
        if (mySeq !== convSessionSeq) return;
        if (conv) {
          currentConv = conv;
          host?.closeModal('modal-ai-history');
          renderChatView();
        }
      }
    });

    $('btn-ai-clear-history')?.addEventListener('click', () => {
      host?.openConfirm({
        title: 'Borrar historial de chats',
        message: 'Se eliminarán todas las conversaciones guardadas con el Asistente IA de este dispositivo.',
        confirmText: 'Borrar historial',
        danger: true,
        onConfirm: async () => {
          abortActiveTurn();
          await aiStore.clearAll();
          currentConv = null;
          host?.closeModal('modal-ai-history');
          renderChatView();
          host?.showToast('Historial de chats eliminado.', 'info');
        }
      });
    });

    // Modal Configuración IA: enlaces para Clave 1 y Clave 2
    const bindKeySlotEvents = (keyIndex) => {
      const refs = getKeyDomRefs(keyIndex);
      refs.keyInput?.addEventListener('input', (e) => {
        if (!refs.provSelect) return;
        abortTestForSlot(keyIndex);
        const rawKey = String(e.target.value || '').trim();
        const prevProv = refs.provSelect.value;
        const detected = detectProviderFromKey(rawKey, prevProv);
        const verified = verifiedKeyBySlot[keyIndex];

        if (!rawKey) {
          populateModelSelectsForKey(keyIndex, detected, [], '', '');
          if (refs.statusEl) {
            refs.statusEl.textContent = keyIndex === 2
              ? 'Pega tu segunda clave API y pulsa «Probar y cargar modelos».'
              : 'Pega tu clave API y pulsa «Probar y cargar modelos».';
          }
          return;
        }

        if (detected !== prevProv) {
          refs.provSelect.value = detected;
          if (keyIndex === 1) updatePrivacyNoticeForProvider(detected);
          populateModelSelectsForKey(keyIndex, detected, [], '', '');
          if (refs.statusEl) {
            refs.statusEl.textContent = `Proveedor detectado: ${getProviderMeta(detected).label}. Pulsa «Probar y cargar modelos» o «Guardar».`;
          }
          return;
        }

        if (rawKey === verified.key && detected === verified.provider) {
          if (!refs.selPrimary?.value) {
            const st = getAiSettings();
            const savedPrimary = keyIndex === 2 ? st.model2 : st.model;
            const savedFallback = keyIndex === 2 ? st.fallbackModel2 : st.fallbackModel;
            const cache = cachedModelsByKey[keyIndex];
            const cachedList = (cache.provider === detected && cache.key === rawKey) ? cache.models : [];
            populateModelSelectsForKey(keyIndex, detected, cachedList, savedPrimary, savedFallback);
          } else {
            renderPriorityList();
          }
          return;
        }

        // Clave nueva o editada para el mismo proveedor: invalidar modelos anteriores para forzar verificación
        populateModelSelectsForKey(keyIndex, detected, [], '', '');
        if (refs.statusEl) {
          refs.statusEl.textContent = 'Clave modificada · Pulsa «Probar y cargar modelos» o «Guardar» para verificarla.';
        }
      });

      refs.provSelect?.addEventListener('change', (e) => {
        abortTestForSlot(keyIndex);
        const nextProv = e.target.value;
        if (keyIndex === 1) updatePrivacyNoticeForProvider(nextProv);
        const curKey = String(refs.keyInput?.value || '').trim();
        const cache = cachedModelsByKey[keyIndex];
        const cachedForKey = (cache.provider === nextProv && cache.key === curKey && curKey) ? cache.models : [];
        populateModelSelectsForKey(keyIndex, nextProv, cachedForKey, '', '');
        if (refs.statusEl) {
          refs.statusEl.textContent = `Pulsa «Probar y cargar modelos» para cargar los modelos de ${getProviderMeta(nextProv).label}.`;
        }
      });

      refs.selPrimary?.addEventListener('change', renderPriorityList);
      refs.selFallback?.addEventListener('change', renderPriorityList);

      refs.toggleBtn?.addEventListener('click', () => {
        if (!refs.keyInput || !refs.toggleBtn) return;
        const showing = refs.keyInput.type === 'text';
        refs.keyInput.type = showing ? 'password' : 'text';
        refs.toggleBtn.textContent = showing ? 'Mostrar' : 'Ocultar';
      });

      refs.testBtn?.addEventListener('click', () => handleTestApiKeyForSlot(keyIndex));
    };

    bindKeySlotEvents(1);
    bindKeySlotEvents(2);

    $('ai-toggle-dual-keys')?.addEventListener('change', syncDualKeysUi);
    $('ai-toggle-autofallback')?.addEventListener('change', renderPriorityList);

    // Lista ordenable 1 → 4: flechas 1-toque + arrastrar táctil/ratón (Pointer Events)
    const priorityListEl = $('ai-priority-list');
    if (priorityListEl) {
      priorityListEl.addEventListener('click', (e) => {
        const upBtn = e.target.closest('[data-priority-move-up]');
        if (upBtn) {
          movePrioritySlot(upBtn.dataset.priorityMoveUp, -1);
          return;
        }
        const downBtn = e.target.closest('[data-priority-move-down]');
        if (downBtn) {
          movePrioritySlot(downBtn.dataset.priorityMoveDown, 1);
        }
      });

      let dragState = null;
      priorityListEl.addEventListener('pointerdown', (e) => {
        const handle = e.target.closest('[data-priority-drag]');
        if (!handle) return;
        const row = handle.closest('.ai-priority-row');
        if (!row) return;
        e.preventDefault();
        try { priorityListEl.setPointerCapture?.(e.pointerId); } catch {}
        row.classList.add('is-dragging');
        dragState = {
          pointerId: e.pointerId,
          row,
          slot: row.dataset.prioritySlot
        };
      });

      priorityListEl.addEventListener('pointermove', (e) => {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        e.preventDefault();
        const rows = Array.from(priorityListEl.querySelectorAll('.ai-priority-row'));
        const currentIdx = rows.indexOf(dragState.row);
        if (currentIdx === -1) return;

        let targetIdx = currentIdx;
        for (let i = 0; i < rows.length; i++) {
          if (i === currentIdx) continue;
          const rect = rows[i].getBoundingClientRect();
          const midY = rect.top + rect.height / 2;
          if (i < currentIdx && e.clientY < midY) {
            targetIdx = i;
            break;
          }
          if (i > currentIdx && e.clientY > midY) {
            targetIdx = i;
          }
        }

        if (targetIdx !== currentIdx) {
          if (targetIdx < currentIdx) {
            priorityListEl.insertBefore(dragState.row, rows[targetIdx]);
          } else {
            priorityListEl.insertBefore(dragState.row, rows[targetIdx].nextSibling);
          }
          draftPriorityOrder = Array.from(priorityListEl.querySelectorAll('.ai-priority-row'))
            .map((el) => el.dataset.prioritySlot);
          syncPriorityRowMetadata(priorityListEl);
        }
      });

      const finishDrag = (e) => {
        if (!dragState || (e && e.pointerId !== dragState.pointerId)) return;
        dragState.row.classList.remove('is-dragging');
        try { priorityListEl.releasePointerCapture?.(dragState.pointerId); } catch {}
        dragState = null;
        renderPriorityList();
      };
      priorityListEl.addEventListener('pointerup', finishDrag);
      priorityListEl.addEventListener('pointercancel', finishDrag);
      priorityListEl.addEventListener('lostpointercapture', finishDrag);
    }

    $('btn-save-ai-setup')?.addEventListener('click', handleSaveSetup);
    $('form-ai-setup')?.addEventListener('submit', (e) => {
      e.preventDefault();
      handleSaveSetup();
    });
    $('btn-ai-disconnect')?.addEventListener('click', handleDisconnectAi);
  }

  function isBusy() {
    return Boolean(isSending || isApplyingAction || isSavingSetup);
  }

  MP.aiChat = {
    PROVIDERS,
    getProviderMeta,
    detectProviderFromKey,
    pickDefaultModels,
    buildProviderErrorPayload,
    buildExecutionChain,
    formatAccessedScopesLabel,
    getCleanHistoryMessages,
    isBusy,
    init,
    bindEvents,
    onViewActivated,
    renderChatView,
    openSetupModal,
    onSetupModalClosed,
    openHistoryModal,
    startNewConversation,
    abortActiveTurn,
    clearTransientSession,
    fetchAvailableModels,
    runAiTurn,
    // Alias retrocompatible para tests v50
    runGeminiTurn: (params) => runAiTurn({ ...params, settings: { ...params.settings, provider: params.settings?.provider || 'gemini' } }),
    formatAiTextToHtml
  };
})();
