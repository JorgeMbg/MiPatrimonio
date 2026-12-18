(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});
  const { utils, aiTools, aiStore } = MP;

  const REQUEST_TIMEOUT_MS = 40000;
  const MAX_TOOL_ROUNDS = 5;
  const MAX_HISTORY_TURNS = 16;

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
  let isSending = false;
  let activeAbortController = null;
  let cachedModels = [];
  let cachedModelsProvider = '';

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
    if (key.startsWith('sk-')) {
      return currentProvider === 'deepseek' ? 'deepseek' : 'openai';
    }
    return currentProvider && PROVIDERS[currentProvider] ? currentProvider : 'gemini';
  }

  function getAiSettings() {
    const st = host?.getState ? host.getState() : null;
    const raw = st?.settings?.ai || {};
    const provider = PROVIDERS[raw.provider] ? raw.provider : 'gemini';
    return {
      enabled: Boolean(raw.enabled),
      provider,
      apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
      model: typeof raw.model === 'string' ? raw.model.trim() : '',
      fallbackModel: typeof raw.fallbackModel === 'string' ? raw.fallbackModel.trim() : '',
      autoFallback: raw.autoFallback !== false,
      allowReadPortfolio: raw.allowReadPortfolio !== false,
      allowActions: raw.allowActions !== false,
      anonymizeNames: Boolean(raw.anonymizeNames)
    };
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
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExtAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', onExtAbort, { once: true });
    }
    try {
      return await fetch(url, { ...options, signal: controller.signal });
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
      const fallback = (lite[0] && lite[0].id !== primary) ? lite[0].id : (lite[1]?.id || primary);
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

  async function fetchAvailableModels(providerId, apiKey, externalSignal = null) {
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
        if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
          throw new Error(`Clave API no válida o sin permisos en ${meta.label}.`);
        }
        throw new Error(`Error al conectar con ${meta.label} (HTTP ${resp.status}).`);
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

      cachedModels = filtered;
      cachedModelsProvider = meta.id;
      return filtered;
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw new Error(`Tiempo de espera agotado al conectar con ${meta.label}.`);
      }
      throw err;
    }
  }

  // =========================================================================
  // Adaptadores de llamada con herramientas (Gemini, Anthropic, OpenAI-compat)
  // =========================================================================
  function getCleanHistoryMessages(messages) {
    const statusLabels = {
      confirmed: 'Confirmada',
      discarded: 'Descartada',
      pending: 'Pendiente'
    };
    return (Array.isArray(messages) ? messages : [])
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
      .slice(-MAX_HISTORY_TURNS)
      .map((m) => {
        let text = m.text;
        if (m.role === 'assistant' && Array.isArray(m.actions) && m.actions.length > 0) {
          const parts = m.actions
            .filter((a) => a && typeof a.summary === 'string' && a.summary.trim())
            .map((a) => `"${a.summary.trim()}" → ${statusLabels[a.status] || 'Pendiente'}`);
          if (parts.length > 0) {
            text = `${text}\n[Estado de propuestas: ${parts.join(' | ')}]`;
          }
        }
        return { role: m.role, text };
      });
  }

  function buildProviderErrorPayload(err, providerId) {
    const meta = getProviderMeta(providerId);
    if (err?.name === 'AbortError') {
      return { text: 'Solicitud cancelada o tiempo de espera agotado.', limitsUrl: '', limitsLabel: '', showConfigBtn: false, canRetry: true };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { text: 'No hay conexión a internet. El Asistente IA requiere conexión.', limitsUrl: '', limitsLabel: '', showConfigBtn: false, canRetry: true };
    }

    const status = Number(err?.status || 0);
    const rawMsg = String(err?.message || '');

    if (status === 401 || (status === 400 && /api[_ ]?key|invalid.*key|auth/i.test(rawMsg))) {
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
      ...getCleanHistoryMessages(historyMessages).map((m) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.text }]
      })),
      { role: 'user', parts: [{ text: userText }] }
    ];

    const accessedScopes = [];
    const proposals = [];
    let finalText = '';

    const callOne = async (modelId) => {
      const body = {
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: turnContents,
        generationConfig: { temperature: 0.25, maxOutputTokens: 1200 }
      };
      if (toolDeclarations.length > 0) {
        body.tools = [{ functionDeclarations: toolDeclarations }];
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
      const { data, modelUsed } = await invokeWith429Fallback(callOne, activeModel, fallbackModel, canFallback);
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
      ...getCleanHistoryMessages(historyMessages).map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.text
      })),
      { role: 'user', content: userText }
    ];

    const accessedScopes = [];
    const proposals = [];
    let finalText = '';

    const callOne = async (modelId) => {
      const body = {
        model: modelId,
        max_tokens: 1400,
        system: systemInstruction,
        messages
      };
      if (tools.length > 0) body.tools = tools;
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
      const { data, modelUsed } = await invokeWith429Fallback(callOne, activeModel, fallbackModel, canFallback);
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
      ...getCleanHistoryMessages(historyMessages).map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.text
      })),
      { role: 'user', content: userText }
    ];

    const accessedScopes = [];
    const proposals = [];
    let finalText = '';

    const callOne = async (modelId) => {
      const isOpenAiReasoning = meta.id === 'openai' && /^(o[1-9]|gpt-5)/i.test(modelId);
      const body = {
        model: modelId,
        messages
      };
      if (!isOpenAiReasoning) {
        body.temperature = 0.25;
        body.max_tokens = 1400;
      } else {
        body.max_completion_tokens = 1600;
      }
      if (tools.length > 0) {
        body.tools = tools;
        body.tool_choice = 'auto';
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
      const { data, modelUsed } = await invokeWith429Fallback(callOne, activeModel, fallbackModel, canFallback);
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
        try {
          parsedArgs = tc?.function?.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          parsedArgs = {};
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
    const privacyLabel = privacyUsedData
      ? `Consultó: ${accessedScopes.join(' · ')}`
      : 'Sin consultar tus datos';

    return {
      text,
      actions: proposals,
      privacyUsedData,
      privacyLabel,
      modelUsed: activeModel
    };
  }

  async function runAiTurn(params) {
    const providerId = params.settings?.provider || 'gemini';
    if (!params.settings?.model) {
      throw new Error('No hay ningún modelo seleccionado. Abre Ajustes → Asistente IA y pulsa «Probar y cargar modelos».');
    }
    const meta = getProviderMeta(providerId);
    if (meta.protocol === 'anthropic') return runAnthropicProtocol(params);
    if (meta.protocol === 'openai') return runOpenAiCompatibleProtocol(params);
    return runGeminiProtocol(params);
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

  async function persistCurrentConversation() {
    if (isDemo() || !currentConv || currentConv.messages.length === 0) return;
    currentConv.updatedAt = Date.now();
    await aiStore.saveConversation(currentConv, getVaultKeyForStore());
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
      tag: { badge: 'Etiqueta', cls: action.payload?.accion === 'eliminar' ? 'is-delete' : 'is-create', btn: action.payload?.accion === 'eliminar' ? 'Eliminar' : 'Crear etiqueta' }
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
    }

    let footerHtml = '';
    if (action.status === 'confirmed') {
      footerHtml = `<div class="ai-action-status is-confirmed">Aplicado ✓</div>`;
    } else if (action.status === 'discarded') {
      footerHtml = `<div class="ai-action-status is-discarded">Descartado</div>`;
    } else {
      footerHtml = `
        <div class="ai-action-btns">
          <button type="button" class="ai-action-btn is-secondary" data-ai-discard="${utils.escapeHtml(action.id)}">Descartar</button>
          <button type="button" class="ai-action-btn ${action.type === 'delete' ? 'is-danger' : 'is-primary'}" data-ai-confirm="${utils.escapeHtml(action.id)}">${utils.escapeHtml(typeMeta.btn)}</button>
        </div>
      `;
    }

    const isEditable = action.status === 'pending' && (action.type === 'create' || action.type === 'update');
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

    const isConfigured = Boolean(settings.apiKey && settings.model);
    setupEmpty.classList.toggle('hidden', isConfigured);
    chatShell.classList.toggle('hidden', !isConfigured);
    if (demoNote) demoNote.classList.toggle('hidden', !isDemo());

    if (modelPill) {
      const provMeta = getProviderMeta(settings.provider);
      modelPill.textContent = settings.model ? `${provMeta.shortLabel} · ${settings.model}` : 'Sin modelo';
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
          const copyHtml = msg.text && !msg.isError
            ? `<button type="button" class="ai-copy-btn" data-ai-copy="${utils.escapeHtml(msg.id)}" title="Copiar respuesta">Copiar</button>`
            : '';
          const footerHtml = (privacyHtml || copyHtml)
            ? `<div class="ai-msg-footer">${privacyHtml}${copyHtml}</div>`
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
    if (!settings.apiKey || !settings.model) {
      renderChatView();
      return;
    }
    if (!isDemo() && !loadedRealHistory) {
      loadedRealHistory = true;
      const list = await aiStore.listConversations(getVaultKeyForStore());
      if (list.length > 0) {
        const latest = await aiStore.getConversation(list[0].id, getVaultKeyForStore());
        if (latest) currentConv = latest;
      }
    }
    renderChatView();
  }

  function startNewConversation() {
    if (isSending && activeAbortController) {
      activeAbortController.abort();
    }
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
    if (!settings.apiKey || !settings.model) {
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
      conv.messages.push({
        id: utils.generateId('msg'),
        role: 'assistant',
        text: result.text,
        actions: result.actions,
        privacyUsedData: result.privacyUsedData,
        privacyLabel: result.privacyLabel,
        modelUsed: result.modelUsed,
        createdAt: Date.now()
      });
      await persistCurrentConversation();
    } catch (err) {
      if (err?.name !== 'AbortError') {
        const errPayload = buildProviderErrorPayload(err, settings.provider);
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
      isSending = false;
      activeAbortController = null;
      renderChatView();
    }
  }

  async function handleRetryMessage(errorMsgId) {
    if (isSending || !currentConv || !Array.isArray(currentConv.messages)) return;
    const idx = currentConv.messages.findIndex((m) => m.id === errorMsgId);
    if (idx === -1) return;
    const errMsg = currentConv.messages[idx];
    const prompt = errMsg?.retryPrompt;
    if (!prompt) return;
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
    if (!currentConv || !Array.isArray(currentConv.messages)) return;
    const msg = currentConv.messages.find((m) => m.id === msgId);
    if (!msg || !Array.isArray(msg.actions)) return;
    const pending = msg.actions.filter((a) => a.status === 'pending');
    if (pending.length === 0) return;

    if (!confirm) {
      pending.forEach((a) => { a.status = 'discarded'; });
      await persistCurrentConversation();
      renderChatView();
      return;
    }

    const res = host?.executeAiActionsBatch
      ? await host.executeAiActionsBatch(pending)
      : { ok: false, error: 'Operación en lote no disponible.' };

    if (res?.ok) {
      pending.forEach((a) => { a.status = 'confirmed'; });
      await persistCurrentConversation();
      renderChatView();
    } else if (res?.error) {
      host?.showToast(res.error, 'error');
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
    const action = findActionInCurrentConv(actionId);
    if (!action || action.status !== 'pending') return;
    if (action.type !== 'create' && action.type !== 'update') return;
    const draftItem = action.type === 'create' ? action.payload?.item : action.payload?.nextItem;
    if (!draftItem || !host?.openAiActionEditor) return;

    host.openAiActionEditor(draftItem, {
      title: 'Revisar',
      saveLabel: 'Guardar',
      onSaveDraft: async (editedItem) => {
        aiTools.rebuildActionFromEditedItem(host.getState(), action, editedItem);
        await persistCurrentConversation();
        renderChatView();
        host.showToast('Tarjeta actualizada. Pulsa Confirmar para guardarla.', 'info');
      },
      onSaveAndApply: async (editedItem) => {
        aiTools.rebuildActionFromEditedItem(host.getState(), action, editedItem);
        const res = await host.executeAiAction(action);
        if (res?.ok) {
          action.status = 'confirmed';
          await persistCurrentConversation();
          renderChatView();
        } else {
          await persistCurrentConversation();
          renderChatView();
          if (res?.error) host.showToast(res.error, 'error');
        }
      }
    });
  }

  async function handleActionDecision(actionId, confirm) {
    const action = findActionInCurrentConv(actionId);
    if (!action || action.status !== 'pending') return;

    if (!confirm) {
      action.status = 'discarded';
      await persistCurrentConversation();
      renderChatView();
      return;
    }

    const res = await host.executeAiAction(action);
    if (res?.ok) {
      action.status = 'confirmed';
      await persistCurrentConversation();
      renderChatView();
    } else if (res?.error) {
      host?.showToast(res.error, 'error');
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
  // Modal: Configuración Multi-Proveedor (sin modelos genéricos antes de conectar)
  // =========================================================================
  function updatePrivacyNoticeForProvider(providerId) {
    const el = $('ai-privacy-notice-text');
    if (!el) return;
    const meta = getProviderMeta(providerId);
    el.textContent = `Tu clave se guarda en este dispositivo (cifrada con AES-256 si activas bloqueo con PIN) y nunca entra en copias de seguridad. ${meta.privacyNote}`;
  }

  function populateModelSelects(providerId, models, selectedPrimary, selectedFallback) {
    const selPrimary = $('ai-select-model');
    const selFallback = $('ai-select-fallback');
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
      const emptyOpt = '<option value="">— Prueba tu clave para cargar modelos —</option>';
      selPrimary.innerHTML = emptyOpt;
      selFallback.innerHTML = emptyOpt;
      selPrimary.disabled = true;
      selFallback.disabled = true;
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
  }

  function openSetupModal() {
    if (host?.guardNotDemoMode && host.guardNotDemoMode()) return;
    const settings = getAiSettings();
    const provSelect = $('ai-select-provider');
    if (provSelect) provSelect.value = settings.provider;

    const keyInput = $('ai-input-key');
    if (keyInput) {
      keyInput.value = settings.apiKey;
      keyInput.type = 'password';
    }
    const toggleVis = $('btn-ai-toggle-key');
    if (toggleVis) toggleVis.textContent = 'Mostrar';

    $('ai-toggle-autofallback').checked = settings.autoFallback;
    $('ai-toggle-allow-read').checked = settings.allowReadPortfolio;
    $('ai-toggle-allow-actions').checked = settings.allowActions;
    $('ai-toggle-anonymize').checked = settings.anonymizeNames;
    $('ai-test-status').textContent = settings.apiKey
      ? 'Pulsa «Probar y cargar modelos» para refrescar la lista de tu cuenta.'
      : 'Pega tu clave API y pulsa «Probar y cargar modelos».';
    $('ai-disconnect-wrap')?.classList.toggle('hidden', !settings.apiKey);

    updatePrivacyNoticeForProvider(settings.provider);
    const modelsForProv = cachedModelsProvider === settings.provider ? cachedModels : [];
    populateModelSelects(settings.provider, modelsForProv, settings.model, settings.fallbackModel);
    host?.openModal('modal-ai-setup');
  }

  async function handleTestApiKey() {
    const provSelect = $('ai-select-provider');
    const keyInput = $('ai-input-key');
    const statusEl = $('ai-test-status');
    const testBtn = $('btn-ai-test-key');

    const apiKey = String(keyInput?.value || '').trim();
    if (!apiKey) {
      if (statusEl) statusEl.textContent = 'Introduce primero una clave API.';
      return null;
    }

    const detected = detectProviderFromKey(apiKey, provSelect?.value || 'gemini');
    if (provSelect) provSelect.value = detected;
    updatePrivacyNoticeForProvider(detected);

    const meta = getProviderMeta(detected);
    if (testBtn) testBtn.disabled = true;
    if (statusEl) statusEl.textContent = `Conectando con ${meta.label}...`;
    try {
      const models = await fetchAvailableModels(detected, apiKey);
      if (models.length === 0) {
        populateModelSelects(detected, [], '', '');
        if (statusEl) statusEl.textContent = `Conexión correcta, pero no se detectaron modelos de texto en ${meta.label}.`;
        return [];
      }
      const defaults = pickDefaultModels(detected, models);
      const currentSettings = getAiSettings();
      const sameProv = currentSettings.provider === detected;
      const preferredPrimary = sameProv && models.some((m) => m.id === currentSettings.model)
        ? currentSettings.model
        : defaults.primary;
      const preferredFallback = sameProv && models.some((m) => m.id === currentSettings.fallbackModel)
        ? currentSettings.fallbackModel
        : defaults.fallback;
      populateModelSelects(detected, models, preferredPrimary, preferredFallback);
      if (statusEl) {
        statusEl.textContent = `Conexión correcta con ${meta.label} ✓ · ${models.length} modelos cargados.`;
      }
      return models;
    } catch (err) {
      populateModelSelects(detected, [], '', '');
      if (statusEl) statusEl.textContent = err?.message || 'Error al probar la conexión.';
      return null;
    } finally {
      if (testBtn) testBtn.disabled = false;
    }
  }

  async function handleSaveSetup() {
    if (host?.guardNotDemoMode && host.guardNotDemoMode()) return;
    const provSelect = $('ai-select-provider');
    const apiKey = String($('ai-input-key')?.value || '').trim().slice(0, 200);
    let provider = detectProviderFromKey(apiKey, provSelect?.value || 'gemini');
    if (provSelect) provSelect.value = provider;

    let model = String($('ai-select-model')?.value || '').trim().slice(0, 120);
    let fallbackModel = String($('ai-select-fallback')?.value || '').trim().slice(0, 120);

    // Si pegó una clave pero no pulsó "Probar", probar automáticamente para cargar el modelo real
    if (apiKey && !model) {
      const loaded = await handleTestApiKey();
      if (!loaded || loaded.length === 0) return;
      model = String($('ai-select-model')?.value || '').trim().slice(0, 120);
      fallbackModel = String($('ai-select-fallback')?.value || '').trim().slice(0, 120);
    }

    const autoFallback = Boolean($('ai-toggle-autofallback')?.checked);
    const allowReadPortfolio = Boolean($('ai-toggle-allow-read')?.checked);
    const allowActions = Boolean($('ai-toggle-allow-actions')?.checked);
    const anonymizeNames = Boolean($('ai-toggle-anonymize')?.checked);

    const st = host.getState();
    const prevAi = JSON.parse(JSON.stringify(st.settings.ai || {}));
    st.settings.ai = {
      enabled: apiKey ? true : Boolean(st.settings.ai?.enabled),
      provider,
      apiKey,
      model: apiKey ? model : '',
      fallbackModel: apiKey ? fallbackModel : '',
      autoFallback,
      allowReadPortfolio,
      allowActions,
      anonymizeNames
    };

    if (!(await host.persistState())) {
      st.settings.ai = prevAi;
      return;
    }

    host.closeModal('modal-ai-setup');
    host.onAiSettingsChanged();
    renderChatView();
    const meta = getProviderMeta(provider);
    host.showToast(
      apiKey ? `Asistente IA conectado con ${meta.label}.` : 'Ajustes del Asistente IA guardados.',
      'success'
    );
  }

  async function handleDisconnectAi() {
    if (host?.guardNotDemoMode && host.guardNotDemoMode()) return;
    const st = host.getState();
    const prevAi = JSON.parse(JSON.stringify(st.settings.ai || {}));
    st.settings.ai = {
      ...prevAi,
      enabled: false,
      apiKey: '',
      model: '',
      fallbackModel: ''
    };
    if (!(await host.persistState())) {
      st.settings.ai = prevAi;
      return;
    }
    cachedModels = [];
    cachedModelsProvider = '';
    host.closeModal('modal-ai-setup');
    host.onAiSettingsChanged();
    host.showToast('Clave borrada y Asistente IA desactivado.', 'info');
  }

  function clearTransientSession({ resetHistoryFlag = true } = {}) {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    isSending = false;
    currentConv = null;
    if (resetHistoryFlag) loadedRealHistory = false;
    const msgsEl = $('ai-messages');
    if (msgsEl) msgsEl.innerHTML = '';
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
        await aiStore.deleteConversation(id);
        if (currentConv && currentConv.id === id) currentConv = null;
        await openHistoryModal();
        renderChatView();
        return;
      }
      const openBtn = e.target.closest('[data-ai-open-chat]');
      if (openBtn) {
        const conv = await aiStore.getConversation(openBtn.dataset.aiOpenChat, getVaultKeyForStore());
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
          await aiStore.clearAll();
          currentConv = null;
          host?.closeModal('modal-ai-history');
          renderChatView();
          host?.showToast('Historial de chats eliminado.', 'info');
        }
      });
    });

    // Modal Configuración IA: auto-detección de proveedor + reset de modelos al cambiar proveedor
    $('ai-input-key')?.addEventListener('input', (e) => {
      const provSelect = $('ai-select-provider');
      if (!provSelect) return;
      const prevProv = provSelect.value;
      const detected = detectProviderFromKey(e.target.value, prevProv);
      if (detected !== prevProv) {
        provSelect.value = detected;
        updatePrivacyNoticeForProvider(detected);
        populateModelSelects(detected, [], '', '');
      }
    });

    $('ai-select-provider')?.addEventListener('change', (e) => {
      const nextProv = e.target.value;
      updatePrivacyNoticeForProvider(nextProv);
      const cachedForProv = cachedModelsProvider === nextProv ? cachedModels : [];
      populateModelSelects(nextProv, cachedForProv, '', '');
      const statusEl = $('ai-test-status');
      if (statusEl) {
        statusEl.textContent = `Pulsa «Probar y cargar modelos» para cargar los modelos de ${getProviderMeta(nextProv).label}.`;
      }
    });

    $('btn-ai-toggle-key')?.addEventListener('click', () => {
      const keyInput = $('ai-input-key');
      const btn = $('btn-ai-toggle-key');
      if (!keyInput || !btn) return;
      const showing = keyInput.type === 'text';
      keyInput.type = showing ? 'password' : 'text';
      btn.textContent = showing ? 'Mostrar' : 'Ocultar';
    });
    $('btn-ai-test-key')?.addEventListener('click', handleTestApiKey);
    $('btn-save-ai-setup')?.addEventListener('click', handleSaveSetup);
    $('form-ai-setup')?.addEventListener('submit', (e) => {
      e.preventDefault();
      handleSaveSetup();
    });
    $('btn-ai-disconnect')?.addEventListener('click', handleDisconnectAi);
  }

  MP.aiChat = {
    PROVIDERS,
    getProviderMeta,
    detectProviderFromKey,
    buildProviderErrorPayload,
    getCleanHistoryMessages,
    init,
    bindEvents,
    onViewActivated,
    renderChatView,
    openSetupModal,
    openHistoryModal,
    startNewConversation,
    clearTransientSession,
    fetchAvailableModels,
    runAiTurn,
    // Alias retrocompatible para tests v50
    runGeminiTurn: (params) => runAiTurn({ ...params, settings: { ...params.settings, provider: params.settings?.provider || 'gemini' } }),
    formatAiTextToHtml
  };
})();
