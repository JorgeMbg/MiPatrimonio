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
      privacyNote: 'Al usar el nivel gratuito de Google AI Studio, Google puede usar los mensajes enviados para mejorar sus modelos (en API de pago no).'
    },
    anthropic: {
      id: 'anthropic',
      label: 'Anthropic Claude',
      shortLabel: 'Claude',
      protocol: 'anthropic',
      modelsUrl: 'https://api.anthropic.com/v1/models?limit=100',
      chatUrl: 'https://api.anthropic.com/v1/messages',
      privacyNote: 'Anthropic no entrena sus modelos con datos enviados por API comercial, aunque tus consultas pasan por sus servidores.'
    },
    openai: {
      id: 'openai',
      label: 'OpenAI (ChatGPT)',
      shortLabel: 'OpenAI',
      protocol: 'openai',
      modelsUrl: 'https://api.openai.com/v1/models',
      chatUrl: 'https://api.openai.com/v1/chat/completions',
      privacyNote: 'OpenAI no entrena sus modelos con datos de la API por defecto, aunque tus consultas pasan por sus servidores.'
    },
    openrouter: {
      id: 'openrouter',
      label: 'OpenRouter (Multi-modelo)',
      shortLabel: 'OpenRouter',
      protocol: 'openai',
      modelsUrl: 'https://openrouter.ai/api/v1/models',
      chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
      privacyNote: 'OpenRouter enruta tus consultas al proveedor del modelo elegido. Revisa la política de privacidad si usas modelos gratuitos (:free).'
    },
    deepseek: {
      id: 'deepseek',
      label: 'DeepSeek',
      shortLabel: 'DeepSeek',
      protocol: 'openai',
      modelsUrl: 'https://api.deepseek.com/models',
      chatUrl: 'https://api.deepseek.com/chat/completions',
      privacyNote: 'Tus consultas pasan por los servidores de DeepSeek. Con lectura bajo demanda nunca se envían notas ni referencias catastrales.'
    },
    xai: {
      id: 'xai',
      label: 'xAI (Grok)',
      shortLabel: 'Grok',
      protocol: 'openai',
      modelsUrl: 'https://api.x.ai/v1/models',
      chatUrl: 'https://api.x.ai/v1/chat/completions',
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
  const zeroQuotaModels = new Set();

  function classifyGeminiModelTier(id) {
    const lower = String(id || '').toLowerCase();
    if (lower.includes('flash-lite')) return 'free-high';
    if ((lower.includes('flash') || lower.includes('hydrogen')) && !/(pro|neon|carbon|ultra)/i.test(lower)) {
      return 'free-limited';
    }
    return 'paid';
  }

  function isZeroQuotaErrorMessage(msg) {
    const text = String(msg || '').toLowerCase();
    return /limit:\s*0\b/.test(text) || text.includes('quota exceeded for metric') && text.includes('limit: 0');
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
      hidePaidGeminiModels: raw.hidePaidGeminiModels !== false,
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
    return (Array.isArray(messages) ? messages : [])
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
      .slice(-MAX_HISTORY_TURNS);
  }

  function mapProviderError(err, providerId) {
    const meta = getProviderMeta(providerId);
    if (err?.name === 'AbortError') return 'Solicitud cancelada o tiempo de espera agotado.';
    const status = Number(err?.status || 0);
    if (status === 400 || status === 401 || status === 403) {
      return `Tu clave API de ${meta.label} no es válida o no tiene permisos. Revísala en Ajustes → Asistente IA.`;
    }
    if (status === 404) {
      return `El modelo seleccionado no está disponible en ${meta.label}. Abre Ajustes → Asistente IA y pulsa «Probar y cargar modelos».`;
    }
    if (status === 429) {
      return `Has alcanzado el límite de peticiones de ${meta.label}. Prueba de nuevo en unos segundos o configura un modelo de respaldo en Ajustes.`;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'No hay conexión a internet. El Asistente IA requiere conexión.';
    }
    return `No se pudo contactar con ${meta.label} (${err?.message || 'error de red'}).`;
  }

  async function invokeWith429Fallback(callFn, primaryModel, fallbackModel, canFallback) {
    try {
      const data = await callFn(primaryModel);
      return { data, modelUsed: primaryModel };
    } catch (err) {
      if (err?.status === 429 && canFallback && fallbackModel && fallbackModel !== primaryModel) {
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
        const msg = data?.error?.message || `Error HTTP ${resp.status}`;
        if (resp.status === 429 && isZeroQuotaErrorMessage(msg)) {
          zeroQuotaModels.add(modelId);
        }
        const err = new Error(msg);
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
        .join('\n')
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
        const msg = data?.error?.message || `Error HTTP ${resp.status}`;
        if (resp.status === 429 && isZeroQuotaErrorMessage(msg)) {
          zeroQuotaModels.add(modelId);
        }
        const err = new Error(msg);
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
        .join('\n')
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
        const msg = data?.error?.message || `Error HTTP ${resp.status}`;
        if (resp.status === 429 && isZeroQuotaErrorMessage(msg)) {
          zeroQuotaModels.add(modelId);
        }
        const err = new Error(msg);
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

  async function verifySelectedModel(providerId, apiKey, modelId, externalSignal = null) {
    const cleanKey = String(apiKey || '').trim();
    const cleanModel = String(modelId || '').trim();
    const meta = getProviderMeta(providerId);
    if (!cleanKey) {
      return { ok: false, status: 0, message: 'Introduce primero tu clave API.' };
    }
    if (!cleanModel) {
      return { ok: false, status: 0, message: 'Selecciona primero un modelo.' };
    }

    try {
      let resp;
      if (meta.protocol === 'gemini') {
        resp = await fetchWithSignal(
          `${PROVIDERS.gemini.chatBaseUrl}/models/${encodeURIComponent(cleanModel)}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cleanKey },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: 'ok' }] }],
              generationConfig: { maxOutputTokens: 1 }
            })
          },
          15000,
          externalSignal
        );
      } else if (meta.protocol === 'anthropic') {
        resp = await fetchWithSignal(
          PROVIDERS.anthropic.chatUrl,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...buildAuthHeaders('anthropic', cleanKey) },
            body: JSON.stringify({
              model: cleanModel,
              max_tokens: 1,
              messages: [{ role: 'user', content: 'ok' }]
            })
          },
          15000,
          externalSignal
        );
      } else {
        const isOpenAiReasoning = meta.id === 'openai' && /^(o[1-9]|gpt-5)/i.test(cleanModel);
        const body = {
          model: cleanModel,
          messages: [{ role: 'user', content: 'ok' }]
        };
        if (isOpenAiReasoning) body.max_completion_tokens = 16;
        else body.max_tokens = 1;
        resp = await fetchWithSignal(
          meta.chatUrl,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...buildAuthHeaders(meta.id, cleanKey) },
            body: JSON.stringify(body)
          },
          15000,
          externalSignal
        );
      }

      const data = await resp.json().catch(() => ({}));
      if (resp.ok) {
        zeroQuotaModels.delete(cleanModel);
        return { ok: true, available: true, status: resp.status, message: `Modelo disponible en tu clave (${meta.shortLabel}) ✓` };
      }

      const errMsg = data?.error?.message || '';
      if (resp.status === 429) {
        if (isZeroQuotaErrorMessage(errMsg)) {
          zeroQuotaModels.add(cleanModel);
          return {
            ok: false,
            zeroQuota: true,
            status: 429,
            message: 'Sin cuota disponible (0/0) en tu clave actual. Elige un modelo Flash Lite o Flash.'
          };
        }
        return {
          ok: false,
          zeroQuota: false,
          status: 429,
          message: 'Cuota agotada o límite por minuto alcanzado (429). Prueba con otro modelo o espera unos segundos.'
        };
      }
      if (resp.status === 401 || resp.status === 403) {
        return { ok: false, status: resp.status, message: `Tu clave de ${meta.label} no tiene acceso a este modelo.` };
      }
      if (resp.status === 404) {
        return { ok: false, status: 404, message: `El modelo «${cleanModel}» no está disponible en tu cuenta.` };
      }
      return { ok: false, status: resp.status, message: errMsg || `Error HTTP ${resp.status} al comprobar el modelo.` };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { ok: false, status: 0, message: 'Tiempo de espera agotado al comprobar el modelo.' };
      }
      return { ok: false, status: 0, message: err?.message || 'Error de red al comprobar el modelo.' };
    }
  }

  // =========================================================================
  // Renderizado seguro (anti-XSS) y UI del chat
  // =========================================================================
  function formatAiTextToHtml(rawText) {
    const safe = utils.escapeHtml(String(rawText || ''));
    const lines = safe.split(/\r?\n/);
    const htmlBlocks = [];
    let inList = false;

    const formatInline = (line) => line
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    for (const line of lines) {
      const bulletMatch = line.match(/^\s*[-*•]\s+(.+)$/);
      if (bulletMatch) {
        if (!inList) {
          htmlBlocks.push('<ul>');
          inList = true;
        }
        htmlBlocks.push(`<li>${formatInline(bulletMatch[1])}</li>`);
      } else {
        if (inList) {
          htmlBlocks.push('</ul>');
          inList = false;
        }
        if (line.trim() === '') {
          htmlBlocks.push('<div class="ai-msg-spacer"></div>');
        } else {
          htmlBlocks.push(`<p>${formatInline(line)}</p>`);
        }
      }
    }
    if (inList) htmlBlocks.push('</ul>');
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
      snapshot: { badge: 'Snapshot', cls: 'is-snapshot', btn: 'Guardar foto' }
    }[action.type] || { badge: 'Acción', cls: 'is-create', btn: 'Confirmar' };

    const detailsRows = [];
    if (action.type === 'create' && action.payload?.item) {
      const it = action.payload.item;
      const catLabel = utils.CATEGORIES?.[it.category]?.label || it.category;
      detailsRows.push(`<div class="ai-action-meta">${utils.escapeHtml(catLabel)} · ${utils.escapeHtml(action.payload.effectiveTag || it.tag || 'Auto')}</div>`);
      detailsRows.push(`<div class="ai-action-amount tabular">${utils.escapeHtml(utils.formatCurrency(it.value))}</div>`);
    } else if (action.type === 'update' && action.diff) {
      Object.entries(action.diff).forEach(([field, change]) => {
        const labelMap = {
          value: 'Importe', name: 'Nombre', tag: 'Etiqueta', originalCost: 'Coste original',
          ticker: 'Ticker', shares: 'Unidades', unitPrice: 'Precio ud.', location: 'Ubicación',
          monthlyRent: 'Alquiler/mes', installmentAmount: 'Cuota', interestRate: 'TAE %',
          groupByTag: 'Agrupar', includeInPortfolio: 'En cartera'
        };
        const fmtVal = (v) => {
          if (field === 'value' || field === 'originalCost' || field === 'monthlyRent' || field === 'installmentAmount') {
            return utils.formatCurrency(v);
          }
          if (typeof v === 'boolean') return v ? 'Sí' : 'No';
          return String(v);
        };
        detailsRows.push(
          `<div class="ai-action-diff tabular"><span>${utils.escapeHtml(labelMap[field] || field)}:</span> ${utils.escapeHtml(fmtVal(change.from))} → <strong>${utils.escapeHtml(fmtVal(change.to))}</strong></div>`
        );
      });
    } else if (action.type === 'delete' && action.payload) {
      const catLabel = utils.CATEGORIES?.[action.payload.category]?.label || action.payload.category;
      detailsRows.push(`<div class="ai-action-meta">${utils.escapeHtml(catLabel)} · ${utils.escapeHtml(utils.formatCurrency(action.payload.value))}</div>`);
    } else if (action.type === 'snapshot' && action.payload) {
      detailsRows.push(`<div class="ai-action-meta">Patrimonio neto: <strong class="tabular">${utils.escapeHtml(utils.formatCurrency(action.payload.totalNet))}</strong></div>`);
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

    return `
      <div class="ai-action-card ${typeMeta.cls}" data-action-id="${utils.escapeHtml(action.id)}">
        <div class="ai-action-head">
          <span class="ai-action-badge">${utils.escapeHtml(typeMeta.badge)}</span>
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
          const actionsHtml = Array.isArray(msg.actions) && msg.actions.length > 0
            ? `<div class="ai-actions-stack">${msg.actions.map(buildActionCardHtml).join('')}</div>`
            : '';
          const privacyIcon = msg.privacyUsedData ? '👁' : '🔒';
          const privacyHtml = msg.privacyLabel
            ? `<div class="ai-privacy-pill ${msg.privacyUsedData ? 'is-read' : 'is-zero'}">${privacyIcon} ${utils.escapeHtml(msg.privacyLabel)}</div>`
            : '';
          bubble.innerHTML = `
            <div class="ai-msg-body">${formatAiTextToHtml(msg.text)}</div>
            ${actionsHtml}
            ${privacyHtml}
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

  async function handleSendPrompt(rawText) {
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
    const prevHistory = conv.messages.slice();
    if (conv.messages.length === 0) {
      conv.title = text.slice(0, 52);
    }
    conv.messages.push({
      id: utils.generateId('msg'),
      role: 'user',
      text,
      createdAt: Date.now()
    });

    const input = $('ai-input');
    if (input) {
      input.value = '';
      input.style.height = '';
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
        conv.messages.push({
          id: utils.generateId('msg'),
          role: 'assistant',
          text: mapProviderError(err, settings.provider),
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

  function findActionInCurrentConv(actionId) {
    if (!currentConv || !Array.isArray(currentConv.messages)) return null;
    for (const msg of currentConv.messages) {
      if (!Array.isArray(msg.actions)) continue;
      const found = msg.actions.find((a) => a.id === actionId);
      if (found) return found;
    }
    return null;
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

  function setVerifyStatus(message, tone = '') {
    const el = $('ai-verify-status');
    if (!el) return;
    el.textContent = message || '';
    el.classList.remove('is-ok', 'is-err', 'hidden');
    if (!message) {
      el.classList.add('hidden');
      return;
    }
    if (tone === 'ok') el.classList.add('is-ok');
    else if (tone === 'err') el.classList.add('is-err');
  }

  function updateProviderUiExtras(providerId) {
    const isGemini = providerId === 'gemini';
    $('ai-gemini-options-wrap')?.classList.toggle('hidden', !isGemini);
    updatePrivacyNoticeForProvider(providerId);
  }

  function formatModelOptionHtml(m, selected) {
    const zeroTag = zeroQuotaModels.has(m.id) ? ' [Sin cuota 0/0]' : '';
    const extraTag = m.tag ? ` (${m.tag})` : '';
    const baseLabel = m.displayName === m.id ? `${m.id}${extraTag}` : `${m.displayName} (${m.id})${extraTag}`;
    return `<option value="${utils.escapeHtml(m.id)}"${m.id === selected ? ' selected' : ''}>${utils.escapeHtml(baseLabel + zeroTag)}</option>`;
  }

  function populateModelSelects(providerId, models, selectedPrimary, selectedFallback, options = {}) {
    const selPrimary = $('ai-select-model');
    const selFallback = $('ai-select-fallback');
    const verifyBtn = $('btn-ai-verify-model');
    if (!selPrimary || !selFallback) return;

    const hidePaidGemini = providerId === 'gemini' && options.hidePaidGemini !== false;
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
      if (verifyBtn) verifyBtn.disabled = true;
      return;
    }

    selPrimary.disabled = false;
    selFallback.disabled = false;
    if (verifyBtn) verifyBtn.disabled = false;

    const buildSelectHtml = (selected) => {
      if (providerId !== 'gemini') {
        return list.map((m) => formatModelOptionHtml(m, selected)).join('');
      }
      const freeHigh = [];
      const freeLimited = [];
      const paid = [];
      list.forEach((m) => {
        const tier = classifyGeminiModelTier(m.id);
        if (tier === 'free-high') freeHigh.push(m);
        else if (tier === 'free-limited') freeLimited.push(m);
        else paid.push(m);
      });

      const showPaid = !hidePaidGemini || paid.some((m) => m.id === selected) || (freeHigh.length === 0 && freeLimited.length === 0);
      const groups = [];
      if (freeHigh.length > 0) {
        groups.push(`<optgroup label="★ Alta cuota gratis (Flash Lite)">${freeHigh.map((m) => formatModelOptionHtml(m, selected)).join('')}</optgroup>`);
      }
      if (freeLimited.length > 0) {
        groups.push(`<optgroup label="⚡ Cuota limitada gratis (Flash / Hydrogen)">${freeLimited.map((m) => formatModelOptionHtml(m, selected)).join('')}</optgroup>`);
      }
      if (showPaid && paid.length > 0) {
        groups.push(`<optgroup label="💎 Plan de pago (0/0 en capa gratuita)">${paid.map((m) => formatModelOptionHtml(m, selected)).join('')}</optgroup>`);
      }
      return groups.join('');
    };

    const visiblePool = (providerId === 'gemini' && hidePaidGemini)
      ? list.filter((m) => classifyGeminiModelTier(m.id) !== 'paid')
      : list;
    const defaults = pickDefaultModels(providerId, visiblePool.length > 0 ? visiblePool : list);
    selPrimary.innerHTML = buildSelectHtml(selectedPrimary || defaults.primary);
    selFallback.innerHTML = buildSelectHtml(selectedFallback || defaults.fallback);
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

    const hidePaidEl = $('ai-toggle-hide-paid');
    if (hidePaidEl) hidePaidEl.checked = settings.hidePaidGeminiModels;

    $('ai-toggle-autofallback').checked = settings.autoFallback;
    $('ai-toggle-allow-read').checked = settings.allowReadPortfolio;
    $('ai-toggle-allow-actions').checked = settings.allowActions;
    $('ai-toggle-anonymize').checked = settings.anonymizeNames;
    $('ai-test-status').textContent = settings.apiKey
      ? 'Pulsa «Probar y cargar modelos» para refrescar la lista de tu cuenta.'
      : 'Pega tu clave API y pulsa «Probar y cargar modelos».';
    setVerifyStatus('');
    $('ai-disconnect-wrap')?.classList.toggle('hidden', !settings.apiKey);

    updateProviderUiExtras(settings.provider);
    const modelsForProv = cachedModelsProvider === settings.provider ? cachedModels : [];
    populateModelSelects(settings.provider, modelsForProv, settings.model, settings.fallbackModel, {
      hidePaidGemini: settings.hidePaidGeminiModels
    });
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
    updateProviderUiExtras(detected);
    setVerifyStatus('');

    const hidePaidGemini = Boolean($('ai-toggle-hide-paid')?.checked);
    const meta = getProviderMeta(detected);
    if (testBtn) testBtn.disabled = true;
    if (statusEl) statusEl.textContent = `Conectando con ${meta.label}...`;
    try {
      const models = await fetchAvailableModels(detected, apiKey);
      if (models.length === 0) {
        populateModelSelects(detected, [], '', '', { hidePaidGemini });
        if (statusEl) statusEl.textContent = `Conexión correcta, pero no se detectaron modelos de texto en ${meta.label}.`;
        return [];
      }
      const visibleModels = (detected === 'gemini' && hidePaidGemini)
        ? models.filter((m) => classifyGeminiModelTier(m.id) !== 'paid')
        : models;
      const defaults = pickDefaultModels(detected, visibleModels.length > 0 ? visibleModels : models);
      const currentSettings = getAiSettings();
      const sameProv = currentSettings.provider === detected;
      const preferredPrimary = sameProv && models.some((m) => m.id === currentSettings.model)
        ? currentSettings.model
        : defaults.primary;
      const preferredFallback = sameProv && models.some((m) => m.id === currentSettings.fallbackModel)
        ? currentSettings.fallbackModel
        : defaults.fallback;
      populateModelSelects(detected, models, preferredPrimary, preferredFallback, { hidePaidGemini });
      if (statusEl) {
        const shownCount = (detected === 'gemini' && hidePaidGemini) ? visibleModels.length : models.length;
        statusEl.textContent = `Conexión correcta con ${meta.label} ✓ · ${shownCount} modelos mostrados.`;
      }
      return models;
    } catch (err) {
      populateModelSelects(detected, [], '', '', { hidePaidGemini });
      if (statusEl) statusEl.textContent = err?.message || 'Error al probar la conexión.';
      return null;
    } finally {
      if (testBtn) testBtn.disabled = false;
    }
  }

  async function handleVerifyModel() {
    const provSelect = $('ai-select-provider');
    const keyInput = $('ai-input-key');
    const modelSel = $('ai-select-model');
    const verifyBtn = $('btn-ai-verify-model');
    const apiKey = String(keyInput?.value || '').trim();
    const modelId = String(modelSel?.value || '').trim();
    const providerId = detectProviderFromKey(apiKey, provSelect?.value || 'gemini');

    if (!apiKey || !modelId) {
      setVerifyStatus('Prueba primero tu clave para elegir un modelo.', 'err');
      return;
    }
    if (verifyBtn) verifyBtn.disabled = true;
    setVerifyStatus(`Comprobando ${modelId}...`);
    try {
      const res = await verifySelectedModel(providerId, apiKey, modelId);
      setVerifyStatus(res.message, res.ok ? 'ok' : 'err');
      if (res.zeroQuota && cachedModelsProvider === providerId) {
        const fallbackId = String($('ai-select-fallback')?.value || '').trim();
        populateModelSelects(providerId, cachedModels, modelId, fallbackId, {
          hidePaidGemini: Boolean($('ai-toggle-hide-paid')?.checked)
        });
      }
    } finally {
      if (verifyBtn) verifyBtn.disabled = false;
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
    const hidePaidGeminiModels = $('ai-toggle-hide-paid') ? Boolean($('ai-toggle-hide-paid').checked) : true;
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
      hidePaidGeminiModels,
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
        const confirmBtn = e.target.closest('[data-ai-confirm]');
        if (confirmBtn) {
          handleActionDecision(confirmBtn.dataset.aiConfirm, true);
          return;
        }
        const discardBtn = e.target.closest('[data-ai-discard]');
        if (discardBtn) {
          handleActionDecision(discardBtn.dataset.aiDiscard, false);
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
        updateProviderUiExtras(detected);
        setVerifyStatus('');
        populateModelSelects(detected, [], '', '', {
          hidePaidGemini: Boolean($('ai-toggle-hide-paid')?.checked)
        });
      }
    });

    $('ai-select-provider')?.addEventListener('change', (e) => {
      const nextProv = e.target.value;
      updateProviderUiExtras(nextProv);
      setVerifyStatus('');
      const cachedForProv = cachedModelsProvider === nextProv ? cachedModels : [];
      populateModelSelects(nextProv, cachedForProv, '', '', {
        hidePaidGemini: Boolean($('ai-toggle-hide-paid')?.checked)
      });
      const statusEl = $('ai-test-status');
      if (statusEl) {
        statusEl.textContent = `Pulsa «Probar y cargar modelos» para cargar los modelos de ${getProviderMeta(nextProv).label}.`;
      }
    });

    $('ai-toggle-hide-paid')?.addEventListener('change', (e) => {
      const prov = $('ai-select-provider')?.value || 'gemini';
      if (prov !== 'gemini') return;
      const curPrimary = $('ai-select-model')?.value || '';
      const curFallback = $('ai-select-fallback')?.value || '';
      const modelsForProv = cachedModelsProvider === 'gemini' ? cachedModels : [];
      populateModelSelects('gemini', modelsForProv, curPrimary, curFallback, {
        hidePaidGemini: Boolean(e.target.checked)
      });
    });

    $('ai-select-model')?.addEventListener('change', () => setVerifyStatus(''));
    $('btn-ai-verify-model')?.addEventListener('click', handleVerifyModel);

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
    classifyGeminiModelTier,
    verifySelectedModel,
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
