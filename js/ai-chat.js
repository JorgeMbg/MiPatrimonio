(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});
  const { utils, aiTools, aiStore } = MP;

  const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
  const REQUEST_TIMEOUT_MS = 35000;
  const MAX_TOOL_ROUNDS = 5;
  const MAX_HISTORY_TURNS = 16;

  const DEFAULT_MODEL_CANDIDATES = [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash'
  ];

  const EXCLUDED_MODEL_PATTERNS = [
    /tts/i,
    /live/i,
    /image/i,
    /audio/i,
    /embedding/i,
    /robotics/i,
    /computer-use/i,
    /transcribe/i,
    /translate/i,
    /banana/i,
    /lyria/i,
    /genie/i,
    /deep-research/i,
    /vision/i,
    /aqa/i,
    /bisociat/i,
    /gemini-1\.0/i,
    /gemini-1\.5/i
  ];

  const $ = (id) => document.getElementById(id);

  let host = null;
  let currentConv = null;
  let loadedRealHistory = false;
  let isSending = false;
  let activeAbortController = null;
  let cachedModels = [];

  function init(hostApi) {
    host = hostApi;
  }

  function getAiSettings() {
    const st = host?.getState ? host.getState() : null;
    const raw = st?.settings?.ai || {};
    return {
      enabled: Boolean(raw.enabled),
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
  // Descubrimiento y clasificación de modelos Gemini
  // =========================================================================
  function isSupportedTextModel(modelObj) {
    if (!modelObj || typeof modelObj.name !== 'string') return false;
    const methods = Array.isArray(modelObj.supportedGenerationMethods)
      ? modelObj.supportedGenerationMethods
      : [];
    if (!methods.includes('generateContent')) return false;
    const id = modelObj.name.replace(/^models\//, '');
    if (!/^gemini-/i.test(id)) return false;
    return !EXCLUDED_MODEL_PATTERNS.some((re) => re.test(id));
  }

  function scoreModelPriority(id) {
    const lower = id.toLowerCase();
    let score = 0;
    // Priorizar Flash Lite (500 RPD gratis) como recomendado por defecto
    if (lower.includes('flash-lite')) score += 500;
    else if (lower.includes('flash')) score += 300;
    else if (lower.includes('hydrogen')) score += 280;
    else score += 100;

    // Extraer versión numérica (ej. 3.5 > 3.1 > 2.5)
    const verMatch = lower.match(/gemini-(\d+(?:\.\d+)?)/);
    if (verMatch) {
      score += Math.round(parseFloat(verMatch[1]) * 20);
    }
    if (lower.includes('preview') || lower.includes('exp')) {
      score -= 3;
    }
    return score;
  }

  function pickDefaultModels(models) {
    if (!Array.isArray(models) || models.length === 0) {
      return {
        primary: DEFAULT_MODEL_CANDIDATES[0],
        fallback: DEFAULT_MODEL_CANDIDATES[1]
      };
    }
    const liteModels = models.filter((m) => m.id.toLowerCase().includes('flash-lite'));
    const primary = (liteModels[0] || models[0]).id;
    const fallback = (liteModels[0] && liteModels[0].id !== primary)
      ? liteModels[0].id
      : (liteModels[1]?.id || liteModels[0]?.id || primary);
    return { primary, fallback };
  }

  async function fetchAvailableModels(apiKey, externalSignal = null) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) {
      throw new Error('Introduce primero tu clave API de Google AI Studio.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const onExtAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', onExtAbort, { once: true });
    }

    try {
      const resp = await fetch(`${GEMINI_API_BASE}/models?pageSize=100`, {
        method: 'GET',
        headers: {
          'x-goog-api-key': cleanKey
        },
        signal: controller.signal
      });
      if (!resp.ok) {
        if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
          throw new Error('Clave API no válida o sin permisos en Google AI Studio.');
        }
        throw new Error(`Error al conectar con Google AI Studio (HTTP ${resp.status}).`);
      }
      const data = await resp.json();
      const rawModels = Array.isArray(data?.models) ? data.models : [];
      const filtered = rawModels
        .filter(isSupportedTextModel)
        .map((m) => {
          const id = m.name.replace(/^models\//, '');
          return {
            id,
            displayName: (typeof m.displayName === 'string' && m.displayName.trim()) ? m.displayName.trim() : id,
            isFlashLite: id.toLowerCase().includes('flash-lite')
          };
        })
        .sort((a, b) => scoreModelPriority(b.id) - scoreModelPriority(a.id));

      cachedModels = filtered;
      return filtered;
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw new Error('Tiempo de espera agotado al conectar con Google.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onExtAbort);
    }
  }

  // =========================================================================
  // Llamada REST a Gemini generateContent (x-goog-api-key + respaldo 429)
  // =========================================================================
  async function invokeGeminiApi({ apiKey, modelId, contents, systemInstruction, toolDeclarations, signal }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const onExtAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onExtAbort, { once: true });
    }

    const body = {
      systemInstruction: {
        parts: [{ text: systemInstruction }]
      },
      contents,
      generationConfig: {
        temperature: 0.25,
        maxOutputTokens: 1200
      }
    };
    if (Array.isArray(toolDeclarations) && toolDeclarations.length > 0) {
      body.tools = [{ functionDeclarations: toolDeclarations }];
    }

    try {
      const resp = await fetch(`${GEMINI_API_BASE}/models/${encodeURIComponent(modelId)}:generateContent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const err = new Error(data?.error?.message || `Error HTTP ${resp.status}`);
        err.status = resp.status;
        throw err;
      }
      return data;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExtAbort);
    }
  }

  function mapGeminiError(err) {
    if (err?.name === 'AbortError') return 'Solicitud cancelada o tiempo de espera agotado.';
    const status = Number(err?.status || 0);
    if (status === 400 || status === 401 || status === 403) {
      return 'Tu clave API de Gemini no es válida o no tiene permisos. Revísala en Ajustes → Asistente IA.';
    }
    if (status === 404) {
      return 'El modelo seleccionado no está disponible en tu cuenta. Abre Ajustes → Asistente IA y pulsa «Probar y cargar modelos».';
    }
    if (status === 429) {
      return 'Has alcanzado el límite de peticiones por minuto o diario de este modelo. Prueba de nuevo en unos segundos o cambia a Flash Lite en Ajustes.';
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'No hay conexión a internet. El Asistente IA con Gemini requiere conexión.';
    }
    return `No se pudo contactar con Gemini (${err?.message || 'error de red'}).`;
  }

  function buildHistoryContentsForGemini(messages) {
    const clean = (Array.isArray(messages) ? messages : [])
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
      .slice(-MAX_HISTORY_TURNS);

    return clean.map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }]
    }));
  }

  async function runGeminiTurn({ userText, historyMessages, state, settings, signal }) {
    const apiKey = settings.apiKey;
    const primaryModel = settings.model || DEFAULT_MODEL_CANDIDATES[0];
    const fallbackModel = settings.fallbackModel || DEFAULT_MODEL_CANDIDATES[0];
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
      ...buildHistoryContentsForGemini(historyMessages),
      { role: 'user', parts: [{ text: userText }] }
    ];

    const accessedScopes = [];
    const proposals = [];
    let finalText = '';

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      let data;
      try {
        data = await invokeGeminiApi({
          apiKey,
          modelId: activeModel,
          contents: turnContents,
          systemInstruction,
          toolDeclarations,
          signal
        });
      } catch (err) {
        if (err?.status === 429 && canFallback && activeModel !== fallbackModel) {
          activeModel = fallbackModel;
          data = await invokeGeminiApi({
            apiKey,
            modelId: activeModel,
            contents: turnContents,
            systemInstruction,
            toolDeclarations,
            signal
          });
        } else {
          throw err;
        }
      }

      const candidate = data?.candidates?.[0];
      const modelContent = candidate?.content;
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

      // Conservar verbatim modelContent (incluye thoughtSignature en Gemini 3/4)
      turnContents.push(modelContent);

      const fnResponseParts = fnCalls.map((part) => {
        const { name, args } = part.functionCall;
        const exec = aiTools.executeToolCall(name, args || {}, state, {
          allowReadPortfolio: settings.allowReadPortfolio,
          allowActions: settings.allowActions,
          anonymizeNames: settings.anonymizeNames
        });
        if (exec.accessedScope && !accessedScopes.includes(exec.accessedScope)) {
          accessedScopes.push(exec.accessedScope);
        }
        if (exec.proposal) {
          proposals.push(exec.proposal);
        }
        return {
          functionResponse: {
            name,
            response: { result: exec.response }
          }
        };
      });

      turnContents.push({
        role: 'user',
        parts: fnResponseParts
      });
    }

    if (!finalText) {
      if (proposals.length > 0) {
        finalText = 'He preparado el cambio solicitado. Revísalo abajo y pulsa **Confirmar** para aplicarlo.';
      } else {
        finalText = 'No recibí una respuesta de texto del modelo. Intenta reformular tu pregunta.';
      }
    }

    const privacyUsedData = accessedScopes.length > 0;
    const privacyLabel = privacyUsedData
      ? `Consultó: ${accessedScopes.join(' · ')}`
      : 'Sin consultar tus datos';

    return {
      text: finalText,
      actions: proposals,
      privacyUsedData,
      privacyLabel,
      modelUsed: activeModel
    };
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
          value: 'Importe',
          name: 'Nombre',
          tag: 'Etiqueta',
          originalCost: 'Coste original',
          ticker: 'Ticker',
          shares: 'Unidades',
          unitPrice: 'Precio ud.',
          location: 'Ubicación',
          monthlyRent: 'Alquiler/mes',
          installmentAmount: 'Cuota',
          interestRate: 'TAE %',
          groupByTag: 'Agrupar',
          includeInPortfolio: 'En cartera'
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

    const hasKey = Boolean(settings.apiKey);
    setupEmpty.classList.toggle('hidden', hasKey);
    chatShell.classList.toggle('hidden', !hasKey);
    if (demoNote) demoNote.classList.toggle('hidden', !isDemo());

    if (modelPill) {
      modelPill.textContent = settings.model || DEFAULT_MODEL_CANDIDATES[0];
    }

    if (!hasKey) return;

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
    if (!settings.apiKey) {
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
    if (!settings.apiKey) {
      host?.showToast('Configura primero tu clave de Google AI Studio en Ajustes.', 'info');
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
      const result = await runGeminiTurn({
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
          text: mapGeminiError(err),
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
  // Modal: Configuración de Gemini API y privacidad
  // =========================================================================
  function populateModelSelects(models, selectedPrimary, selectedFallback) {
    const selPrimary = $('ai-select-model');
    const selFallback = $('ai-select-fallback');
    if (!selPrimary || !selFallback) return;

    const list = Array.isArray(models) && models.length > 0
      ? models
      : DEFAULT_MODEL_CANDIDATES.map((id) => ({ id, displayName: id, isFlashLite: id.includes('flash-lite') }));

    const ensurePresent = (id) => {
      if (id && !list.some((m) => m.id === id)) {
        list.unshift({ id, displayName: id, isFlashLite: id.toLowerCase().includes('flash-lite') });
      }
    };
    ensurePresent(selectedPrimary);
    ensurePresent(selectedFallback);

    const buildOptions = (selected) => list.map((m) => {
      const tag = m.isFlashLite ? ' (500/día · Flash Lite)' : '';
      const label = m.displayName === m.id ? `${m.id}${tag}` : `${m.displayName} (${m.id})${tag}`;
      return `<option value="${utils.escapeHtml(m.id)}"${m.id === selected ? ' selected' : ''}>${utils.escapeHtml(label)}</option>`;
    }).join('');

    const defaults = pickDefaultModels(list);
    selPrimary.innerHTML = buildOptions(selectedPrimary || defaults.primary);
    selFallback.innerHTML = buildOptions(selectedFallback || defaults.fallback);
  }

  function openSetupModal() {
    if (host?.guardNotDemoMode && host.guardNotDemoMode()) return;
    const settings = getAiSettings();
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
      : 'Consigue tu clave gratuita en Google AI Studio y pégala arriba.';
    $('ai-disconnect-wrap')?.classList.toggle('hidden', !settings.apiKey);

    populateModelSelects(cachedModels, settings.model, settings.fallbackModel);
    host?.openModal('modal-ai-setup');
  }

  async function handleTestApiKey() {
    const keyInput = $('ai-input-key');
    const statusEl = $('ai-test-status');
    const testBtn = $('btn-ai-test-key');
    const apiKey = String(keyInput?.value || '').trim();
    if (!apiKey) {
      if (statusEl) statusEl.textContent = 'Introduce primero una clave API.';
      return;
    }

    if (testBtn) testBtn.disabled = true;
    if (statusEl) statusEl.textContent = 'Conectando con Google AI Studio...';
    try {
      const models = await fetchAvailableModels(apiKey);
      if (models.length === 0) {
        if (statusEl) statusEl.textContent = 'Conexión correcta, pero no se detectaron modelos Gemini de texto.';
        return;
      }
      const defaults = pickDefaultModels(models);
      const currentSettings = getAiSettings();
      const preferredPrimary = models.some((m) => m.id === currentSettings.model) ? currentSettings.model : defaults.primary;
      const preferredFallback = models.some((m) => m.id === currentSettings.fallbackModel) ? currentSettings.fallbackModel : defaults.fallback;
      populateModelSelects(models, preferredPrimary, preferredFallback);
      if (statusEl) {
        statusEl.textContent = `Conexión correcta ✓ · ${models.length} modelos disponibles (recomendado: ${defaults.primary}).`;
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = err?.message || 'Error al probar la conexión.';
    } finally {
      if (testBtn) testBtn.disabled = false;
    }
  }

  async function handleSaveSetup() {
    if (host?.guardNotDemoMode && host.guardNotDemoMode()) return;
    const apiKey = String($('ai-input-key')?.value || '').trim().slice(0, 120);
    const model = String($('ai-select-model')?.value || DEFAULT_MODEL_CANDIDATES[0]).trim().slice(0, 80);
    const fallbackModel = String($('ai-select-fallback')?.value || DEFAULT_MODEL_CANDIDATES[0]).trim().slice(0, 80);
    const autoFallback = Boolean($('ai-toggle-autofallback')?.checked);
    const allowReadPortfolio = Boolean($('ai-toggle-allow-read')?.checked);
    const allowActions = Boolean($('ai-toggle-allow-actions')?.checked);
    const anonymizeNames = Boolean($('ai-toggle-anonymize')?.checked);

    const st = host.getState();
    const prevAi = JSON.parse(JSON.stringify(st.settings.ai || {}));
    st.settings.ai = {
      enabled: apiKey ? true : Boolean(st.settings.ai?.enabled),
      apiKey,
      model,
      fallbackModel,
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
    host.showToast(apiKey ? 'Asistente IA configurado correctamente.' : 'Ajustes del Asistente IA guardados.', 'success');
  }

  async function handleDisconnectAi() {
    if (host?.guardNotDemoMode && host.guardNotDemoMode()) return;
    const st = host.getState();
    const prevAi = JSON.parse(JSON.stringify(st.settings.ai || {}));
    st.settings.ai = {
      ...prevAi,
      enabled: false,
      apiKey: ''
    };
    if (!(await host.persistState())) {
      st.settings.ai = prevAi;
      return;
    }
    cachedModels = [];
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
        input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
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
        if (currentConv && currentConv.id === id) {
          currentConv = null;
        }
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

    // Modal Configuración IA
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
    GEMINI_API_BASE,
    DEFAULT_MODEL_CANDIDATES,
    init,
    bindEvents,
    onViewActivated,
    renderChatView,
    openSetupModal,
    openHistoryModal,
    startNewConversation,
    clearTransientSession,
    fetchAvailableModels,
    runGeminiTurn,
    formatAiTextToHtml
  };
})();
