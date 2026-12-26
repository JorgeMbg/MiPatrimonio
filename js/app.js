(() => {
  const MP = window.MiPatrimonio;
  const { utils, logos, storage, auth, charts, lists, comparator, itemModal, subscriptions, lockUI, demo, aiStore, aiTools, aiChat } = MP;

  let state = storage.createDefaultState();
  let demoMode = false;
  let activeView = 'resumen';
  let activeFilter = 'all';
  let searchQuery = '';

  // Carpetas desplegadas en la sesión actual (claves: "catKey::groupKey")
  const expandedGroups = new Set();

  // Contexto de la carpeta abierta en #modal-folder
  let activeFolderEdit = null;
  let folderLogoPreviewTimer = null;

  const AUTO_LOCK_IDLE_MS = 180 * 1000;
  const SW_UPDATE_MIN_INTERVAL_MS = 30 * 60 * 1000;
  // Permite importar copias con sangría o cifradas (Base64) de un estado local válido de ~4 MB
  const MAX_IMPORT_FILE_BYTES = Math.round(7.5 * 1024 * 1024);

  let appHydrated = false;
  let hydrationSeq = 0;
  let storageSyncSeq = 0;
  let backgroundedAt = 0;
  let swRegistration = null;
  let lastSwUpdateCheckAt = 0;
  let pendingEncryptedImportText = null;
  let pendingCorruptRaw = null;
  let pendingSwReload = false;
  let confirmCallback = null;
  let exportInFlight = false;
  let exportOpSeq = 0;
  let importDecryptInFlight = false;
  let importDecryptSeq = 0;
  let savingSnapshot = false;
  let savingGoal = false;
  let savingFolder = false;
  let resettingCorrupt = false;
  let securityToggleBusy = false;

  let searchDebounceTimer = null;
  let userNameSaveTimer = null;
  let userNameDirty = false;

  // Control de vistas pendientes de renderizado (evita trabajo en vistas ocultas)
  const dirtyViews = {
    resumen: true,
    suscripciones: true,
    historico: true,
    ia: true,
    ajustes: true
  };

  let heroOutOfView = false;
  let headerScrollRaf = 0;
  let lastHeaderCompact = null;
  let cachedScrolledBox = null;

  const $ = (id) => document.getElementById(id);

  function yieldPaintFrame() {
    if (typeof window.requestAnimationFrame === 'function') {
      return new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
    }
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  function hasDemoUrlParam() {
    try {
      const params = new URLSearchParams(window.location.search || '');
      const val = (params.get('demo') || '').toLowerCase();
      return val === '1' || val === 'true';
    } catch {
      return false;
    }
  }

  function clearDemoUrlParam() {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('demo')) {
        url.searchParams.delete('demo');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {}
  }

  function syncDemoUI() {
    const banner = $('demo-banner');
    if (banner) banner.classList.toggle('hidden', !demoMode);
    const titleEl = $('demo-settings-title');
    const descEl = $('demo-settings-desc');
    if (titleEl) {
      titleEl.textContent = demoMode ? 'Salir del Modo Demo' : 'Modo Demo';
    }
    if (descEl) {
      descEl.textContent = demoMode
        ? 'Activo · Pulsa para volver a tus datos reales'
        : 'Explora un patrimonio de ejemplo sin tocar tus datos';
    }
  }

  function resetTransientUiState() {
    activeFilter = 'all';
    searchQuery = '';
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
    clearTimeout(userNameSaveTimer);
    userNameSaveTimer = null;
    userNameDirty = false;
    const searchEl = $('search-input');
    if (searchEl) searchEl.value = '';
    document.querySelectorAll('[data-filter]').forEach((c) => {
      c.classList.toggle('is-active', c.dataset.filter === 'all');
    });
    expandedGroups.clear();
    itemModal.invalidateTotalsCache();
    comparator.reset();
    if (subscriptions) subscriptions.resetUiState();
  }

  function applyActiveViewDom(viewName) {
    activeView = viewName;
    document.documentElement.classList.toggle('is-ia-view', viewName === 'ia');
    document.querySelectorAll('.view-panel').forEach((p) => {
      p.classList.toggle('is-active', p.dataset.view === viewName);
    });
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.nav === viewName);
    });
    const addBtn = $('btn-open-add');
    if (addBtn) {
      const isSubView = viewName === 'suscripciones';
      addBtn.title = isSubView ? 'Añadir suscripción' : 'Añadir nuevo';
      addBtn.setAttribute('aria-label', isSubView ? 'Añadir suscripción' : 'Añadir nuevo elemento');
    }
    if (viewName === 'ia') {
      window.scrollTo(0, 0);
    }
  }

  async function enterDemoMode({ silent = false } = {}) {
    if (!demo || typeof demo.createDemoState !== 'function') return;
    if (demoMode) return;
    const mySeq = ++hydrationSeq;
    await flushUserNameSave();
    if (mySeq !== hydrationSeq || demoMode) return;
    demoMode = true;
    appHydrated = true;
    resetTransientUiState();
    if (aiChat) aiChat.clearTransientSession({ resetHistoryFlag: false });
    state = demo.createDemoState(state.settings);
    logos.setExternalEnabled(state.settings.autoLogos !== false);
    applyTheme(state.settings.theme);
    syncDemoUI();
    syncAiNavVisibility();
    applyActiveViewDom('resumen');
    renderAll();
    window.scrollTo(0, 0);
    checkHeaderScroll();
    if (!silent) {
      showToast('Modo Demo activado. Tus datos reales están a salvo.', 'info');
    }
  }

  async function exitDemoMode() {
    if (!demoMode) return;
    hydrationSeq += 1;
    demoMode = false;
    appHydrated = false;
    state = storage.createDefaultState();
    clearDemoUrlParam();
    resetTransientUiState();
    if (aiChat) aiChat.clearTransientSession({ resetHistoryFlag: true });
    syncDemoUI();
    applyActiveViewDom('resumen');
    const hydratedOk = await hydrateAppFromStorage({ skipUrlDemo: true });
    if (!hydratedOk) return;
    window.scrollTo(0, 0);
    checkHeaderScroll();
    showToast('Has salido del Modo Demo.', 'success');
    checkPendingSwReload();
  }

  function guardNotDemoMode() {
    if (!demoMode) return false;
    showToast('Sal del Modo Demo para cambiar tus datos o ajustes de seguridad reales.', 'info');
    return true;
  }

  // =========================================================================
  // Inicialización y ciclo de vida
  // =========================================================================
  async function hydrateAppFromStorage({ skipUrlDemo = false } = {}) {
    const mySeq = ++hydrationSeq;
    const vaultKey = auth.isLockEnabled() ? auth.getVaultKey() : null;
    const loaded = await storage.loadStateAsync(vaultKey);
    if (mySeq !== hydrationSeq) return false;
    if (loaded.locked) {
      lockUI.openLockForUnlock();
      return false;
    }
    state = loaded.state;
    appHydrated = true;
    itemModal.invalidateTotalsCache();

    if (vaultKey && loaded.encrypted === false && !loaded.corrupted) {
      encryptCurrentState().catch(() => {});
    }

    if (!skipUrlDemo && !loaded.corrupted && !auth.isLockEnabled() && hasDemoUrlParam()) {
      await enterDemoMode({ silent: true });
      return true;
    }

    syncDemoUI();
    syncAiNavVisibility();
    logos.setExternalEnabled(state.settings.autoLogos !== false);
    applyTheme(state.settings.theme);
    renderAll();

    if (loaded.corrupted) {
      pendingCorruptRaw = loaded.corruptRaw || storage.getCorruptBackupRaw() || '';
      openModal('modal-corrupt-recovery');
      return false;
    }

    if (loaded.migratedFromV1) {
      showToast('Datos de MiPatrimonio V1 migrados automáticamente.', 'success');
    } else if (loaded.migrationSaveFailed) {
      showToast('Datos V1 cargados, pero el almacenamiento local está lleno.', 'error');
    }
    return true;
  }

  function setPrivacyCurtain(show) {
    if (!show) {
      document.documentElement.classList.remove('is-privacy-curtain');
      return;
    }
    if (
      state.settings.hideOnBackground !== false &&
      appHydrated &&
      !document.documentElement.classList.contains('is-app-locked')
    ) {
      document.documentElement.classList.add('is-privacy-curtain');
    }
  }

  function clearSensitiveDomAndMemory() {
    hydrationSeq += 1;
    itemModal.cleanup();
    if (subscriptions) subscriptions.clearDomForLock();
    lockUI.clearTimersAndState();
    if (aiChat) aiChat.clearTransientSession({ resetHistoryFlag: true });
    auth.clearVaultKey();
    comparator.reset();
    clearTimeout(folderLogoPreviewTimer);
    clearTimeout(searchDebounceTimer);
    clearTimeout(userNameSaveTimer);
    folderLogoPreviewTimer = null;
    searchDebounceTimer = null;
    userNameSaveTimer = null;
    userNameDirty = false;
    setPrivacyCurtain(false);
    demoMode = false;
    syncDemoUI();
    logos.setExternalEnabled(false);
    state = storage.createDefaultState();
    syncAiNavVisibility();
    appHydrated = false;
    dirtyViews.resumen = true;
    dirtyViews.suscripciones = true;
    dirtyViews.historico = true;
    dirtyViews.ia = true;
    dirtyViews.ajustes = true;
    expandedGroups.clear();
    activeFolderEdit = null;
    confirmCallback = null;
    searchQuery = '';
    pendingEncryptedImportText = null;
    pendingCorruptRaw = null;
    exportOpSeq += 1;
    importDecryptSeq += 1;

    document.querySelectorAll('.modal-overlay.is-open').forEach((m) => closeModal(m.id, { deferSwReload: true }));
    ['form-item', 'form-subscription', 'form-folder', 'form-goal', 'form-snapshot', 'form-export', 'form-import-password', 'form-ai-setup', 'form-ai-composer'].forEach((id) => {
      const form = $(id);
      if (form && typeof form.reset === 'function') form.reset();
    });
    const searchEl = $('search-input');
    if (searchEl) searchEl.value = '';
    const userNameEl = $('input-user-name');
    if (userNameEl) userNameEl.value = '';

    ['hero-net-worth', 'header-mini-balance', 'hero-total-assets', 'hero-total-liabilities'].forEach((id) => {
      const el = $(id);
      if (el) el.textContent = '0,00 €';
    });
    ['hero-delta-pill', 'distribution-receivable-pill', 'distribution-liability-pill', 'brand-greeting', 'goal-title-display', 'goal-target-display', 'goal-pct-display', 'goal-remaining-display', 'goal-settings-desc', 'snapshot-detail-title'].forEach((id) => {
      const el = $(id);
      if (el) el.textContent = '';
    });
    ['list-cuentas', 'list-inversiones', 'list-otros', 'list-vivienda', 'list-pasivos', 'summary-chart', 'history-chart', 'snapshot-list', 'snapshot-detail-body', 'compare-hero', 'compare-categories', 'compare-movers', 'item-logo-preview', 'folder-logo-preview', 'ai-history-list'].forEach((id) => {
      const el = $(id);
      if (el) el.innerHTML = '';
    });
  }

  function checkPendingSwReload() {
    if (!pendingSwReload) return;
    if (document.querySelector('.modal-overlay.is-open, .lock-gate.is-open')) return;
    if (demoMode || aiChat?.isBusy?.()) return;
    pendingSwReload = false;
    const wait = storage.waitForPendingSaves ? storage.waitForPendingSaves() : Promise.resolve();
    wait.finally(() => window.location.reload());
  }

  document.addEventListener('DOMContentLoaded', () => {
    itemModal.init({
      getState: () => state,
      persistState,
      renderAll,
      openModal,
      closeModal,
      openConfirm,
      showToast,
      checkPendingSwReload
    });

    if (subscriptions) {
      subscriptions.init({
        getState: () => state,
        persistState,
        renderAll,
        openModal,
        closeModal,
        openConfirm,
        showToast,
        checkPendingSwReload,
        toggleDiscreetMode: () => setDiscreetMode(!state.settings.discreetMode)
      });
    }

    lockUI.init({
      onUnlocked: () => {
        if (!appHydrated) hydrateAppFromStorage();
      },
      onClosedWhileHydrated: () => {
        if (appHydrated) {
          if (activeView === 'ajustes') renderSettingsView();
          else dirtyViews.ajustes = true;
        }
      },
      encryptCurrentState,
      decryptAndDisableLock,
      setPrivacyCurtain,
      showToast,
      checkPendingSwReload
    });

    if (aiChat) {
      aiChat.init({
        getState: () => state,
        isDemoMode: () => demoMode,
        isLockEnabled: () => auth.isLockEnabled(),
        getVaultKey: () => (auth.isLockEnabled() ? auth.getVaultKey() : null),
        guardNotDemoMode,
        persistState,
        executeAiAction,
        executeAiActionsBatch,
        openAiActionEditor: (draftItem, opts) => itemModal.openDraftItemModal(draftItem, opts),
        openAiSubActionEditor: (draftSub, opts) => subscriptions?.openDraftModal?.(draftSub, opts),
        onAiSettingsChanged: () => {
          syncAiNavVisibility();
          renderSettingsView();
        },
        openModal,
        closeModal,
        openConfirm,
        showToast,
        checkPendingSwReload
      });
    }

    bindEvents();
    initHeaderScrollObserver();
    updateNetworkStatus();

    if (auth.isLockEnabled()) {
      // No cargar ni renderizar datos financieros hasta completar el desbloqueo
      lockUI.openLockForUnlock();
    } else {
      document.documentElement.classList.remove('is-app-locked');
      hydrateAppFromStorage();
    }

    registerServiceWorker();
    requestPersistentStorage();
  });

  function requestPersistentStorage() {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().catch(() => {});
    }
  }

  function maybeCheckSwUpdate() {
    if (!swRegistration || !navigator.onLine) return;
    const now = Date.now();
    if (now - lastSwUpdateCheckAt < SW_UPDATE_MIN_INTERVAL_MS) return;
    lastSwUpdateCheckAt = now;
    swRegistration.update().catch(() => {});
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      let reloading = false;
      let hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) {
          hadController = true;
          return;
        }
        if (reloading) return;
        const isInitialUnlockGate = !appHydrated && lockUI.isOpen() && lockUI.getLockMode?.() === 'unlock';
        if (isInitialUnlockGate) {
          reloading = true;
          window.location.reload();
          return;
        }
        const anyBlockingOverlay = Boolean(document.querySelector('.modal-overlay.is-open, .lock-gate.is-open'));
        const isAiBusy = Boolean(aiChat?.isBusy?.());
        if (anyBlockingOverlay || demoMode || isAiBusy) {
          pendingSwReload = true;
          showToast('Nueva versión lista: se actualizará al cerrar el panel actual.', 'info');
          return;
        }
        reloading = true;
        const wait = storage.waitForPendingSaves ? storage.waitForPendingSaves() : Promise.resolve();
        wait.finally(() => window.location.reload());
      });
      navigator.serviceWorker.register('./sw.js')
        .then((reg) => {
          swRegistration = reg;
          lastSwUpdateCheckAt = Date.now();
          return reg.update().catch(() => {});
        })
        .catch((err) => {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('[MiPatrimonio] Service Worker no registrado:', err?.name || 'Error');
          }
        });
    }
  }

  // =========================================================================
  // Toast & Modales Genéricos
  // =========================================================================
  const MAX_VISIBLE_TOASTS = 3;

  function showToast(message, type = 'info') {
    const container = $('toast-container');
    if (!container) return;
    while (container.children.length >= MAX_VISIBLE_TOASTS) {
      container.firstElementChild.remove();
    }
    const toast = document.createElement('div');
    toast.className = `toast ${type === 'success' ? 'is-success' : type === 'error' ? 'is-error' : ''}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 3000);
  }

  function showSaveErrorToast() {
    const reason = storage.getLastSaveError ? storage.getLastSaveError() : 'unknown';
    if (reason === 'quota') {
      showToast('No se pudieron guardar los cambios: almacenamiento local lleno. Exporta una copia o borra snapshots antiguos.', 'error');
    } else if (reason === 'security') {
      showToast('No se pudieron guardar los cambios: el navegador restringe el almacenamiento local (modo privado).', 'error');
    } else {
      showToast('No se pudieron guardar los cambios: almacenamiento lleno o restringido.', 'error');
    }
  }

  async function persistState() {
    if (demoMode) return true;
    if (!appHydrated) return false;
    const lockEnabled = auth.isLockEnabled();
    const vaultKey = lockEnabled ? auth.getVaultKey() : null;
    if (lockEnabled && !vaultKey) {
      showToast('Sesión bloqueada: desbloquea la app para guardar cambios.', 'error');
      return false;
    }
    const ok = await storage.saveStateAsync(state, vaultKey, {
      shouldAbort: () => demoMode || !appHydrated || (auth.isLockEnabled() && !auth.hasVaultKey())
    });
    if (!ok && storage.getLastSaveError?.() !== 'aborted') {
      showSaveErrorToast();
    }
    return ok;
  }

  async function encryptCurrentState() {
    if (demoMode || !appHydrated) return false;
    const mySeq = hydrationSeq;
    const vaultKey = auth.getVaultKey();
    if (!vaultKey) return false;
    const ok = await storage.saveStateAsync(state, vaultKey, {
      shouldAbort: () => demoMode || !appHydrated || mySeq !== hydrationSeq || !auth.hasVaultKey()
    });
    if (ok && !demoMode && appHydrated && mySeq === hydrationSeq) {
      storage.clearLegacyV1Data();
      if (aiStore) {
        await aiStore.encryptAllPlaintext(vaultKey).catch(() => {});
      }
    }
    return ok;
  }

  async function decryptAndDisableLock() {
    if (demoMode || !appHydrated) return false;
    const mySeq = hydrationSeq;
    const vaultKey = auth.getVaultKey();
    const ok = await storage.saveStateAsync(state, null, {
      shouldAbort: () => demoMode || !appHydrated || mySeq !== hydrationSeq
    });
    if (!ok) {
      if (storage.getLastSaveError?.() !== 'aborted') {
        showSaveErrorToast();
      }
      return false;
    }
    if (demoMode || !appHydrated || mySeq !== hydrationSeq) return false;
    if (aiStore && vaultKey) {
      await aiStore.decryptAllToPlaintext(vaultKey).catch(() => {});
    }
    if (demoMode || !appHydrated || mySeq !== hydrationSeq) return false;
    auth.disableLock();
    return true;
  }

  async function executeAiActionsBatch(actions) {
    if (!aiTools) return { ok: false, error: 'Módulo de herramientas IA no disponible.' };
    const list = Array.isArray(actions) ? actions.filter(Boolean) : [];
    if (list.length === 0) return { ok: false, error: 'No hay acciones pendientes.' };

    const targetState = state;
    const prevItems = targetState.items;
    const prevSubscriptions = targetState.subscriptions;
    const prevCustomTags = JSON.parse(JSON.stringify(targetState.customTags || {}));
    const prevGroupOverrides = JSON.parse(JSON.stringify(targetState.groupOverrides || {}));
    const prevGoal = targetState.goal ? { ...targetState.goal } : null;
    const prevSnapshots = targetState.snapshots;

    const rollback = () => {
      if (state !== targetState) return;
      state.items = prevItems;
      state.subscriptions = prevSubscriptions;
      state.customTags = prevCustomTags;
      state.groupOverrides = prevGroupOverrides;
      if (prevGoal) state.goal = prevGoal;
      state.snapshots = prevSnapshots;
    };

    let lastToast = '';
    for (const action of list) {
      const applied = aiTools.applyProposedAction(targetState, action);
      if (!applied.ok) {
        rollback();
        return applied;
      }
      if (applied.toast) lastToast = applied.toast;
    }

    if (!(await persistState())) {
      rollback();
      return { ok: false, error: 'No se pudo guardar los cambios en el almacenamiento local.' };
    }

    if (state !== targetState) return { ok: false, error: 'La sesión cambió mientras se aplicaban los cambios.' };
    itemModal.invalidateTotalsCache();
    renderAll();
    showToast(
      list.length === 1
        ? (lastToast || 'Cambio aplicado.')
        : `${list.length} cambios aplicados correctamente.`,
      'success'
    );
    return { ok: true };
  }

  async function executeAiAction(action) {
    return executeAiActionsBatch([action]);
  }

  function syncAiNavVisibility() {
    const navBtn = $('nav-btn-ia');
    const navBar = $('floating-nav');
    const enabled = Boolean(state?.settings?.ai?.enabled);
    if (navBtn) {
      navBtn.classList.toggle('hidden', !enabled);
    }
    if (navBar) {
      navBar.classList.toggle('has-4-tabs', !enabled);
      navBar.classList.toggle('has-5-tabs', enabled);
    }
    if (!enabled && activeView === 'ia') {
      applyActiveViewDom('resumen');
      if (dirtyViews.resumen) renderSummaryView();
    }
  }

  function syncModalBodyLock() {
    const anyOpen = Boolean(document.querySelector('.modal-overlay.is-open'));
    document.documentElement.classList.toggle('has-modal-open', anyOpen);
  }

  function openModal(id) {
    const el = $(id);
    if (el) {
      el.classList.add('is-open');
      syncModalBodyLock();
    }
  }

  function closeModal(id, { deferSwReload = false } = {}) {
    if (id === 'modal-item') {
      itemModal.cleanup();
    }
    if (id === 'modal-subscription' && subscriptions) {
      subscriptions.cleanup();
    }
    if (id === 'modal-folder') {
      clearTimeout(folderLogoPreviewTimer);
      folderLogoPreviewTimer = null;
      activeFolderEdit = null;
    }
    if (id === 'modal-confirm') {
      confirmCallback = null;
    }
    if (id === 'modal-import-password') {
      importDecryptSeq += 1;
      pendingEncryptedImportText = null;
      const pw = $('import-password');
      if (pw) pw.value = '';
    }
    if (id === 'modal-export') {
      exportOpSeq += 1;
      const p1 = $('export-password');
      const p2 = $('export-password-confirm');
      if (p1) p1.value = '';
      if (p2) p2.value = '';
    }
    if (id === 'modal-ai-setup' && aiChat?.onSetupModalClosed) {
      aiChat.onSetupModalClosed();
    }
    const el = $(id);
    if (el) {
      el.classList.remove('is-open');
      syncModalBodyLock();
    }
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    if (!deferSwReload) {
      checkPendingSwReload();
    }
  }

  function openConfirm({ title, message, confirmText = 'Confirmar', danger = false, onConfirm }) {
    $('confirm-title').textContent = title;
    $('confirm-message').textContent = message;
    const okBtn = $('btn-confirm-ok');
    okBtn.textContent = confirmText;
    okBtn.className = danger ? 'btn-full-danger' : 'btn-full-primary';
    confirmCallback = onConfirm;
    openModal('modal-confirm');
  }

  // =========================================================================
  // Tema, Modo Discreto, Red y Cabecera
  // =========================================================================
  function applyTheme(theme) {
    const cleanTheme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', cleanTheme);
    if (!demoMode) {
      try { localStorage.setItem(storage.THEME_KEY, cleanTheme); } catch {}
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', cleanTheme === 'light' ? '#f4f6fa' : '#0b0d12');
    }
    const toggle = $('toggle-dark-mode');
    if (toggle) toggle.checked = cleanTheme === 'dark';
  }

  function toggleTheme(isDark) {
    state.settings.theme = isDark ? 'dark' : 'light';
    persistState();
    applyTheme(state.settings.theme);
  }

  function setDiscreetMode(enabled) {
    state.settings.discreetMode = Boolean(enabled);
    persistState();
    renderAll();
  }

  function updateNetworkStatus() {
    const badge = $('network-badge');
    const label = $('network-label');
    if (!badge || !label) return;
    const online = navigator.onLine;
    badge.classList.toggle('hidden', online);
    badge.classList.toggle('is-offline', !online);
    label.textContent = 'Sin conexión';
  }

  function syncHeaderScrolledState() {
    const showCompact = activeView === 'resumen' && heroOutOfView;
    if (showCompact === lastHeaderCompact) return;
    lastHeaderCompact = showCompact;
    const header = $('app-header');
    if (!header) return;
    header.classList.toggle('is-scrolled', showCompact);
    if (!cachedScrolledBox) {
      cachedScrolledBox = header.querySelector('.brand-scrolled');
    }
    if (cachedScrolledBox) cachedScrolledBox.setAttribute('aria-hidden', String(!showCompact));
  }

  function checkHeaderScroll() {
    if (activeView !== 'resumen') {
      heroOutOfView = false;
      syncHeaderScrolledState();
      return;
    }
    const header = $('app-header');
    const heroEl = $('hero-net-worth');
    if (!header || !heroEl) return;
    const headerBottom = header.getBoundingClientRect().bottom;
    const heroRect = heroEl.getBoundingClientRect();
    heroOutOfView = heroRect.bottom <= headerBottom + 4;
    syncHeaderScrolledState();
  }

  function initHeaderScrollObserver() {
    const scheduleCheck = () => {
      if (headerScrollRaf) return;
      headerScrollRaf = window.requestAnimationFrame(() => {
        headerScrollRaf = 0;
        checkHeaderScroll();
      });
    };
    window.addEventListener('scroll', scheduleCheck, { passive: true });
    window.addEventListener('resize', scheduleCheck, { passive: true });
    checkHeaderScroll();
  }

  function updateBrandGreeting() {
    const el = $('brand-greeting');
    if (!el) return;
    const name = typeof state?.settings?.userName === 'string' ? state.settings.userName.trim() : '';
    if (name) {
      el.textContent = `Hola, ${name}`;
      el.classList.remove('hidden');
    } else {
      el.textContent = '';
      el.classList.add('hidden');
    }
  }

  // =========================================================================
  // Navegación y Renderizado Perezoso
  // =========================================================================
  function renderActiveView() {
    if (activeView === 'resumen') renderSummaryView();
    else if (activeView === 'suscripciones') {
      dirtyViews.suscripciones = false;
      if (subscriptions) subscriptions.renderView();
    } else if (activeView === 'historico') renderHistoryView();
    else if (activeView === 'ia') {
      dirtyViews.ia = false;
      if (aiChat) aiChat.onViewActivated();
    } else if (activeView === 'ajustes') renderSettingsView();
  }

  function switchView(viewName) {
    if (viewName === 'ia' && !state?.settings?.ai?.enabled) return;
    if (viewName === activeView && !dirtyViews[viewName]) return;
    applyActiveViewDom(viewName);

    if (dirtyViews[viewName]) {
      renderActiveView();
    }
    checkHeaderScroll();
  }

  function renderAll() {
    updateHeaderDiscreetButton();
    updateBrandGreeting();
    syncAiNavVisibility();
    dirtyViews.resumen = true;
    dirtyViews.suscripciones = true;
    dirtyViews.historico = true;
    dirtyViews.ia = true;
    dirtyViews.ajustes = true;
    renderActiveView();
  }

  function updateHeaderDiscreetButton() {
    const btn = $('btn-discreet-header');
    const toggle = $('toggle-discreet-mode');
    const discreet = state.settings.discreetMode;
    if (btn) {
      btn.classList.toggle('is-active', discreet);
      btn.setAttribute('aria-pressed', String(discreet));
      btn.title = discreet ? 'Desactivar modo discreto' : 'Activar modo discreto';
      btn.innerHTML = discreet
        ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
        : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
    }
    if (toggle) toggle.checked = discreet;
  }

  function getSnapshotsAscending(snaps) {
    if (!Array.isArray(snaps) || snaps.length <= 1) return snaps || [];
    let isDesc = true;
    for (let i = 1; i < snaps.length; i++) {
      const prev = snaps[i - 1];
      const curr = snaps[i];
      const byDate = String(prev.date).localeCompare(String(curr.date));
      if (byDate < 0 || (byDate === 0 && String(prev.id).localeCompare(String(curr.id)) < 0)) {
        isDesc = false;
        break;
      }
    }
    if (isDesc) {
      const asc = new Array(snaps.length);
      for (let i = 0; i < snaps.length; i++) {
        asc[i] = snaps[snaps.length - 1 - i];
      }
      return asc;
    }
    return [...snaps].sort((a, b) => {
      const byDate = String(a.date).localeCompare(String(b.date));
      return byDate !== 0 ? byDate : String(a.id).localeCompare(String(b.id));
    });
  }

  function buildEvolutionSeries(currentNetWorth) {
    const sortedAsc = getSnapshotsAscending(state.snapshots);
    const series = sortedAsc.map((s) => ({
      label: utils.formatDateShort(s.date),
      fullLabel: utils.formatDateES(s.date),
      value: s.totalNet
    }));

    if (series.length >= 1) {
      const lastSnap = sortedAsc[sortedAsc.length - 1];
      const todayIso = utils.getTodayISO();
      if (lastSnap.date <= todayIso && (lastSnap.date < todayIso || Math.abs(lastSnap.totalNet - currentNetWorth) > 0.005)) {
        series.push({
          label: 'Hoy',
          fullLabel: 'Actual (Hoy)',
          value: currentNetWorth
        });
      }
    }
    return series;
  }

  function getCategorySort(catKey) {
    return state.settings.categorySorts?.[catKey] || 'value-desc';
  }

  function renderCategoryListsWithTotals(totals, discreet) {
    lists.renderCategoryLists({
      state,
      totals,
      discreet,
      searchQuery,
      activeFilter,
      onResetFilter: () => { activeFilter = 'all'; },
      getCategorySort,
      expandedGroups,
      onOpenItem: (id) => itemModal.openItemModal(id),
      onCustomizeFolder: openFolderCustomizeModal
    });
  }

  function refreshCategoryLists() {
    const totals = storage.computeTotalsFromItems(state.items);
    renderCategoryListsWithTotals(totals, state.settings.discreetMode);
  }

  function renderSummaryView() {
    dirtyViews.resumen = false;
    const discreet = state.settings.discreetMode;
    const summary = storage.computeSummary(state);

    // Hero + balance compacto de cabecera
    const formattedNet = utils.formatCurrency(summary.totalNet, discreet);
    $('hero-net-worth').textContent = formattedNet;
    const headerMini = $('header-mini-balance');
    if (headerMini) headerMini.textContent = formattedNet;
    $('hero-total-assets').textContent = utils.formatCurrency(summary.totalAssets, discreet);
    const liabWrap = $('hero-liabilities-wrap');
    if (liabWrap) {
      liabWrap.classList.toggle('hidden', summary.totalLiabilities <= 0);
    }
    $('hero-total-liabilities').textContent = summary.totalLiabilities > 0
      ? `-${utils.formatCurrency(summary.totalLiabilities, discreet)}`
      : utils.formatCurrency(0, discreet);

    const deltaPill = $('hero-delta-pill');
    if (summary.variation) {
      const { diff, pct, label } = summary.variation;
      deltaPill.classList.remove('hidden', 'is-negative', 'is-neutral');
      if (diff < 0) deltaPill.classList.add('is-negative');
      else if (diff === 0) deltaPill.classList.add('is-neutral');
      const moneyStr = utils.formatSignedCurrency(diff, discreet);
      const pctPart = pct !== null && Number.isFinite(pct) ? ` (${utils.formatSignedPercent(pct)})` : '';
      deltaPill.textContent = `${moneyStr}${pctPart} · ${label}`;
    } else {
      deltaPill.classList.add('hidden');
    }

    // Gráfica de evolución
    const series = buildEvolutionSeries(summary.totalNet);
    $('summary-chart-caption').textContent = state.snapshots.length > 0
      ? `${state.snapshots.length} ${state.snapshots.length === 1 ? 'snapshot' : 'snapshots'}`
      : 'Sin histórico aún';

    charts.renderEvolutionChart($('summary-chart'), series, {
      discreet,
      isLarge: false,
      onSaveFirstSnapshot: () => openSnapshotModal()
    });

    // Barra segmentada y porcentajes
    $('bar-cuentas').style.width = `${summary.pctCuentas.toFixed(2)}%`;
    $('bar-inversiones').style.width = `${summary.pctInversiones.toFixed(2)}%`;
    $('bar-otros').style.width = `${summary.pctOtros.toFixed(2)}%`;
    $('bar-vivienda').style.width = `${summary.pctVivienda.toFixed(2)}%`;

    $('pct-cuentas').textContent = `${summary.pctRounded.cuentas}%`;
    $('pct-inversiones').textContent = `${summary.pctRounded.inversiones}%`;
    $('pct-otros').textContent = `${summary.pctRounded.otros}%`;
    $('pct-vivienda').textContent = `${summary.pctRounded.vivienda}%`;
    $('legend-vivienda').classList.toggle('hidden', summary.vivienda <= 0);

    const recPill = $('distribution-receivable-pill');
    if (recPill) {
      if (summary.pasivosCobrar > 0) {
        recPill.classList.remove('hidden');
        recPill.textContent = `A cobrar: +${utils.formatCurrency(summary.pasivosCobrar, discreet)}`;
      } else {
        recPill.classList.add('hidden');
      }
    }

    const liabPill = $('distribution-liability-pill');
    if (summary.totalLiabilities > 0) {
      liabPill.classList.remove('hidden');
      liabPill.textContent = `A pagar: -${utils.formatCurrency(summary.totalLiabilities, discreet)}`;
    } else {
      liabPill.classList.add('hidden');
    }

    // Tarjeta Objetivo
    $('goal-title-display').textContent = state.goal.title || 'Objetivo de Patrimonio';
    $('goal-target-display').textContent = utils.formatCurrency(summary.goalTarget, discreet);
    $('goal-pct-display').textContent = `${Math.round(summary.goalPct)}%`;
    $('goal-progress-fill').style.width = `${summary.goalPct.toFixed(1)}%`;
    $('goal-remaining-display').textContent = summary.goalRemaining > 0
      ? `Faltan ${utils.formatCurrency(summary.goalRemaining, discreet)}`
      : '¡Objetivo alcanzado!';

    renderCategoryListsWithTotals(summary, discreet);
  }

  function renderHistoryView() {
    dirtyViews.historico = false;
    const discreet = state.settings.discreetMode;
    const totals = storage.computeTotalsFromItems(state.items);
    const series = buildEvolutionSeries(totals.totalNet);

    charts.renderEvolutionChart($('history-chart'), series, {
      discreet,
      isLarge: true,
      onSaveFirstSnapshot: () => openSnapshotModal()
    });

    comparator.renderSnapshotComparator(state, discreet);

    const container = $('snapshot-list');
    container.innerHTML = '';

    if (state.snapshots.length === 0) {
      container.innerHTML = `
        <div class="card empty-state" style="grid-column: 1 / -1;">
          Todavía no has guardado ningún snapshot. Pulsa <strong>+ Guardar Snapshot</strong> para registrar tu patrimonio de hoy.
        </div>
      `;
      return;
    }

    const frag = document.createDocumentFragment();
    state.snapshots.forEach((snap) => {
      const card = document.createElement('div');
      card.className = 'snapshot-card';
      card.dataset.snapId = snap.id;

      const snapVivienda = Number(snap.details.vivienda) || 0;
      const snapPagar = Number(snap.details.pasivosPagar) || 0;
      const snapCobrar = Number(snap.details.pasivosCobrar) || 0;

      card.innerHTML = `
        <div class="snapshot-top">
          <div>
            <div class="snapshot-date">${utils.escapeHtml(utils.formatDateES(snap.date))}</div>
            <div class="snapshot-total tabular">${utils.formatCurrency(snap.totalNet, discreet)}</div>
          </div>
          <button type="button" class="snapshot-delete-btn" data-delete-snap="${utils.escapeHtml(snap.id)}">Eliminar</button>
        </div>
        <div class="snapshot-breakdown tabular">
          <div class="snapshot-metric">
            <span>Cuentas</span>
            <strong>${utils.formatCurrency(snap.details.cuentas, discreet)}</strong>
          </div>
          <div class="snapshot-metric">
            <span>Inversión</span>
            <strong>${utils.formatCurrency(snap.details.inversiones, discreet)}</strong>
          </div>
          <div class="snapshot-metric">
            <span>Otros</span>
            <strong>${utils.formatCurrency(snap.details.otros, discreet)}</strong>
          </div>
          ${snapVivienda > 0 ? `<div class="snapshot-metric"><span>Vivienda</span><strong>${utils.formatCurrency(snapVivienda, discreet)}</strong></div>` : ''}
          ${snapCobrar > 0 ? `<div class="snapshot-metric"><span>A cobrar</span><strong style="color: var(--positive);">+${utils.formatCurrency(snapCobrar, discreet)}</strong></div>` : ''}
          ${snapPagar > 0 ? `<div class="snapshot-metric is-liability"><span>A pagar</span><strong>-${utils.formatCurrency(snapPagar, discreet)}</strong></div>` : ''}
        </div>
      `;

      frag.appendChild(card);
    });
    container.appendChild(frag);
  }

  function requestDeleteSnapshot(snapId) {
    const snap = state.snapshots.find((s) => s.id === snapId);
    if (!snap) return;

    openConfirm({
      title: 'Eliminar snapshot',
      message: `¿Seguro que quieres eliminar el snapshot del ${utils.formatDateES(snap.date)}?`,
      confirmText: 'Eliminar',
      danger: true,
      onConfirm: async () => {
        const targetState = state;
        const prevSnaps = targetState.snapshots;
        targetState.snapshots = targetState.snapshots.filter((s) => s.id !== snap.id);
        if (!(await persistState())) {
          if (state === targetState) state.snapshots = prevSnaps;
          return;
        }
        if (state !== targetState) return;
        renderAll();
        showToast('Snapshot eliminado.', 'success');
      }
    });
  }

  function renderSettingsView() {
    dirtyViews.ajustes = false;
    syncDemoUI();
    const discreet = state.settings.discreetMode;
    $('toggle-dark-mode').checked = state.settings.theme === 'dark';
    $('toggle-discreet-mode').checked = discreet;
    const autoLogosToggle = $('toggle-auto-logos');
    if (autoLogosToggle) autoLogosToggle.checked = state.settings.autoLogos !== false;
    const hideBgToggle = $('toggle-hide-background');
    if (hideBgToggle) hideBgToggle.checked = state.settings.hideOnBackground !== false;
    const userNameInput = $('input-user-name');
    if (userNameInput && document.activeElement !== userNameInput) {
      userNameInput.value = state.settings.userName || '';
    }

    const locked = auth.isLockEnabled();
    const bioSupported = auth.isBiometricSupported();
    const bioActive = auth.hasBiometric();
    const pinLen = auth.getPinLength();

    $('toggle-app-lock').checked = locked;
    $('lock-status-desc').textContent = locked
      ? (bioActive ? `Cifrado AES-256 (Face ID + PIN de ${pinLen} dígitos)` : `Cifrado AES-256 (PIN de ${pinLen} dígitos)`)
      : 'Desactivado (datos sin cifrar)';

    const faceToggle = $('toggle-faceid');
    faceToggle.checked = bioActive;
    faceToggle.disabled = !locked || !bioSupported;

    if (!locked) {
      $('faceid-status-desc').textContent = 'Activa primero el bloqueo de la app';
    } else if (!bioSupported) {
      $('faceid-status-desc').textContent = 'Requiere HTTPS (GitHub Pages) en un dispositivo compatible';
    } else {
      $('faceid-status-desc').textContent = bioActive ? 'Activado como acceso principal' : 'Desactivado';
    }

    $('btn-change-pin').classList.toggle('hidden', !locked);
    const changePinDesc = $('change-pin-desc');
    if (changePinDesc) {
      changePinDesc.textContent = `PIN actual de ${pinLen} dígitos · Puedes elegir entre 4 y 8`;
    }

    $('goal-settings-desc').textContent = `${state.goal.title} · ${utils.formatCurrency(state.goal.target, discreet)}`;

    // Sección Asistente IA en Ajustes
    const aiCfg = state.settings.ai || storage.createDefaultAiSettings();
    const aiEnabledToggle = $('toggle-ai-enabled');
    if (aiEnabledToggle) aiEnabledToggle.checked = Boolean(aiCfg.enabled);
    const aiEnabledDesc = $('ai-enabled-desc');
    if (aiEnabledDesc) {
      aiEnabledDesc.textContent = aiCfg.enabled
        ? 'Pestaña IA visible en la barra inferior'
        : 'Oculto por defecto · Actívalo para usar tu IA (Gemini, Claude, ChatGPT...)';
    }
    const aiConfigDesc = $('ai-config-desc');
    if (aiConfigDesc) {
      const chain = aiChat?.buildExecutionChain ? aiChat.buildExecutionChain(aiCfg) : [];
      const hasAnyKey = Boolean(aiCfg.apiKey || (aiCfg.dualKeysEnabled && aiCfg.apiKey2));
      if (chain.length > 0) {
        const first = chain[0];
        const provMeta = aiChat?.getProviderMeta ? aiChat.getProviderMeta(first.provider) : { shortLabel: 'IA' };
        const modeLabel = aiCfg.allowReadPortfolio ? 'lectura bajo demanda' : 'sin lectura de cartera';
        const dualConfigured = Boolean(aiCfg.dualKeysEnabled && aiCfg.apiKey && aiCfg.apiKey2);
        if (dualConfigured && chain.length > 1) {
          aiConfigDesc.textContent = `Conectado · 2 claves (#1 ${provMeta.shortLabel} · ${first.model}) · ${modeLabel}`;
        } else if (dualConfigured && aiCfg.autoFallback === false) {
          aiConfigDesc.textContent = `Conectado · ${provMeta.shortLabel} (${first.model}) · respaldo desactivado`;
        } else {
          aiConfigDesc.textContent = `Conectado · ${provMeta.shortLabel} (${first.model}) · ${modeLabel}`;
        }
      } else if (hasAnyKey) {
        aiConfigDesc.textContent = 'Clave guardada · Falta probar y cargar modelos';
      } else {
        aiConfigDesc.textContent = 'Sin clave API · Gemini (gratis), Claude, ChatGPT, DeepSeek...';
      }
    }

    const usage = storage.getStorageUsage();
    const usageDesc = $('storage-usage-desc');
    const usagePct = $('storage-usage-pct');
    if (usageDesc && usagePct) {
      const kb = (usage.totalBytes / 1024).toFixed(1).replace('.', ',');
      const limitMb = (usage.limitBytes / (1024 * 1024)).toFixed(1).replace('.', ',');
      const pctRound = Math.round(usage.pct);
      usagePct.textContent = `${pctRound}%`;
      if (usage.pct >= 75) {
        usageDesc.textContent = `${kb} KB de ${limitMb} MB · Espacio alto, exporta copia o borra snapshots antiguos`;
        usagePct.style.color = 'var(--negative)';
      } else {
        usageDesc.textContent = `${kb} KB de ${limitMb} MB (${state.snapshots.length} snapshots)`;
        usagePct.style.color = '';
      }
    }
  }

  // =========================================================================
  // Modal: Personalizar Carpeta (Nombre visible + Logo opcional)
  // =========================================================================
  function updateFolderModalLogoPreview(immediate = false) {
    const slot = $('folder-logo-preview');
    if (!slot || !activeFolderEdit) return;

    const renderNow = () => {
      if (!activeFolderEdit) return;
      const logoOverride = $('folder-input-logo').value.trim();
      const el = logos.renderGroupIconElement(
        activeFolderEdit.defaultLabel,
        activeFolderEdit.items,
        activeFolderEdit.catMeta,
        activeFolderEdit.iconClass,
        {
          customTags: state.customTags?.[activeFolderEdit.catKey] || [],
          autoLogos: state.settings.autoLogos !== false,
          logoOverride
        }
      );
      slot.innerHTML = '';
      slot.appendChild(el);
    };

    clearTimeout(folderLogoPreviewTimer);
    if (immediate) {
      folderLogoPreviewTimer = null;
      renderNow();
    } else {
      folderLogoPreviewTimer = setTimeout(() => {
        folderLogoPreviewTimer = null;
        renderNow();
      }, 600);
    }
  }

  function openFolderCustomizeModal(ctx) {
    activeFolderEdit = ctx;
    const override = state.groupOverrides?.[ctx.groupKey] || {};
    $('folder-modal-helper').textContent = `Etiqueta original: "${ctx.defaultLabel}". Puedes cambiar el nombre visible sin perder el logo automático.`;
    $('folder-input-name').value = override.name || '';
    $('folder-input-name').placeholder = ctx.defaultLabel;
    $('folder-input-logo').value = override.logoQuery || '';
    $('folder-reset-wrap').classList.toggle('hidden', !override.name && !override.logoQuery);
    updateFolderModalLogoPreview(true);
    openModal('modal-folder');
  }

  async function submitFolderCustomizeForm() {
    if (!activeFolderEdit || savingFolder) return;
    const name = $('folder-input-name').value.trim().slice(0, 40);
    const logoQuery = $('folder-input-logo').value.trim().slice(0, 40);

    savingFolder = true;
    const saveBtn = $('btn-save-folder');
    const resetBtn = $('btn-reset-folder');
    if (saveBtn) saveBtn.disabled = true;
    if (resetBtn) resetBtn.disabled = true;

    try {
      const targetState = state;
      const prevOverrides = JSON.parse(JSON.stringify(targetState.groupOverrides || {}));
      if (!targetState.groupOverrides) targetState.groupOverrides = {};
      if (name || logoQuery) {
        const next = {};
        if (name) next.name = name;
        if (logoQuery) next.logoQuery = logoQuery;
        targetState.groupOverrides[activeFolderEdit.groupKey] = next;
      } else {
        delete targetState.groupOverrides[activeFolderEdit.groupKey];
      }

      if (!(await persistState())) {
        if (state === targetState) state.groupOverrides = prevOverrides;
        return;
      }
      if (state !== targetState) return;
      closeModal('modal-folder');
      refreshCategoryLists();
      showToast('Carpeta actualizada.', 'success');
    } finally {
      savingFolder = false;
      if (saveBtn) saveBtn.disabled = false;
      if (resetBtn) resetBtn.disabled = false;
    }
  }

  async function resetFolderCustomize() {
    if (!activeFolderEdit || savingFolder) return;
    savingFolder = true;
    const saveBtn = $('btn-save-folder');
    const resetBtn = $('btn-reset-folder');
    if (saveBtn) saveBtn.disabled = true;
    if (resetBtn) resetBtn.disabled = true;

    try {
      const targetState = state;
      const prevOverrides = JSON.parse(JSON.stringify(targetState.groupOverrides || {}));
      if (targetState.groupOverrides) {
        delete targetState.groupOverrides[activeFolderEdit.groupKey];
      }
      if (!(await persistState())) {
        if (state === targetState) state.groupOverrides = prevOverrides;
        return;
      }
      if (state !== targetState) return;
      closeModal('modal-folder');
      refreshCategoryLists();
      showToast('Carpeta restablecida a valores automáticos.', 'info');
    } finally {
      savingFolder = false;
      if (saveBtn) saveBtn.disabled = false;
      if (resetBtn) resetBtn.disabled = false;
    }
  }

  // =========================================================================
  // Modal: Objetivo de Patrimonio
  // =========================================================================
  function openGoalModal() {
    $('goal-input-title').value = state.goal.title || 'Objetivo de Patrimonio';
    $('goal-input-target').value = state.goal.target || 60000;
    openModal('modal-goal');
  }

  async function submitGoalForm() {
    if (savingGoal) return;
    const title = $('goal-input-title').value.trim().slice(0, 60) || 'Objetivo de Patrimonio';
    const rawTarget = parseFloat($('goal-input-target').value);
    const target = Number.isFinite(rawTarget) ? utils.roundMoney(rawTarget) : NaN;
    if (!Number.isFinite(target) || target <= 0 || target > 1e12) {
      showToast('Introduce un objetivo válido mayor que 0 €.', 'error');
      return;
    }
    savingGoal = true;
    const btn = $('btn-save-goal');
    if (btn) btn.disabled = true;
    try {
      const targetState = state;
      const prevGoal = { ...targetState.goal };
      targetState.goal = { title, target };
      if (!(await persistState())) {
        if (state === targetState) state.goal = prevGoal;
        return;
      }
      if (state !== targetState) return;
      closeModal('modal-goal');
      renderAll();
      showToast('Objetivo actualizado.', 'success');
    } finally {
      savingGoal = false;
      if (btn) btn.disabled = false;
    }
  }

  // =========================================================================
  // Modales: Guardar Snapshot & Detalle Snapshot
  // =========================================================================
  function openSnapshotModal() {
    const today = utils.getTodayISO();
    const input = $('snapshot-input-date');
    input.max = today;
    input.value = today;
    openModal('modal-snapshot');
  }

  async function commitSnapshot(snap, replaceExistingDate = false) {
    if (savingSnapshot) return;
    savingSnapshot = true;
    const btn = $('btn-save-snapshot');
    if (btn) btn.disabled = true;
    try {
      const targetState = state;
      const prevSnaps = targetState.snapshots;
      const filtered = replaceExistingDate
        ? targetState.snapshots.filter((s) => s.date !== snap.date)
        : targetState.snapshots;
      targetState.snapshots = storage.sortSnapshotsDesc([snap, ...filtered]);
      if (!(await persistState())) {
        if (state === targetState) state.snapshots = prevSnaps;
        return;
      }
      if (state !== targetState) return;
      closeModal('modal-snapshot');
      renderAll();
      showToast(
        replaceExistingDate ? 'Snapshot de esa fecha actualizado.' : 'Snapshot guardado correctamente.',
        'success'
      );
    } finally {
      savingSnapshot = false;
      if (btn) btn.disabled = false;
    }
  }

  function submitSnapshotForm() {
    if (savingSnapshot || $('modal-confirm')?.classList.contains('is-open')) return;
    const date = $('snapshot-input-date').value;
    if (!date || !utils.isValidISODate(date)) {
      showToast('Selecciona una fecha válida para el snapshot.', 'error');
      return;
    }
    if (date > utils.getTodayISO()) {
      showToast('No se puede guardar un snapshot con una fecha futura.', 'error');
      return;
    }

    const clonedItems = JSON.parse(JSON.stringify(state.items));
    const totals = storage.computeTotalsFromItems(clonedItems);

    const snap = {
      id: utils.generateId('snap'),
      date,
      totalNet: totals.totalNet,
      totalAssets: totals.totalAssets,
      totalLiabilities: totals.totalLiabilities,
      details: {
        cuentas: totals.cuentas,
        inversiones: totals.inversiones,
        otros: totals.otros,
        vivienda: totals.vivienda,
        pasivos: totals.pasivosPagar,
        pasivosPagar: totals.pasivosPagar,
        pasivosCobrar: totals.pasivosCobrar
      },
      groupOverrides: JSON.parse(JSON.stringify(state.groupOverrides || {})),
      items: clonedItems
    };

    const existingSameDate = state.snapshots.find((s) => s.date === date);
    if (existingSameDate) {
      openConfirm({
        title: 'Actualizar snapshot existente',
        message: `Ya existe un snapshot guardado el ${utils.formatDateES(date)}. ¿Quieres reemplazarlo con los datos actuales?`,
        confirmText: 'Reemplazar',
        danger: false,
        onConfirm: () => commitSnapshot(snap, true)
      });
      return;
    }

    commitSnapshot(snap, false);
  }

  function openSnapshotDetailModal(snapId) {
    const snap = state.snapshots.find((s) => s.id === snapId);
    if (!snap) return;
    const discreet = state.settings.discreetMode;
    const autoLogos = state.settings.autoLogos !== false;
    const snapItems = Array.isArray(snap.items) ? snap.items : [];
    const snapTotals = storage.computeTotalsFromItems(snapItems);
    const snapOverrides = Object.prototype.hasOwnProperty.call(snap, 'groupOverrides')
      ? snap.groupOverrides
      : (state.groupOverrides || {});

    $('snapshot-detail-title').textContent = `Snapshot · ${utils.formatDateES(snap.date)}`;
    const body = $('snapshot-detail-body');
    body.scrollTop = 0;
    body.innerHTML = `
      <div class="card" style="padding: 14px 16px;">
        <div class="form-label">PATRIMONIO NETO EN ESA FECHA</div>
        <div style="font-size: 26px; font-weight: 800; margin-top: 4px;" class="tabular">${utils.formatCurrency(snap.totalNet, discreet)}</div>
      </div>
    `;

    if (snapItems.length === 0) {
      const summaryRows = [
        { label: 'Cuentas Bancarias', val: Number(snap.details?.cuentas) || 0, sign: '' },
        { label: 'Inversiones y Bolsa', val: Number(snap.details?.inversiones) || 0, sign: '' },
        { label: 'Otros Activos', val: Number(snap.details?.otros) || 0, sign: '' },
        { label: 'Vivienda', val: Number(snap.details?.vivienda) || 0, sign: '' },
        { label: 'Deudas a cobrar', val: Number(snap.details?.pasivosCobrar) || 0, sign: '+', cls: 'is-positive' },
        { label: 'Deudas a pagar', val: Number(snap.details?.pasivosPagar) || 0, sign: '-', cls: 'is-liability' }
      ].filter((r) => r.val > 0);

      if (summaryRows.length > 0) {
        const card = document.createElement('div');
        card.className = 'card';
        card.style.padding = '12px 16px';
        card.innerHTML =
          `<div class="form-label" style="margin-bottom: 10px;">RESUMEN POR CATEGORÍA</div>` +
          summaryRows
            .map((r) => `
              <div class="comparator-mover-row" style="padding: 6px 0;">
                <span class="comparator-mover-name">${utils.escapeHtml(r.label)}</span>
                <span class="comparator-mover-val tabular ${r.cls || ''}">${r.sign}${utils.formatCurrency(r.val, discreet)}</span>
              </div>
            `)
            .join('');
        body.appendChild(card);
      } else {
        const note = document.createElement('p');
        note.className = 'form-helper';
        note.textContent = 'Este snapshot solo conserva el balance neto total de esa fecha.';
        body.appendChild(note);
      }
      openModal('modal-snapshot-detail');
      return;
    }

    const bodyFrag = document.createDocumentFragment();
    utils.CATEGORY_KEYS.forEach((catKey) => {
      const catMeta = utils.CATEGORIES[catKey];
      const rawIndexed = [];
      snapItems.forEach((item, origIndex) => {
        if (item.category === catKey) rawIndexed.push({ item, origIndex });
      });
      if (rawIndexed.length === 0) return;

      const wrap = document.createElement('div');
      const headDiv = document.createElement('div');
      headDiv.className = 'snapshot-detail-cat-head';

      const titleDiv = document.createElement('div');
      titleDiv.className = 'settings-group-title';
      titleDiv.textContent = catMeta.title;

      const totalSpan = document.createElement('span');
      totalSpan.className = 'category-total tabular';
      lists.applyCategoryTotalToEl(totalSpan, catKey, snapTotals, discreet);

      headDiv.appendChild(titleDiv);
      headDiv.appendChild(totalSpan);

      const listDiv = document.createElement('div');
      listDiv.className = 'fintech-list';

      const customTagsForCat = state.customTags?.[catKey] || [];
      const sortMode = getCategorySort(catKey);
      const entries = lists.buildCategoryEntries(rawIndexed, catKey, customTagsForCat, snapOverrides)
        .sort((a, b) => lists.compareEntries(a, b, sortMode));

      const listFrag = document.createDocumentFragment();
      entries.forEach((entry) => {
        if (entry.type === 'group') {
          listFrag.appendChild(
            lists.createFolderCardElement(entry, catKey, catMeta, snapTotals, discreet, sortMode, false, {
              readOnly: true,
              groupOverrides: snapOverrides,
              customTags: customTagsForCat,
              autoLogos
            })
          );
        } else {
          listFrag.appendChild(
            lists.createItemCardElement(entry.item, catKey, catMeta, snapTotals, discreet, {
              readOnly: true,
              customTags: customTagsForCat,
              autoLogos
            })
          );
        }
      });
      listDiv.appendChild(listFrag);

      wrap.appendChild(headDiv);
      wrap.appendChild(listDiv);
      bodyFrag.appendChild(wrap);
    });
    body.appendChild(bodyFrag);

    openModal('modal-snapshot-detail');
  }

  // =========================================================================
  // Copias de Seguridad (Exportar / Importar V1, V2 y Cifradas)
  // =========================================================================
  function openExportModal() {
    if (guardNotDemoMode()) return;
    const canEncrypt = storage.isBackupEncryptionSupported();
    const toggle = $('toggle-export-encrypt');
    const desc = $('export-encrypt-desc');
    const fields = $('export-password-fields');
    if (toggle) {
      toggle.checked = false;
      toggle.disabled = !canEncrypt;
    }
    if (desc) {
      desc.textContent = canEncrypt
        ? 'Cifra el archivo (AES-256) por si lo subes a la nube'
        : 'El cifrado requiere abrir la app por HTTPS o localhost';
    }
    if (fields) fields.classList.add('hidden');
    if ($('export-password')) $('export-password').value = '';
    if ($('export-password-confirm')) $('export-password-confirm').value = '';
    openModal('modal-export');
  }

  async function submitExportForm() {
    if (exportInFlight) return;
    const encrypt = Boolean($('toggle-export-encrypt')?.checked);
    let password = '';
    if (encrypt) {
      const p1 = $('export-password')?.value || '';
      const p2 = $('export-password-confirm')?.value || '';
      if (p1.length < 4) {
        showToast('Usa una contraseña de al menos 4 caracteres.', 'error');
        return;
      }
      if (p1 !== p2) {
        showToast('Las contraseñas no coinciden.', 'error');
        return;
      }
      password = p1;
    }

    const btn = $('btn-confirm-export');
    const mySeq = ++exportOpSeq;
    exportInFlight = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = encrypt ? 'Cifrando...' : 'Generando...';
    }
    try {
      // En copias sin cifrar se ejecuta síncrono en el gesto del clic (clave en iOS Safari standalone)
      if (encrypt) {
        await yieldPaintFrame();
        if (mySeq !== exportOpSeq || !appHydrated) return;
      }
      const res = await storage.exportBackupJson(state, {
        password,
        shouldAbort: () => mySeq !== exportOpSeq || !appHydrated
      });
      if (res?.aborted || mySeq !== exportOpSeq || !appHydrated) return;
      closeModal('modal-export');
      showToast(
        res.encrypted
          ? 'Copia protegida con contraseña descargada (.json).'
          : 'Copia de seguridad descargada (.json).',
        'success'
      );
    } catch (err) {
      if (mySeq === exportOpSeq && appHydrated) {
        showToast(err?.message || 'No se pudo generar la copia de seguridad.', 'error');
      }
    } finally {
      exportInFlight = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Descargar';
      }
    }
  }

  function proceedWithPlaintextImport(rawText) {
    const result = storage.parseBackupJson(rawText, state.settings);
    if (!result.ok) {
      showToast(result.error, 'error');
      return;
    }

    const warningsNote = result.warnings && result.warnings.length > 0
      ? ` Avisos: ${result.warnings.join('; ')}.`
      : '';

    const subsNote = result.subscriptionsCount > 0
      ? `, ${result.subscriptionsCount} suscripciones`
      : '';

    openConfirm({
      title: `Importar copia (${result.sourceVersion})`,
      message: `Se han detectado ${result.itemsCount} elementos${subsNote} y ${result.snapshotsCount} snapshots.${warningsNote} Esto sustituirá tus datos actuales. ¿Continuar?`,
      confirmText: 'Importar datos',
      danger: false,
      onConfirm: async () => {
        const prevState = state;
        const nextState = result.state;
        state = nextState;
        if (!(await persistState())) {
          if (state === nextState) state = prevState;
          return;
        }
        if (state !== nextState) return;
        itemModal.invalidateTotalsCache();
        comparator.reset();
        expandedGroups.clear();
        if (subscriptions) subscriptions.resetUiState();
        renderAll();
        showToast(`Copia ${result.sourceVersion} importada con éxito.`, 'success');
      }
    });
  }

  async function submitImportPasswordForm() {
    if (importDecryptInFlight) return;
    const rawEncrypted = pendingEncryptedImportText;
    const password = $('import-password')?.value || '';
    if (!rawEncrypted) {
      closeModal('modal-import-password');
      return;
    }
    if (!password) {
      showToast('Introduce la contraseña de la copia.', 'error');
      return;
    }

    const btn = $('btn-confirm-import-password');
    const mySeq = ++importDecryptSeq;
    importDecryptInFlight = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Descifrando...';
    }
    try {
      await yieldPaintFrame();
      if (mySeq !== importDecryptSeq || !appHydrated) return;
      const dec = await storage.decryptBackupPayload(rawEncrypted, password);
      if (mySeq !== importDecryptSeq || !appHydrated) return;
      if (!dec.ok) {
        showToast(dec.error, 'error');
        return;
      }
      closeModal('modal-import-password', { deferSwReload: true });
      proceedWithPlaintextImport(dec.plaintext);
      if (!$('modal-confirm')?.classList.contains('is-open')) {
        checkPendingSwReload();
      }
    } finally {
      importDecryptInFlight = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Abrir';
      }
    }
  }

  function handleImportFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      showToast('El archivo es demasiado grande para el almacenamiento local (máx. 7,5 MB).', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      showToast('No se pudo leer el archivo seleccionado.', 'error');
    };
    reader.onload = (e) => {
      const rawText = String(e.target?.result || '');
      if (storage.isEncryptedBackupJson(rawText)) {
        pendingEncryptedImportText = rawText;
        if ($('import-password')) $('import-password').value = '';
        openModal('modal-import-password');
        setTimeout(() => $('import-password')?.focus(), 120);
        return;
      }
      proceedWithPlaintextImport(rawText);
    };
    reader.readAsText(file);
  }

  function flushUserNameSave() {
    clearTimeout(userNameSaveTimer);
    userNameSaveTimer = null;
    if (userNameDirty && appHydrated) {
      userNameDirty = false;
      return persistState();
    }
    return Promise.resolve(true);
  }

  // =========================================================================
  // Registro de Eventos
  // =========================================================================
  function bindEvents() {
    window.addEventListener('online', updateNetworkStatus);
    window.addEventListener('offline', updateNetworkStatus);

    function checkIdleAutoLock() {
      if (auth.isLockEnabled() && appHydrated && backgroundedAt > 0 && (Date.now() - backgroundedAt) >= AUTO_LOCK_IDLE_MS) {
        clearSensitiveDomAndMemory();
        lockUI.openLockForUnlock();
      }
      backgroundedAt = 0;
    }

    // Cortina opcional en segundo plano + auto-bloqueo tras 180 s fuera de la app
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushUserNameSave();
        if (!backgroundedAt) backgroundedAt = Date.now();
        setPrivacyCurtain(true);
      } else if (document.visibilityState === 'visible') {
        setPrivacyCurtain(false);
        checkIdleAutoLock();
        maybeCheckSwUpdate();
      }
    });
    window.addEventListener('pagehide', () => {
      flushUserNameSave();
      if (!backgroundedAt) backgroundedAt = Date.now();
      setPrivacyCurtain(true);
    });
    window.addEventListener('pageshow', () => {
      setPrivacyCurtain(false);
      checkIdleAutoLock();
    });

    // Sincronización multi-pestaña
    window.addEventListener('storage', (e) => {
      if (e.key === null) {
        auth.clearVaultKey();
        if (!appHydrated && lockUI.isOpen()) {
          lockUI.closeLockGate(false);
          hydrateAppFromStorage();
          return;
        }
        if (appHydrated && !demoMode) {
          state = storage.createDefaultState();
          if (aiChat) aiChat.clearTransientSession({ resetHistoryFlag: true });
          syncAiNavVisibility();
          itemModal.invalidateTotalsCache();
          comparator.reset();
          expandedGroups.clear();
          logos.clearCache();
          logos.setExternalEnabled(state.settings.autoLogos !== false);
          applyTheme(state.settings.theme);
          renderAll();
          showToast('Almacenamiento limpiado desde otra pestaña.', 'info');
        }
        return;
      }
      if (
        e.key === auth.LOCK_ENABLED_KEY ||
        e.key === auth.DEK_PIN_KEY ||
        e.key === auth.PIN_LENGTH_KEY ||
        e.key === auth.BIO_CRED_KEY ||
        e.key === auth.DEK_BIO_KEY
      ) {
        if (auth.isLockEnabled() && appHydrated) {
          clearSensitiveDomAndMemory();
          lockUI.openLockForUnlock();
        } else if (!appHydrated && !auth.isLockEnabled() && lockUI.isOpen()) {
          auth.clearVaultKey();
          lockUI.closeLockGate(false);
          hydrateAppFromStorage();
        } else if (appHydrated) {
          if (!auth.isLockEnabled()) auth.clearVaultKey();
          if (activeView === 'ajustes') renderSettingsView();
          else dirtyViews.ajustes = true;
        }
        return;
      }
      if (e.key === storage.STORAGE_KEY && appHydrated && !demoMode) {
        const myHydration = hydrationSeq;
        const mySync = ++storageSyncSeq;
        const vaultKey = auth.isLockEnabled() ? auth.getVaultKey() : null;
        storage.loadStateAsync(vaultKey).then((reloaded) => {
          if (!appHydrated || demoMode || myHydration !== hydrationSeq || mySync !== storageSyncSeq) return;
          if (reloaded.locked) {
            clearSensitiveDomAndMemory();
            lockUI.openLockForUnlock();
            return;
          }
          if (!reloaded.corrupted) {
            state = reloaded.state;
            syncAiNavVisibility();
            itemModal.invalidateTotalsCache();
            logos.setExternalEnabled(state.settings.autoLogos !== false);
            applyTheme(state.settings.theme);
            renderAll();
            showToast('Datos sincronizados desde otra pestaña.', 'info');
          }
        }).catch(() => {});
      }
    });

    // Bloquear gestos de zoom en iOS Safari sin bloquear el scroll nativo con touchmove
    document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });

    // Header & empty state CTA
    $('btn-discreet-header').addEventListener('click', () => setDiscreetMode(!state.settings.discreetMode));
    $('btn-open-add').addEventListener('click', () => {
      if (activeView === 'suscripciones' && subscriptions) subscriptions.openModal(null);
      else itemModal.openItemModal(null);
    });
    $('btn-empty-add').addEventListener('click', () => itemModal.openItemModal(null));
    $('btn-empty-demo')?.addEventListener('click', () => enterDemoMode());
    $('btn-exit-demo')?.addEventListener('click', exitDemoMode);
    $('btn-toggle-demo')?.addEventListener('click', () => {
      if (demoMode) exitDemoMode();
      else enterDemoMode();
    });

    const heroAmountEl = $('hero-net-worth');
    heroAmountEl.addEventListener('click', () => {
      heroAmountEl.blur();
      setDiscreetMode(!state.settings.discreetMode);
    });
    heroAmountEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setDiscreetMode(!state.settings.discreetMode);
      }
    });

    // Navegación flotante
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.nav));
    });

    // Tarjeta objetivo
    $('goal-card').addEventListener('click', openGoalModal);
    $('goal-card').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openGoalModal();
      }
    });
    $('btn-edit-goal-settings').addEventListener('click', openGoalModal);

    // Buscador, filtros y orden
    $('search-input').addEventListener('input', (e) => {
      searchQuery = e.target.value;
      clearTimeout(searchDebounceTimer);
      if (!searchQuery.trim()) {
        searchDebounceTimer = null;
        refreshCategoryLists();
        return;
      }
      searchDebounceTimer = setTimeout(() => {
        searchDebounceTimer = null;
        refreshCategoryLists();
      }, 120);
    });

    document.querySelectorAll('[data-filter]').forEach((chip) => {
      chip.addEventListener('click', () => {
        activeFilter = chip.dataset.filter;
        document.querySelectorAll('[data-filter]').forEach((c) => {
          c.classList.toggle('is-active', c.dataset.filter === activeFilter);
        });
        refreshCategoryLists();
      });
    });

    document.querySelectorAll('[data-cat-sort]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const catKey = sel.dataset.catSort;
        state.settings.categorySorts[catKey] = e.target.value;
        persistState();
        refreshCategoryLists();
      });
    });

    // Histórico y delegación de eventos sobre tarjetas de snapshot
    $('btn-open-snapshot').addEventListener('click', openSnapshotModal);
    $('compare-from-select').addEventListener('change', (e) => {
      comparator.setFromId(e.target.value);
      comparator.renderSnapshotComparator(state, state.settings.discreetMode);
    });
    $('compare-to-select').addEventListener('change', (e) => {
      comparator.setToId(e.target.value);
      comparator.renderSnapshotComparator(state, state.settings.discreetMode);
    });
    $('snapshot-list').addEventListener('click', (e) => {
      const delBtn = e.target.closest('[data-delete-snap]');
      if (delBtn) {
        requestDeleteSnapshot(delBtn.dataset.deleteSnap);
        return;
      }
      const card = e.target.closest('.snapshot-card[data-snap-id]');
      if (card) {
        openSnapshotDetailModal(card.dataset.snapId);
      }
    });

    // Ajustes
    $('toggle-dark-mode').addEventListener('change', (e) => toggleTheme(e.target.checked));
    $('toggle-discreet-mode').addEventListener('change', (e) => setDiscreetMode(e.target.checked));
    $('toggle-auto-logos').addEventListener('change', async (e) => {
      const targetState = state;
      const prev = targetState.settings.autoLogos;
      const next = Boolean(e.target.checked);
      targetState.settings.autoLogos = next;
      if (!(await persistState())) {
        if (state === targetState) {
          state.settings.autoLogos = prev;
          e.target.checked = prev !== false;
        }
        return;
      }
      if (state !== targetState) return;
      itemModal.clearLogoTimer();
      clearTimeout(folderLogoPreviewTimer);
      folderLogoPreviewTimer = null;
      logos.setExternalEnabled(next);
      renderAll();
      showToast(next ? 'Logos automáticos activados.' : 'Logos externos desactivados (modo 100% local).', 'info');
    });
    const userNameInput = $('input-user-name');
    userNameInput.addEventListener('input', (e) => {
      state.settings.userName = String(e.target.value || '').trim().slice(0, 24);
      userNameDirty = true;
      updateBrandGreeting();
      clearTimeout(userNameSaveTimer);
      userNameSaveTimer = setTimeout(() => {
        flushUserNameSave();
      }, 350);
    });
    userNameInput.addEventListener('blur', (e) => {
      const clean = String(e.target.value || '').trim().slice(0, 24);
      e.target.value = clean;
      state.settings.userName = clean;
      userNameDirty = true;
      flushUserNameSave();
      updateBrandGreeting();
    });

    // Ajustes -> Asistente IA
    $('toggle-ai-enabled')?.addEventListener('change', async (e) => {
      if (guardNotDemoMode()) {
        e.target.checked = Boolean(state.settings.ai?.enabled);
        return;
      }
      const targetState = state;
      if (!targetState.settings.ai) targetState.settings.ai = storage.createDefaultAiSettings();
      const prev = Boolean(targetState.settings.ai.enabled);
      const next = Boolean(e.target.checked);
      targetState.settings.ai.enabled = next;
      if (!next && aiChat?.abortActiveTurn) {
        aiChat.abortActiveTurn();
      }
      if (!(await persistState())) {
        if (state === targetState) {
          state.settings.ai.enabled = prev;
          e.target.checked = prev;
        }
        return;
      }
      if (state !== targetState) return;
      syncAiNavVisibility();
      renderSettingsView();
      if (next && !state.settings.ai.apiKey && !(state.settings.ai.dualKeysEnabled && state.settings.ai.apiKey2) && aiChat) {
        aiChat.openSetupModal();
      } else {
        showToast(next ? 'Pestaña IA activada en la barra inferior.' : 'Pestaña IA ocultada.', 'info');
      }
    });

    $('btn-configure-ai')?.addEventListener('click', () => {
      if (aiChat) aiChat.openSetupModal();
    });

    $('btn-clear-ai-history-settings')?.addEventListener('click', () => {
      if (guardNotDemoMode()) return;
      openConfirm({
        title: 'Borrar historial de chats',
        message: 'Se eliminarán todas las conversaciones guardadas en este dispositivo (tus activos no se ven afectados).',
        confirmText: 'Borrar historial',
        danger: true,
        onConfirm: async () => {
          if (aiStore) await aiStore.clearAll();
          if (aiChat) aiChat.clearTransientSession({ resetHistoryFlag: true });
          showToast('Historial de chats eliminado.', 'info');
        }
      });
    });

    // Ajustes -> Seguridad
    $('toggle-app-lock').addEventListener('change', async (e) => {
      if (guardNotDemoMode()) {
        e.target.checked = auth.isLockEnabled();
        return;
      }
      if (securityToggleBusy) {
        e.target.checked = auth.isLockEnabled();
        return;
      }
      if (e.target.checked) {
        e.target.checked = false;
        lockUI.openLockPinMode('setup-first');
      } else {
        e.target.checked = true;
        securityToggleBusy = true;
        const mySeq = hydrationSeq;
        try {
          if (auth.hasBiometric() && auth.isBiometricSupported()) {
            const ok = await auth.authenticateBiometric();
            if (demoMode || !appHydrated || mySeq !== hydrationSeq) return;
            if (ok) {
              const disabledOk = await decryptAndDisableLock();
              if (disabledOk && !demoMode && appHydrated && mySeq === hydrationSeq) {
                renderSettingsView();
                showToast('Bloqueo y cifrado local desactivados.', 'info');
              }
              return;
            }
          }
          if (demoMode || !appHydrated || mySeq !== hydrationSeq) return;
          lockUI.openLockPinMode('disable-verify');
        } finally {
          securityToggleBusy = false;
        }
      }
    });

    $('toggle-faceid').addEventListener('change', async (e) => {
      if (guardNotDemoMode()) {
        e.target.checked = auth.hasBiometric();
        return;
      }
      if (securityToggleBusy) {
        e.target.checked = auth.hasBiometric();
        return;
      }
      securityToggleBusy = true;
      const mySeq = hydrationSeq;
      try {
        if (e.target.checked) {
          const res = await auth.registerBiometric();
          if (demoMode || !appHydrated || mySeq !== hydrationSeq) return;
          if (res.ok) {
            showToast('Face ID activado y vinculado al cifrado AES-256.', 'success');
          } else if (res.needsSecondStep && res.pendingBio) {
            e.target.checked = false;
            lockUI.openBioPrfConfirmStep(res.pendingBio);
            return;
          } else {
            e.target.checked = false;
            showToast(res.reason, 'error');
          }
          renderSettingsView();
        } else {
          e.target.checked = true;
          if (auth.hasBiometric() && auth.isBiometricSupported()) {
            const ok = await auth.authenticateBiometric();
            if (demoMode || !appHydrated || mySeq !== hydrationSeq) return;
            if (ok) {
              auth.removeBiometric();
              renderSettingsView();
              showToast('Face ID desactivado. Tus datos siguen cifrados con tu PIN.', 'info');
              return;
            }
          }
          if (demoMode || !appHydrated || mySeq !== hydrationSeq) return;
          lockUI.openLockPinMode('disable-bio-verify');
        }
      } finally {
        securityToggleBusy = false;
      }
    });

    $('btn-change-pin').addEventListener('click', () => {
      if (guardNotDemoMode()) return;
      lockUI.openLockPinMode('change-verify');
    });

    $('toggle-hide-background')?.addEventListener('change', async (e) => {
      if (guardNotDemoMode()) {
        e.target.checked = state.settings.hideOnBackground !== false;
        return;
      }
      const targetState = state;
      const prev = targetState.settings.hideOnBackground;
      const next = Boolean(e.target.checked);
      targetState.settings.hideOnBackground = next;
      if (!(await persistState())) {
        if (state === targetState) {
          state.settings.hideOnBackground = prev;
          e.target.checked = prev !== false;
        }
        return;
      }
      if (state !== targetState) return;
      if (!next) setPrivacyCurtain(false);
      showToast(
        next ? 'Ocultación en segundo plano activada.' : 'Ocultación en segundo plano desactivada.',
        'info'
      );
    });

    // Copias de seguridad y recuperación
    $('btn-export-backup').addEventListener('click', openExportModal);
    $('toggle-export-encrypt')?.addEventListener('change', (e) => {
      const show = Boolean(e.target.checked);
      $('export-password-fields')?.classList.toggle('hidden', !show);
      if (show) setTimeout(() => $('export-password')?.focus(), 60);
    });
    $('btn-confirm-export')?.addEventListener('click', submitExportForm);
    $('form-export')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitExportForm();
    });

    $('btn-import-backup').addEventListener('click', () => {
      if (guardNotDemoMode()) return;
      $('input-import-file').click();
    });
    $('input-import-file').addEventListener('change', handleImportFile);
    $('btn-confirm-import-password')?.addEventListener('click', submitImportPasswordForm);
    $('form-import-password')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitImportPasswordForm();
    });

    $('btn-download-corrupt')?.addEventListener('click', () => {
      const raw = pendingCorruptRaw || storage.getCorruptBackupRaw() || '';
      storage.downloadTextFile(`mipatrimonio_v2_recuperacion_${utils.getTodayISO()}.txt`, raw, 'text/plain');
      showToast('Archivo de recuperación descargado.', 'success');
    });
    $('btn-reset-corrupt')?.addEventListener('click', async () => {
      if (resettingCorrupt) return;
      resettingCorrupt = true;
      const btn = $('btn-reset-corrupt');
      if (btn) btn.disabled = true;
      try {
        const prevState = state;
        const nextState = storage.createDefaultState();
        state = nextState;
        if (await persistState()) {
          if (state !== nextState) return;
          storage.clearCorruptBackup();
          pendingCorruptRaw = null;
          itemModal.invalidateTotalsCache();
          comparator.reset();
          expandedGroups.clear();
          if (subscriptions) subscriptions.resetUiState();
          applyTheme(state.settings.theme);
          logos.setExternalEnabled(state.settings.autoLogos !== false);
          closeModal('modal-corrupt-recovery');
          renderAll();
          showToast('Almacenamiento reiniciado.', 'info');
        } else if (state === nextState) {
          state = prevState;
        }
      } finally {
        resettingCorrupt = false;
        if (btn) btn.disabled = false;
      }
    });

    $('btn-reset-data').addEventListener('click', () => {
      if (guardNotDemoMode()) return;
      openConfirm({
        title: 'Borrar todos los datos',
        message: 'Se eliminarán todos tus activos, pasivos y snapshots de este navegador. Te recomendamos exportar una copia antes.',
        confirmText: 'Borrar todo',
        danger: true,
        onConfirm: async () => {
          const prevState = state;
          const prevSettings = { ...state.settings };
          const nextState = storage.createDefaultState();
          nextState.settings = prevSettings;
          state = nextState;
          if (!(await persistState())) {
            if (state === nextState) state = prevState;
            return;
          }
          if (state !== nextState) return;
          storage.clearLegacyV1Data();
          storage.clearCorruptBackup();
          if (aiStore) await aiStore.clearAll();
          if (aiChat) aiChat.clearTransientSession({ resetHistoryFlag: true });
          logos.clearCache();
          itemModal.invalidateTotalsCache();
          comparator.reset();
          expandedGroups.clear();
          if (subscriptions) subscriptions.resetUiState();
          renderAll();
          showToast('Datos restablecidos.', 'info');
        }
      });
    });

    // Eventos de módulos especializados
    itemModal.bindEvents();
    if (subscriptions) subscriptions.bindEvents();
    lockUI.bindEvents();
    if (aiChat) aiChat.bindEvents();

    // Modal Personalizar Carpeta
    $('folder-input-logo').addEventListener('input', () => updateFolderModalLogoPreview(false));
    $('btn-save-folder').addEventListener('click', submitFolderCustomizeForm);
    $('form-folder').addEventListener('submit', (e) => {
      e.preventDefault();
      submitFolderCustomizeForm();
    });
    $('btn-reset-folder').addEventListener('click', resetFolderCustomize);

    // Modal Objetivo
    $('btn-save-goal').addEventListener('click', submitGoalForm);
    $('form-goal').addEventListener('submit', (e) => {
      e.preventDefault();
      submitGoalForm();
    });

    // Modal Snapshot
    $('btn-save-snapshot').addEventListener('click', submitSnapshotForm);
    $('form-snapshot').addEventListener('submit', (e) => {
      e.preventDefault();
      submitSnapshotForm();
    });

    // Modal Confirmación
    $('btn-confirm-cancel').addEventListener('click', () => {
      confirmCallback = null;
      closeModal('modal-confirm');
    });
    $('btn-confirm-ok').addEventListener('click', async () => {
      const cb = confirmCallback;
      confirmCallback = null;
      closeModal('modal-confirm', { deferSwReload: true });
      try {
        if (cb) await cb();
      } finally {
        checkPendingSwReload();
      }
    });

    // Cierre de modales (botón cerrar + clic en fondo)
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay && overlay.id !== 'modal-corrupt-recovery') closeModal(overlay.id);
      });
    });

    document.addEventListener('keydown', (e) => {
      if (lockUI.handleKeydown(e)) return;
      if (e.key === 'Escape') {
        const confirmModal = $('modal-confirm');
        if (confirmModal && confirmModal.classList.contains('is-open')) {
          closeModal('modal-confirm');
          return;
        }
        document.querySelectorAll('.modal-overlay.is-open').forEach((m) => {
          if (m.id !== 'modal-corrupt-recovery') closeModal(m.id);
        });
      }
    });
  }
})();
