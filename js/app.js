(() => {
  const MP = window.MiPatrimonio;
  const { utils, logos, storage, auth, charts } = MP;

  let state = storage.createDefaultState();
  let activeView = 'resumen';
  let activeFilter = 'all';
  let searchQuery = '';

  // Carpetas desplegadas en la sesión actual (claves: "catKey::groupKey")
  const expandedGroups = new Set();

  // Control independiente del botón "Personalizar carpeta" dentro del desplegable
  // (poner en false para dejar solo el gesto de mantener pulsado 1s sin romper nada)
  const SHOW_FOLDER_EDIT_BUTTON = true;

  // Contexto de la carpeta abierta en #modal-folder
  let activeFolderEdit = null;
  let folderLogoPreviewTimer = null;

  // Selección del comparador de snapshots en Histórico
  let compareFromId = '';
  let compareToId = '__TODAY__';

  const SORT_SHORT_LABELS = {
    'value-desc': '⇅ Mayor',
    'value-asc': '⇅ Menor',
    'name-asc': '⇅ A–Z',
    'date-desc': '⇅ Reciente',
    'created-asc': '⇅ Creación',
    'roi-desc': '⇅ Rentab.'
  };

  const DEBT_FREQ_LABELS = {
    semanal: { label: 'Semanal', suffix: '/sem.', monthlyFactor: 52 / 12 },
    quincenal: { label: 'Quincenal', suffix: '/15d', monthlyFactor: 26 / 12 },
    mensual: { label: 'Mensual', suffix: '/mes', monthlyFactor: 1 },
    trimestral: { label: 'Trimestral', suffix: '/trim.', monthlyFactor: 1 / 3 },
    semestral: { label: 'Semestral', suffix: '/6m', monthlyFactor: 1 / 6 },
    anual: { label: 'Anual', suffix: '/año', monthlyFactor: 1 / 12 },
    unico: { label: 'Pago único', suffix: '', monthlyFactor: 0 }
  };

  const AUTO_LOCK_IDLE_MS = 60 * 1000;
  const MAX_IMPORT_FILE_BYTES = Math.round(4.5 * 1024 * 1024);

  let appHydrated = false;
  let backgroundedAt = 0;
  let lockoutTimer = null;
  let pendingEncryptedImportText = null;
  let pendingCorruptRaw = null;
  let pendingSwReload = false;

  function formatDebtQuota(amount, freq, discreet) {
    const meta = freq ? DEBT_FREQ_LABELS[freq] : null;
    if (amount > 0) {
      const amtStr = utils.formatCurrency(amount, discreet);
      if (meta && meta.suffix) return `${amtStr}${meta.suffix}`;
      if (freq === 'unico') return `Pago único: ${amtStr}`;
      return `Cuota: ${amtStr}`;
    }
    return meta ? meta.label : '';
  }

  // Estado del modal de confirmación reutilizable
  let confirmCallback = null;

  // Etiqueta manual elegida en el modal de añadir/editar ('' = Automático)
  let selectedManualTag = '';

  // Dirección de operación en Deudas y Préstamos ('pagar' | 'cobrar')
  let selectedDebtDirection = 'pagar';

  // Controla si el usuario ha cambiado manualmente la fecha en el modal
  let dateManuallyEdited = false;

  // Temporizadores de vista previa de logo y foco en modal
  let logoPreviewTimer = null;
  let itemModalFocusTimer = null;

  // Estado del sistema de seguridad Estilo Revolut
  let lockMode = null; // unlock | setup-first | setup-confirm | disable-verify | disable-bio-verify | change-verify | change-new | change-confirm
  let lockPinBuffer = '';
  let lockPinDraft = '';
  let lockTargetLength = 4;
  let faceIdBusy = false;
  let pinBusy = false;
  let lockTransitionTimer = null;
  let lockShakeTimer = null;

  const PIN_LENGTH_HINTS = {
    4: {
      tone: 'is-warn',
      text: '⚡ Más rápido · Aviso: seguridad básica (10.000 combinaciones)'
    },
    5: {
      tone: 'is-neutral',
      text: 'Equilibrado · 100.000 combinaciones'
    },
    6: {
      tone: 'is-good',
      text: '✓ Recomendado · Buen equilibrio entre rapidez y seguridad'
    },
    7: {
      tone: 'is-strong',
      text: '🛡️ Muy seguro · 10 millones de combinaciones'
    },
    8: {
      tone: 'is-max',
      text: '🛡️ Máxima seguridad (100M comb.) · Aviso: asegúrate de recordarlo bien'
    }
  };
  let heroOutOfView = false;
  let headerScrollRaf = 0;

  const $ = (id) => document.getElementById(id);

  // =========================================================================
  // Inicialización
  // =========================================================================
  function hydrateAppFromStorage() {
    const loaded = storage.loadState();
    state = loaded.state;
    appHydrated = true;

    logos.setExternalEnabled(state.settings.autoLogos !== false);
    applyTheme(state.settings.theme);
    renderAll();

    if (loaded.corrupted) {
      pendingCorruptRaw = loaded.corruptRaw || storage.getCorruptBackupRaw() || '';
      openModal('modal-corrupt-recovery');
      return;
    }

    if (loaded.migratedFromV1) {
      showToast('Datos de MiPatrimonio V1 migrados automáticamente.', 'success');
    } else if (loaded.migrationSaveFailed) {
      showToast('Datos V1 cargados, pero el almacenamiento local está lleno.', 'error');
    }
  }

  function clearLockTimers() {
    clearTimeout(lockTransitionTimer);
    clearTimeout(lockShakeTimer);
    lockTransitionTimer = null;
    lockShakeTimer = null;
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
    clearTimeout(logoPreviewTimer);
    clearTimeout(folderLogoPreviewTimer);
    clearLockTimers();
    setPrivacyCurtain(false);
    logos.setExternalEnabled(false);
    state = storage.createDefaultState();
    appHydrated = false;
    expandedGroups.clear();
    searchQuery = '';
    pendingEncryptedImportText = null;
    pendingCorruptRaw = null;
    lockPinBuffer = '';
    lockPinDraft = '';
    pinBusy = false;

    document.querySelectorAll('.modal-overlay.is-open').forEach((m) => closeModal(m.id));
    ['form-item', 'form-folder', 'form-goal', 'form-snapshot', 'form-export', 'form-import-password'].forEach((id) => {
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
    ['list-cuentas', 'list-inversiones', 'list-otros', 'list-vivienda', 'list-pasivos', 'summary-chart', 'history-chart', 'snapshot-list', 'snapshot-detail-body', 'compare-hero', 'compare-categories', 'compare-movers'].forEach((id) => {
      const el = $(id);
      if (el) el.innerHTML = '';
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    initHeaderScrollObserver();
    updateNetworkStatus();

    if (auth.isLockEnabled()) {
      // No cargar ni renderizar datos financieros hasta completar el desbloqueo
      openLockForUnlock();
    } else {
      document.documentElement.classList.remove('is-app-locked');
      hydrateAppFromStorage();
    }

    registerServiceWorker();
  });

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return;
        const anyBlockingOverlay = Boolean(document.querySelector('.modal-overlay.is-open, .lock-gate.is-open'));
        if (anyBlockingOverlay) {
          pendingSwReload = true;
          showToast('Nueva versión lista: se actualizará al cerrar el panel actual.', 'info');
          return;
        }
        reloading = true;
        window.location.reload();
      });
      navigator.serviceWorker.register('./sw.js')
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {});
    }
  }

  // =========================================================================
  // Toast & Modales Genéricos
  // =========================================================================
  function showToast(message, type = 'info') {
    const container = $('toast-container');
    if (!container) return;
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

  function persistState() {
    const ok = storage.saveState(state);
    if (!ok) {
      showToast('No se pudieron guardar los cambios: almacenamiento lleno o restringido.', 'error');
    }
    return ok;
  }

  function cloneState(src) {
    return JSON.parse(JSON.stringify(src));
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

  function closeModal(id) {
    if (id === 'modal-item') {
      clearTimeout(itemModalFocusTimer);
      itemModalFocusTimer = null;
    }
    if (id === 'modal-confirm') {
      confirmCallback = null;
    }
    if (id === 'modal-import-password') {
      pendingEncryptedImportText = null;
      const pw = $('import-password');
      if (pw) pw.value = '';
    }
    if (id === 'modal-export') {
      const p1 = $('export-password');
      const p2 = $('export-password-confirm');
      if (p1) p1.value = '';
      if (p2) p2.value = '';
    }
    const el = $(id);
    if (el) {
      el.classList.remove('is-open');
      syncModalBodyLock();
    }
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    if (pendingSwReload && !document.querySelector('.modal-overlay.is-open, .lock-gate.is-open')) {
      pendingSwReload = false;
      window.location.reload();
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
  // Tema, Modo Discreto y Red
  // =========================================================================
  function applyTheme(theme) {
    const cleanTheme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', cleanTheme);
    try { localStorage.setItem(storage.THEME_KEY, cleanTheme); } catch {}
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
    const header = $('app-header');
    if (!header) return;
    const showCompact = activeView === 'resumen' && heroOutOfView;
    header.classList.toggle('is-scrolled', showCompact);
    const scrolledBox = header.querySelector('.brand-scrolled');
    if (scrolledBox) scrolledBox.setAttribute('aria-hidden', String(!showCompact));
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
    document.addEventListener('scroll', scheduleCheck, { passive: true });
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
  // Navegación
  // =========================================================================
  function switchView(viewName) {
    activeView = viewName;
    document.querySelectorAll('.view-panel').forEach((p) => {
      p.classList.toggle('is-active', p.dataset.view === viewName);
    });
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.nav === viewName);
    });

    if (viewName === 'resumen') renderSummaryView();
    if (viewName === 'historico') renderHistoryView();
    if (viewName === 'ajustes') renderSettingsView();
    checkHeaderScroll();
  }

  // =========================================================================
  // Renderizado Completo
  // =========================================================================
  function renderAll() {
    updateHeaderDiscreetButton();
    updateBrandGreeting();
    renderSummaryView();
    renderHistoryView();
    renderSettingsView();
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

  function buildEvolutionSeries(currentNetWorth) {
    const sortedAsc = [...state.snapshots].sort((a, b) => {
      const byDate = String(a.date).localeCompare(String(b.date));
      return byDate !== 0 ? byDate : String(a.id).localeCompare(String(b.id));
    });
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

  function renderSummaryView() {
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

    // Gráfica de evolución (Estilo A, sin filtros 1M/3M)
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

    const roundedPcts = summary.pctRounded || {
      cuentas: Math.round(summary.pctCuentas),
      inversiones: Math.round(summary.pctInversiones),
      otros: Math.round(summary.pctOtros),
      vivienda: Math.round(summary.pctVivienda)
    };
    $('pct-cuentas').textContent = `${roundedPcts.cuentas}%`;
    $('pct-inversiones').textContent = `${roundedPcts.inversiones}%`;
    $('pct-otros').textContent = `${roundedPcts.otros}%`;
    $('pct-vivienda').textContent = `${roundedPcts.vivienda}%`;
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

    // Tarjeta Objetivo (Estilo A)
    $('goal-title-display').textContent = state.goal.title || 'Objetivo de Patrimonio';
    $('goal-target-display').textContent = utils.formatCurrency(summary.goalTarget, discreet);
    $('goal-pct-display').textContent = `${Math.round(summary.goalPct)}%`;
    $('goal-progress-fill').style.width = `${summary.goalPct.toFixed(1)}%`;
    $('goal-remaining-display').textContent = summary.goalRemaining > 0
      ? `Faltan ${utils.formatCurrency(summary.goalRemaining, discreet)}`
      : '¡Objetivo alcanzado!';

    // Listas por categoría (Estilo B)
    renderCategoryLists(summary, discreet);
  }

  function getCategorySort(catKey) {
    if (!state.settings.categorySorts) {
      state.settings.categorySorts = storage.createDefaultCategorySorts();
    }
    return state.settings.categorySorts[catKey] || 'value-desc';
  }

  function syncCategorySortControls() {
    document.querySelectorAll('[data-cat-sort]').forEach((sel) => {
      const catKey = sel.dataset.catSort;
      const mode = getCategorySort(catKey);
      sel.value = mode;
      const labelEl = $(`sort-label-${catKey}`);
      if (labelEl) {
        labelEl.textContent = SORT_SHORT_LABELS[mode] || '⇅ Mayor';
      }
    });
  }

  function getItemRoiPct(item) {
    if (item.category === 'pasivos' || !(item.originalCost > 0)) return null;
    return ((item.value - item.originalCost) / item.originalCost) * 100;
  }

  function compareEntries(a, b, mode) {
    if (mode === 'value-desc') return b.totalValue - a.totalValue;
    if (mode === 'value-asc') return a.totalValue - b.totalValue;
    if (mode === 'name-asc') return a.sortName.localeCompare(b.sortName, 'es');
    if (mode === 'date-desc') return String(b.latestDate || '').localeCompare(String(a.latestDate || ''));
    if (mode === 'created-asc') return a.createdOrder - b.createdOrder;
    if (mode === 'roi-desc') {
      const aHas = a.roiPct !== null;
      const bHas = b.roiPct !== null;
      if (aHas && bHas) return b.roiPct - a.roiPct;
      if (aHas) return -1;
      if (bHas) return 1;
      return b.totalValue - a.totalValue;
    }
    return b.totalValue - a.totalValue;
  }

  function buildCategoryEntries(indexedItems, catKey, customTags, groupOverrides = state.groupOverrides) {
    const buckets = new Map();
    const singles = [];

    indexedItems.forEach(({ item, origIndex }) => {
      const tagLabel = utils.getItemTagLabel(item, customTags);
      const canGroup = item.groupByTag !== false && Boolean(tagLabel);
      if (!canGroup) {
        singles.push({ item, origIndex, tagLabel });
        return;
      }

      const normTag = utils.normalizeText(tagLabel).trim();
      const dirSuffix = catKey === 'pasivos' ? `::${item.direction === 'cobrar' ? 'cobrar' : 'pagar'}` : '';
      const key = `${normTag}${dirSuffix}`;
      if (!buckets.has(key)) {
        buckets.set(key, { key, label: tagLabel, direction: item.direction === 'cobrar' ? 'cobrar' : 'pagar', entries: [] });
      }
      buckets.get(key).entries.push({ item, origIndex, tagLabel });
    });

    const result = [];

    const makeItemEntry = ({ item, origIndex }) => ({
      type: 'item',
      item,
      sortName: item.name,
      totalValue: Number(item.value) || 0,
      latestDate: item.date || '',
      createdOrder: item.createdAt || (origIndex + 1),
      roiPct: getItemRoiPct(item)
    });

    singles.forEach((s) => result.push(makeItemEntry(s)));

    buckets.forEach((bucket) => {
      if (bucket.entries.length < 2) {
        result.push(makeItemEntry(bucket.entries[0]));
        return;
      }

      const isPortfolioCat = storage.isPortfolioCategory(catKey);
      let totalValueC = 0;
      let totalWeightedValueC = 0;
      let totalCostC = 0;
      let totalValWithCostC = 0;
      let totalInstallmentC = 0;
      let totalMonthlyInstallment = 0;
      const installmentFreqs = new Set();
      let furthestDueDate = '';
      let latestDate = '';
      let minCreatedOrder = Infinity;
      let hasAnyNotes = false;

      bucket.entries.forEach(({ item, origIndex }) => {
        const valC = utils.toCents(item.value);
        totalValueC += valC;
        if (isPortfolioCat && item.includeInPortfolio !== false) {
          totalWeightedValueC += valC;
        }
        if (catKey !== 'pasivos' && item.originalCost > 0) {
          totalCostC += utils.toCents(item.originalCost);
          totalValWithCostC += valC;
        }
        if (catKey === 'pasivos') {
          if (item.installmentAmount > 0) {
            totalInstallmentC += utils.toCents(item.installmentAmount);
            const freq = item.paymentFrequency || '';
            installmentFreqs.add(freq);
            const factor = DEBT_FREQ_LABELS[freq]?.monthlyFactor ?? 0;
            if (factor > 0) {
              totalMonthlyInstallment += item.installmentAmount * factor;
            }
          }
          if (item.dueDate && String(item.dueDate) > furthestDueDate) {
            furthestDueDate = String(item.dueDate);
          }
        }
        if (item.date && String(item.date) > latestDate) {
          latestDate = String(item.date);
        }
        const ord = item.createdAt || (origIndex + 1);
        if (ord < minCreatedOrder) minCreatedOrder = ord;
        if (item.notes) hasAnyNotes = true;
      });

      const totalValue = utils.fromCents(totalValueC);
      const totalWeightedValue = utils.fromCents(totalWeightedValueC);
      const totalCost = utils.fromCents(totalCostC);
      const totalValWithCost = utils.fromCents(totalValWithCostC);
      const totalInstallmentAmount = utils.fromCents(totalInstallmentC);
      const commonInstallmentFreq = installmentFreqs.size === 1 ? [...installmentFreqs][0] : null;
      const roiPct = totalCost > 0 ? ((totalValWithCost - totalCost) / totalCost) * 100 : null;
      const groupKey = `${catKey}::${bucket.key}`;
      const customDisplayName = groupOverrides?.[groupKey]?.name || '';

      result.push({
        type: 'group',
        groupKey,
        label: bucket.label,
        sortName: customDisplayName || bucket.label,
        direction: bucket.direction,
        indexedItems: bucket.entries,
        totalValue,
        totalWeightedValue,
        totalCost,
        totalValWithCost,
        totalInstallmentAmount,
        commonInstallmentFreq,
        totalMonthlyInstallment: utils.roundMoney(totalMonthlyInstallment),
        roiPct,
        furthestDueDate,
        latestDate,
        createdOrder: minCreatedOrder,
        hasAnyNotes
      });
    });

    return result;
  }

  function createItemCardElement(item, catKey, catMeta, summary, discreet, opts = {}) {
    const readOnly = Boolean(opts.readOnly);
    const row = document.createElement(readOnly ? 'div' : 'button');
    if (!readOnly) {
      row.type = 'button';
      row.addEventListener('click', () => openItemModal(item.id));
    }
    row.className = readOnly ? 'fintech-row is-readonly' : 'fintech-row';

    let badgeHtml = '';
    let valueClass = '';
    let valueStr = utils.formatCurrency(item.value, discreet);
    let iconClass = catKey;

    if (catKey === 'pasivos') {
      const isReceivable = item.direction === 'cobrar';
      if (isReceivable) {
        iconClass = 'pasivos-cobrar';
        valueClass = 'is-positive';
        valueStr = `+${utils.formatCurrency(item.value, discreet)}`;
        badgeHtml = `<span class="roi-chip is-positive">A cobrar</span>`;
      } else {
        valueClass = 'is-liability';
        valueStr = `-${utils.formatCurrency(item.value, discreet)}`;
        badgeHtml = `<span class="roi-chip is-negative">A pagar</span>`;
      }
    } else if (item.originalCost > 0) {
      const diff = utils.fromCents(utils.toCents(item.value) - utils.toCents(item.originalCost));
      const pct = (diff / item.originalCost) * 100;
      const cls = diff >= 0 ? 'is-positive' : 'is-negative';
      badgeHtml = `<span class="roi-chip tabular ${cls}">${utils.formatSignedCurrency(diff, discreet)} (${utils.formatSignedPercent(pct)})</span>`;
    }

    const tickerInline = item.ticker
      ? `<span class="ticker-inline tabular">$${utils.escapeHtml(item.ticker)}</span><span class="sub-sep" aria-hidden="true">·</span>`
      : '';
    const noteTooltip = discreet ? 'Nota oculta en modo discreto' : item.notes;
    const noteIndicator = item.notes
      ? `<span class="note-indicator" title="${utils.escapeHtml(noteTooltip)}" aria-label="Tiene nota"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg></span>`
      : '';

    const isPortfolioCat = storage.isPortfolioCategory(catKey);
    const isWeighted = isPortfolioCat && item.includeInPortfolio !== false && summary.portfolioTotal > 0 && item.value > 0;
    const hasShares = catKey === 'inversiones' && item.shares > 0 && item.unitPrice > 0;
    const hasDebtExtras = catKey === 'pasivos' && (
      Boolean(item.paymentFrequency) ||
      item.installmentAmount > 0 ||
      item.interestRate !== undefined ||
      item.originalDebt > 0 ||
      Boolean(item.dueDate)
    );
    const hasHousingExtras = catKey === 'vivienda' && (
      Boolean(item.location) ||
      item.monthlyRent > 0
    );
    const useFooter = isWeighted || hasShares || hasDebtExtras || hasHousingExtras;

    if (useFooter) {
      row.classList.add('has-footer');
      const tagOnly = utils.getItemTagLabel(item, state.customTags?.[catKey] || []);
      const footerParts = [];
      if (isWeighted) {
        const pctStr = utils.formatPercent((item.value / summary.portfolioTotal) * 100);
        footerParts.push(`<strong class="row-footer-weight">${utils.escapeHtml(pctStr)} cartera</strong>`);
      }
      if (hasShares) {
        const sharesDisplay = discreet ? '**' : Number(item.shares);
        footerParts.push(utils.escapeHtml(`${sharesDisplay} ud × ${utils.formatUnitPrice(item.unitPrice, discreet)}`));
      }
      if (hasHousingExtras) {
        if (item.location) {
          footerParts.push(utils.escapeHtml(item.location));
        }
        if (item.monthlyRent > 0) {
          footerParts.push(utils.escapeHtml(`${utils.formatCurrency(item.monthlyRent, discreet)}/mes`));
        }
      }
      if (hasDebtExtras) {
        const quotaText = formatDebtQuota(item.installmentAmount, item.paymentFrequency, discreet);
        if (quotaText) {
          footerParts.push(`<strong class="row-footer-weight">${utils.escapeHtml(quotaText)}</strong>`);
        }
        if (item.interestRate !== undefined) {
          const taeCls = item.interestRate === 0 ? 'debt-tae-zero' : 'debt-tae-cost';
          footerParts.push(`<span class="${taeCls}">${utils.escapeHtml(utils.formatTae(item.interestRate))}</span>`);
        }
        if (item.originalDebt > 0 && item.originalDebt >= item.value) {
          const paidPct = Math.round(((item.originalDebt - item.value) / item.originalDebt) * 100);
          footerParts.push(utils.escapeHtml(`${paidPct}% pagado`));
        }
        if (item.dueDate) {
          footerParts.push(utils.escapeHtml(`Fin: ${utils.formatMonthYearShort(item.dueDate)}`));
        }
      }
      if (item.date && !hasDebtExtras && !(item.location && item.monthlyRent > 0)) {
        footerParts.push(utils.escapeHtml(utils.formatDateES(item.date)));
      }

      row.innerHTML = `
        <div class="row-main">
          <div class="row-left">
            <div class="row-icon-slot"></div>
            <div class="row-info">
              <span class="row-name">${utils.escapeHtml(item.name)}</span>
              <div class="row-sub-wrap">
                ${tickerInline}
                <span class="row-sub">${utils.escapeHtml(tagOnly)}</span>
              </div>
            </div>
          </div>
          <div class="row-right">
            <span class="row-value tabular ${valueClass}">${valueStr}</span>
            ${badgeHtml}
          </div>
        </div>
        <div class="row-footer tabular">
          <span class="row-footer-text">${footerParts.join(' · ')}</span>
          ${noteIndicator}
        </div>
      `;
    } else {
      row.innerHTML = `
        <div class="row-left">
          <div class="row-icon-slot"></div>
          <div class="row-info">
            <span class="row-name">${utils.escapeHtml(item.name)}</span>
            <div class="row-sub-wrap">
              ${tickerInline}
              <span class="row-sub">${utils.escapeHtml(utils.getItemSubtitle(item, discreet, state.customTags?.[catKey] || []))}</span>
              ${noteIndicator}
            </div>
          </div>
        </div>
        <div class="row-right">
          <span class="row-value tabular ${valueClass}">${valueStr}</span>
          ${badgeHtml}
        </div>
      `;
    }

    const iconEl = logos.renderIconElement(item, catMeta, iconClass, {
      customTags: state.customTags?.[catKey] || [],
      autoLogos: state.settings.autoLogos !== false
    });
    row.querySelector('.row-icon-slot').replaceWith(iconEl);
    return row;
  }

  function createFolderCardElement(group, catKey, catMeta, summary, discreet, sortMode, forceOpen, opts = {}) {
    const readOnly = Boolean(opts.readOnly);
    const overridesSource = opts.groupOverrides || state.groupOverrides || {};
    const isOpen = readOnly ? Boolean(forceOpen) : (forceOpen || expandedGroups.has(group.groupKey));
    const card = document.createElement('div');
    card.className = `folder-card${isOpen ? ' is-open' : ''}`;

    let badgeHtml = '';
    let valueClass = '';
    let valueStr = utils.formatCurrency(group.totalValue, discreet);
    let iconClass = catKey;

    if (catKey === 'pasivos') {
      if (group.direction === 'cobrar') {
        iconClass = 'pasivos-cobrar';
        valueClass = 'is-positive';
        valueStr = `+${utils.formatCurrency(group.totalValue, discreet)}`;
        badgeHtml = `<span class="roi-chip is-positive">A cobrar</span>`;
      } else {
        valueClass = 'is-liability';
        valueStr = `-${utils.formatCurrency(group.totalValue, discreet)}`;
        badgeHtml = `<span class="roi-chip is-negative">A pagar</span>`;
      }
    } else if (group.totalCost > 0) {
      const diff = utils.fromCents(utils.toCents(group.totalValWithCost) - utils.toCents(group.totalCost));
      const pct = (diff / group.totalCost) * 100;
      const cls = diff >= 0 ? 'is-positive' : 'is-negative';
      badgeHtml = `<span class="roi-chip tabular ${cls}">${utils.formatSignedCurrency(diff, discreet)} (${utils.formatSignedPercent(pct)})</span>`;
    }

    const countNoun = catKey === 'cuentas' ? 'cuentas' : (catKey === 'pasivos' ? 'operaciones' : 'activos');
    const footerParts = [];
    if (group.totalWeightedValue > 0 && summary.portfolioTotal > 0) {
      const pctStr = utils.formatPercent((group.totalWeightedValue / summary.portfolioTotal) * 100);
      footerParts.push(`<strong class="row-footer-weight">${utils.escapeHtml(pctStr)} cartera</strong>`);
    }
    if (catKey === 'pasivos' && group.totalInstallmentAmount > 0) {
      let quotaSummary = '';
      if (group.commonInstallmentFreq !== null) {
        const suffix = DEBT_FREQ_LABELS[group.commonInstallmentFreq]?.suffix || '';
        quotaSummary = `Cuotas: ${utils.formatCurrency(group.totalInstallmentAmount, discreet)}${suffix}`;
      } else if (group.totalMonthlyInstallment > 0) {
        quotaSummary = `Cuotas: ~${utils.formatCurrency(group.totalMonthlyInstallment, discreet)}/mes`;
      } else {
        quotaSummary = `Cuotas: ${utils.formatCurrency(group.totalInstallmentAmount, discreet)}`;
      }
      footerParts.push(`<strong class="row-footer-weight">${utils.escapeHtml(quotaSummary)}</strong>`);
    }
    if (catKey === 'pasivos' && group.furthestDueDate) {
      footerParts.push(utils.escapeHtml(`Fin: ${utils.formatMonthYearShort(group.furthestDueDate)}`));
    } else if (group.latestDate) {
      footerParts.push(utils.escapeHtml(utils.formatDateES(group.latestDate)));
    }
    if (footerParts.length === 0) {
      footerParts.push('Toca para desplegar');
    }

    const override = overridesSource[group.groupKey] || {};
    const displayLabel = override.name || group.label;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'folder-trigger';
    trigger.setAttribute('aria-expanded', String(isOpen));
    trigger.innerHTML = `
      <div class="row-main">
        <div class="row-left">
          <div class="row-icon-slot"></div>
          <div class="row-info">
            <span class="row-name">${utils.escapeHtml(displayLabel)}</span>
            <div class="folder-count-row">
              <span>${group.indexedItems.length} ${countNoun}</span>
            </div>
          </div>
        </div>
        <div class="row-right">
          <span class="row-value tabular ${valueClass}">${valueStr}</span>
          ${badgeHtml}
        </div>
      </div>
      <div class="folder-footer tabular">
        <span class="row-footer-text">${footerParts.join(' · ')}</span>
        <span class="folder-chevron" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </span>
      </div>
    `;

    const groupItemsRaw = group.indexedItems.map((e) => e.item);
    const groupIconEl = logos.renderGroupIconElement(group.label, groupItemsRaw, catMeta, iconClass, {
      customTags: state.customTags?.[catKey] || [],
      autoLogos: state.settings.autoLogos !== false,
      logoOverride: override.logoQuery || ''
    });
    trigger.querySelector('.row-icon-slot').replaceWith(groupIconEl);

    let longPressFired = false;

    if (!readOnly) {
      const openCustomizeThisFolder = () => {
        openFolderCustomizeModal({
          groupKey: group.groupKey,
          defaultLabel: group.label,
          catKey,
          catMeta,
          iconClass,
          items: groupItemsRaw
        });
      };

      // Disparador 1: Mantener pulsado 1 segundo sobre la carpeta (cancela si hay scroll)
      let pressTimer = null;
      let startX = 0;
      let startY = 0;

      const cancelLongPress = () => {
        if (pressTimer) {
          clearTimeout(pressTimer);
          pressTimer = null;
        }
      };

      trigger.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        longPressFired = false;
        startX = e.clientX;
        startY = e.clientY;
        cancelLongPress();
        pressTimer = setTimeout(() => {
          pressTimer = null;
          longPressFired = true;
          trigger.blur();
          if (navigator.vibrate) navigator.vibrate(15);
          openCustomizeThisFolder();
        }, 1000);
      });

      trigger.addEventListener('pointermove', (e) => {
        if (!pressTimer) return;
        if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
          cancelLongPress();
        }
      });

      trigger.addEventListener('pointerup', cancelLongPress);
      trigger.addEventListener('pointercancel', cancelLongPress);
      trigger.addEventListener('pointerleave', cancelLongPress);
      trigger.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    trigger.addEventListener('click', () => {
      trigger.blur();
      if (longPressFired) {
        longPressFired = false;
        return;
      }
      const nowOpen = !card.classList.contains('is-open');
      card.classList.toggle('is-open', nowOpen);
      trigger.setAttribute('aria-expanded', String(nowOpen));
      if (!readOnly) {
        if (nowOpen) expandedGroups.add(group.groupKey);
        else expandedGroups.delete(group.groupKey);
      }
    });

    const body = document.createElement('div');
    body.className = 'folder-body';

    const childEntries = group.indexedItems
      .map(({ item, origIndex }) => ({
        item,
        sortName: item.name,
        totalValue: Number(item.value) || 0,
        latestDate: item.date || '',
        createdOrder: item.createdAt || (origIndex + 1),
        roiPct: getItemRoiPct(item)
      }))
      .sort((a, b) => compareEntries(a, b, sortMode));

    childEntries.forEach(({ item }) => {
      body.appendChild(createItemCardElement(item, catKey, catMeta, summary, discreet, { readOnly }));
    });

    // Disparador 2 (desacoplado): botón discreto al final del desplegable (solo en vista editable)
    if (!readOnly && SHOW_FOLDER_EDIT_BUTTON) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'folder-edit-btn';
      editBtn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 20h9"></path>
          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
        </svg>
        <span>Personalizar carpeta</span>
      `;
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openFolderCustomizeModal({
          groupKey: group.groupKey,
          defaultLabel: group.label,
          catKey,
          catMeta,
          iconClass,
          items: groupItemsRaw
        });
      });
      body.appendChild(editBtn);
    }

    card.appendChild(trigger);
    card.appendChild(body);
    return card;
  }

  function refreshCategoryLists() {
    const summary = storage.computeSummary(state);
    renderCategoryLists(summary, state.settings.discreetMode);
  }

  function renderCategoryLists(summary, discreet) {
    const query = utils.normalizeText(searchQuery).trim();
    const catKeys = ['cuentas', 'inversiones', 'otros', 'vivienda', 'pasivos'];
    const totalItemsCount = state.items.length;

    syncCategorySortControls();

    // Mostrar/ocultar barra de búsqueda y chips según si existen elementos
    const toolbar = $('toolbar-section');
    if (toolbar) toolbar.classList.toggle('hidden', totalItemsCount === 0);

    // Ocultar chips de filtro para categorías vacías y resetear filtro si su categoría quedó vacía
    catKeys.forEach((catKey) => {
      const hasAny = state.items.some((i) => i.category === catKey);
      const chip = document.querySelector(`[data-filter="${catKey}"]`);
      if (chip) chip.classList.toggle('hidden', !hasAny);
      if (!hasAny && activeFilter === catKey) {
        activeFilter = 'all';
        document.querySelectorAll('[data-filter]').forEach((c) => {
          c.classList.toggle('is-active', c.dataset.filter === 'all');
        });
      }
    });

    let visibleBlocksCount = 0;

    catKeys.forEach((catKey) => {
      const block = $(`block-${catKey}`);
      const listEl = $(`list-${catKey}`);
      const totalEl = $(`total-${catKey}`);
      const catMeta = utils.CATEGORIES[catKey];
      const sortMode = getCategorySort(catKey);

      const rawIndexed = [];
      state.items.forEach((item, origIndex) => {
        if (item.category === catKey) rawIndexed.push({ item, origIndex });
      });

      const customTagsForCat = state.customTags?.[catKey] || [];
      const filteredIndexed = query
        ? rawIndexed.filter(({ item }) => {
            const normName = utils.normalizeText(item.name);
            const normTicker = item.ticker ? utils.normalizeText(`$${item.ticker}`) : '';
            const normTag = utils.normalizeText(utils.getItemTagLabel(item, customTagsForCat));
            const normNotes = item.notes ? utils.normalizeText(item.notes) : '';
            const normLocation = item.location ? utils.normalizeText(item.location) : '';
            const normCatastro = item.cadastralRef ? utils.normalizeText(item.cadastralRef) : '';
            return (
              normName.includes(query) ||
              normTicker.includes(query) ||
              normTag.includes(query) ||
              normNotes.includes(query) ||
              normLocation.includes(query) ||
              normCatastro.includes(query)
            );
          })
        : rawIndexed;

      // Total de la cabecera de sección
      totalEl.classList.remove('is-liability', 'is-positive');
      if (catKey === 'pasivos') {
        const netDebt = summary.pasivosNeto || 0;
        if (netDebt > 0) {
          totalEl.classList.add('is-positive');
          totalEl.textContent = `+${utils.formatCurrency(netDebt, discreet)}`;
        } else if (netDebt < 0) {
          totalEl.classList.add('is-liability');
          totalEl.textContent = `-${utils.formatCurrency(Math.abs(netDebt), discreet)}`;
        } else {
          totalEl.textContent = utils.formatCurrency(0, discreet);
        }
      } else {
        totalEl.textContent = utils.formatCurrency(summary[catKey] || 0, discreet);
      }

      // Ocultar siempre cualquier apartado vacío (o sin coincidencias al filtrar/buscar)
      const matchesFilter = activeFilter === 'all' || activeFilter === catKey;
      const shouldShow = rawIndexed.length > 0 && matchesFilter && filteredIndexed.length > 0;
      block.classList.toggle('is-hidden', !shouldShow);

      if (!shouldShow) {
        listEl.innerHTML = '';
        return;
      }

      visibleBlocksCount += 1;
      listEl.innerHTML = '';

      const entries = buildCategoryEntries(filteredIndexed, catKey, customTagsForCat)
        .sort((a, b) => compareEntries(a, b, sortMode));

      const forceOpen = Boolean(query);
      entries.forEach((entry) => {
        if (entry.type === 'group') {
          listEl.appendChild(createFolderCardElement(entry, catKey, catMeta, summary, discreet, sortMode, forceOpen));
        } else {
          listEl.appendChild(createItemCardElement(entry.item, catKey, catMeta, summary, discreet));
        }
      });
    });

    // Tarjeta de estado vacío global o sin resultados de búsqueda
    const emptyCard = $('empty-portfolio-state');
    if (emptyCard) {
      if (totalItemsCount === 0) {
        emptyCard.classList.remove('hidden');
        $('empty-portfolio-title').textContent = 'Tu patrimonio está vacío';
        $('empty-portfolio-desc').textContent = 'Añade tu primera cuenta, inversión, vivienda o deuda para empezar a ver tus apartados y gráficos.';
        $('btn-empty-add').classList.remove('hidden');
      } else if (visibleBlocksCount === 0) {
        emptyCard.classList.remove('hidden');
        $('empty-portfolio-title').textContent = 'Sin resultados';
        $('empty-portfolio-desc').textContent = 'Ningún elemento coincide con tu búsqueda actual.';
        $('btn-empty-add').classList.add('hidden');
      } else {
        emptyCard.classList.add('hidden');
      }
    }
  }

  function buildLiveComparableSnapshot() {
    const totals = storage.computeTotalsFromItems(state.items);
    return {
      id: '__TODAY__',
      date: utils.getTodayISO(),
      totalNet: totals.totalNet,
      details: {
        cuentas: totals.cuentas,
        inversiones: totals.inversiones,
        otros: totals.otros,
        vivienda: totals.vivienda,
        pasivosPagar: totals.pasivosPagar,
        pasivosCobrar: totals.pasivosCobrar
      },
      items: state.items
    };
  }

  function getComparableSnapshotById(id) {
    if (id === '__TODAY__') return buildLiveComparableSnapshot();
    return state.snapshots.find((s) => s.id === id) || null;
  }

  function diffDaysISO(fromIso, toIso) {
    return utils.diffDaysISO(fromIso, toIso);
  }

  function itemSignedNetValue(it) {
    const val = Number(it.value) || 0;
    if (it.category === 'pasivos' && it.direction !== 'cobrar') return -val;
    return val;
  }

  function renderSnapshotComparator(discreet) {
    const card = $('snapshot-comparator-card');
    if (!card) return;

    if (state.snapshots.length === 0) {
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');
    const fromSel = $('compare-from-select');
    const toSel = $('compare-to-select');
    const liveSnap = buildLiveComparableSnapshot();
    const snaps = state.snapshots; // orden descendente (más reciente primero)

    // Rellenar selectores
    fromSel.innerHTML = snaps
      .map((s) => `<option value="${utils.escapeHtml(s.id)}">${utils.escapeHtml(utils.formatDateES(s.date))}</option>`)
      .join('');

    toSel.innerHTML =
      `<option value="__TODAY__">Actual (Hoy)</option>` +
      snaps
        .map((s) => `<option value="${utils.escapeHtml(s.id)}">${utils.escapeHtml(utils.formatDateES(s.date))}</option>`)
        .join('');

    const validFromIds = new Set(snaps.map((s) => s.id));
    const validToIds = new Set(['__TODAY__', ...snaps.map((s) => s.id)]);

    if (!validFromIds.has(compareFromId) || !validToIds.has(compareToId)) {
      const latest = snaps[0];
      const latestMatchesLive = latest.date === liveSnap.date && Math.abs(latest.totalNet - liveSnap.totalNet) < 0.01;
      if (latestMatchesLive && snaps.length >= 2) {
        compareFromId = snaps[1].id;
        compareToId = snaps[0].id;
      } else {
        compareFromId = latest.id;
        compareToId = '__TODAY__';
      }
    }

    fromSel.value = compareFromId;
    toSel.value = compareToId;

    const fromSnap = getComparableSnapshotById(compareFromId);
    const toSnap = getComparableSnapshotById(compareToId);
    if (!fromSnap || !toSnap) return;

    // Días transcurridos
    const days = diffDaysISO(fromSnap.date, toSnap.date);
    const daysEl = $('compare-days-caption');
    if (daysEl) {
      if (days === 0) daysEl.textContent = 'Mismo día';
      else if (days > 0) daysEl.textContent = `${days} ${days === 1 ? 'día' : 'días'}`;
      else daysEl.textContent = `${Math.abs(days)} ${Math.abs(days) === 1 ? 'día' : 'días'} atrás`;
    }

    // Resumen principal Patrimonio Neto
    const netDiff = utils.fromCents(utils.toCents(toSnap.totalNet) - utils.toCents(fromSnap.totalNet));
    const netPct = fromSnap.totalNet !== 0 ? (netDiff / Math.abs(fromSnap.totalNet)) * 100 : 0;
    const netCls = netDiff > 0 ? 'is-positive' : (netDiff < 0 ? 'is-negative' : 'is-neutral');
    const netPctStr = fromSnap.totalNet !== 0 ? ` (${utils.formatSignedPercent(netPct)})` : '';

    $('compare-hero').innerHTML = `
      <div class="comparator-hero-values">
        <span class="comparator-hero-label">Patrimonio Neto</span>
        <span class="comparator-hero-range tabular">${utils.formatCurrency(fromSnap.totalNet, discreet)} → ${utils.formatCurrency(toSnap.totalNet, discreet)}</span>
      </div>
      <div class="comparator-hero-delta tabular ${netCls}">
        ${utils.formatSignedCurrency(netDiff, discreet)}${netPctStr}
      </div>
    `;

    // Desglose por categoría
    const getDetail = (snap, key) => {
      if (key === 'pasivosPagar') return Number(snap.details?.pasivosPagar ?? snap.details?.pasivos) || 0;
      return Number(snap.details?.[key]) || 0;
    };

    const catDefs = [
      { key: 'cuentas', label: 'Cuentas Bancarias', dot: 'cuentas', isLiability: false },
      { key: 'inversiones', label: 'Inversiones y Bolsa', dot: 'inversiones', isLiability: false },
      { key: 'otros', label: 'Otros Activos', dot: 'otros', isLiability: false },
      { key: 'vivienda', label: 'Vivienda', dot: 'vivienda', isLiability: false },
      { key: 'pasivosCobrar', label: 'Deudas a cobrar', dot: 'cobrar', isLiability: false },
      { key: 'pasivosPagar', label: 'Deudas a pagar', dot: 'pasivos', isLiability: true }
    ];

    const rowsHtml = catDefs
      .map((def) => {
        const vFrom = getDetail(fromSnap, def.key);
        const vTo = getDetail(toSnap, def.key);
        if (vFrom === 0 && vTo === 0) return '';

        // En A pagar, bajar deuda es impacto positivo en el patrimonio neto
        const impact = def.isLiability
          ? utils.fromCents(utils.toCents(vFrom) - utils.toCents(vTo))
          : utils.fromCents(utils.toCents(vTo) - utils.toCents(vFrom));
        const pctBase = vFrom;
        const pct = pctBase > 0 ? ((vTo - vFrom) / pctBase) * 100 : null;
        const cls = impact > 0 ? 'is-positive' : (impact < 0 ? 'is-negative' : 'is-neutral');
        const rangeStr = def.isLiability
          ? `-${utils.formatCurrency(vFrom, discreet)} → -${utils.formatCurrency(vTo, discreet)}`
          : `${utils.formatCurrency(vFrom, discreet)} → ${utils.formatCurrency(vTo, discreet)}`;
        const pctLine = pct !== null
          ? (def.isLiability ? `${utils.formatSignedPercent(pct)} deuda` : utils.formatSignedPercent(pct))
          : (vTo > 0 ? 'Nuevo' : '');

        return `
          <div class="comparator-row">
            <div class="comparator-cat-left">
              <span class="comparator-cat-title">
                <span class="legend-dot ${def.dot}"></span>
                ${utils.escapeHtml(def.label)}
              </span>
              <span class="comparator-cat-sub tabular">${rangeStr}</span>
            </div>
            <div class="comparator-cat-delta tabular ${cls}">
              <strong>${utils.formatSignedCurrency(impact, discreet)}</strong>
              ${pctLine ? `<span>${utils.escapeHtml(pctLine)}</span>` : ''}
            </div>
          </div>
        `;
      })
      .filter(Boolean)
      .join('');

    $('compare-categories').innerHTML = rowsHtml || `<div class="form-helper">Sin diferencias por categoría entre estas dos fechas.</div>`;

    // Mayores cambios por activo (Top 3)
    const moversWrap = $('compare-movers');
    const fromItems = Array.isArray(fromSnap.items) ? fromSnap.items : [];
    const toItems = Array.isArray(toSnap.items) ? toSnap.items : [];

    if (fromItems.length > 0 || toItems.length > 0) {
      const fromMap = new Map();
      const fromByName = new Map();
      fromItems.forEach((it) => {
        fromMap.set(it.id, it);
        const nameKey = `${it.category}::${utils.normalizeText(it.name)}`;
        if (!fromByName.has(nameKey)) fromByName.set(nameKey, []);
        fromByName.get(nameKey).push(it);
      });

      const matchedFromIds = new Set();
      const matchedPairs = new Map();
      const diffs = [];

      // Pasada 1: emparejar todos los IDs exactos primero
      toItems.forEach((itTo, idx) => {
        const exact = fromMap.get(itTo.id);
        if (exact && !matchedFromIds.has(exact.id)) {
          matchedFromIds.add(exact.id);
          matchedPairs.set(idx, exact);
        }
      });

      // Pasada 2: emparejar los sobrantes por categoría y nombre
      toItems.forEach((itTo, idx) => {
        if (matchedPairs.has(idx)) return;
        const candidates = fromByName.get(`${itTo.category}::${utils.normalizeText(itTo.name)}`) || [];
        const fallback = candidates.find((cand) => !matchedFromIds.has(cand.id));
        if (fallback) {
          matchedFromIds.add(fallback.id);
          matchedPairs.set(idx, fallback);
        }
      });

      toItems.forEach((itTo, idx) => {
        const itFrom = matchedPairs.get(idx) || null;
        const prevNet = itFrom ? itemSignedNetValue(itFrom) : 0;
        const currNet = itemSignedNetValue(itTo);
        const diff = utils.fromCents(utils.toCents(currNet) - utils.toCents(prevNet));
        if (Math.abs(diff) >= 0.01) {
          diffs.push({ name: itTo.name, diff });
        }
      });

      fromItems.forEach((itFrom) => {
        if (matchedFromIds.has(itFrom.id)) return;
        const diff = utils.fromCents(0 - utils.toCents(itemSignedNetValue(itFrom)));
        if (Math.abs(diff) >= 0.01) {
          diffs.push({ name: `${itFrom.name} (cerrado)`, diff });
        }
      });

      diffs.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
      const top = diffs.slice(0, 3);

      if (top.length > 0) {
        moversWrap.classList.remove('hidden');
        moversWrap.innerHTML =
          `<div class="comparator-movers-title">Mayores cambios</div>` +
          top
            .map((m) => `
              <div class="comparator-mover-row">
                <span class="comparator-mover-name">${utils.escapeHtml(m.name)}</span>
                <span class="comparator-mover-val tabular ${m.diff >= 0 ? 'is-positive' : 'is-negative'}">${utils.formatSignedCurrency(m.diff, discreet)}</span>
              </div>
            `)
            .join('');
      } else {
        moversWrap.classList.add('hidden');
        moversWrap.innerHTML = '';
      }
    } else {
      moversWrap.classList.add('hidden');
      moversWrap.innerHTML = '';
    }
  }

  function renderHistoryView() {
    const discreet = state.settings.discreetMode;
    const summary = storage.computeSummary(state);
    const series = buildEvolutionSeries(summary.totalNet);

    charts.renderEvolutionChart($('history-chart'), series, {
      discreet,
      isLarge: true,
      onSaveFirstSnapshot: () => openSnapshotModal()
    });

    renderSnapshotComparator(discreet);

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

    state.snapshots.forEach((snap) => {
      const card = document.createElement('div');
      card.className = 'snapshot-card';
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-delete-snap]')) return;
        openSnapshotDetailModal(snap.id);
      });

      const snapVivienda = Number(snap.details.vivienda) || 0;
      const snapPagar = Number(snap.details.pasivosPagar ?? snap.details.pasivos) || 0;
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

      const delBtn = card.querySelector('[data-delete-snap]');
      delBtn.addEventListener('click', () => {
        openConfirm({
          title: 'Eliminar snapshot',
          message: `¿Seguro que quieres eliminar el snapshot del ${utils.formatDateES(snap.date)}?`,
          confirmText: 'Eliminar',
          danger: true,
          onConfirm: () => {
            const prevSnaps = state.snapshots;
            state.snapshots = state.snapshots.filter((s) => s.id !== snap.id);
            if (!persistState()) {
              state.snapshots = prevSnaps;
              return;
            }
            renderAll();
            showToast('Snapshot eliminado.', 'success');
          }
        });
      });

      container.appendChild(card);
    });
  }

  function renderSettingsView() {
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
      ? (bioActive ? `Activado (Face ID + PIN de ${pinLen} dígitos)` : `Activado (PIN de ${pinLen} dígitos)`)
      : 'Desactivado';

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
        usagePct.style.color = 'var(--danger, #f43f5e)';
      } else {
        usageDesc.textContent = `${kb} KB de ${limitMb} MB (${state.snapshots.length} snapshots)`;
        usagePct.style.color = '';
      }
    }
  }

  // =========================================================================
  // Modal: Añadir / Editar Activo o Pasivo
  // =========================================================================
  function getCategoryCustomTags(cat) {
    if (!state.customTags) state.customTags = storage.createEmptyCustomTags();
    if (!Array.isArray(state.customTags[cat])) state.customTags[cat] = [];
    return state.customTags[cat];
  }

  function openCustomTagCreator() {
    const row = $('custom-tag-creator');
    const input = $('custom-tag-input');
    if (!row || !input) return;
    row.classList.remove('hidden');
    input.value = '';
    setTimeout(() => input.focus(), 40);
  }

  function closeCustomTagCreator() {
    const row = $('custom-tag-creator');
    const input = $('custom-tag-input');
    if (row) row.classList.add('hidden');
    if (input) input.value = '';
  }

  function addCustomTag() {
    const input = $('custom-tag-input');
    if (!input) return;
    const raw = input.value.trim().slice(0, 30);
    if (!raw) {
      showToast('Escribe un nombre para la etiqueta.', 'error');
      return;
    }

    const cat = $('item-category').value;
    const normNew = utils.normalizeText(raw);
    const builtIns = utils.TAG_PRESETS[cat] || [];
    const customs = getCategoryCustomTags(cat);

    // Comprobar si ya existe en presets o personalizadas
    const existingBuiltIn = builtIns.find((t) => utils.normalizeText(t) === normNew);
    if (existingBuiltIn) {
      selectedManualTag = existingBuiltIn;
      closeCustomTagCreator();
      renderItemTagSelector();
      showToast(`La etiqueta "${existingBuiltIn}" ya existe y se ha seleccionado.`, 'info');
      return;
    }

    const existingCustom = customs.find((t) => utils.normalizeText(t) === normNew);
    if (existingCustom) {
      selectedManualTag = existingCustom;
      closeCustomTagCreator();
      renderItemTagSelector();
      showToast(`La etiqueta "${existingCustom}" ya estaba guardada.`, 'info');
      return;
    }

    customs.push(raw);
    if (!persistState()) {
      customs.pop();
      return;
    }
    selectedManualTag = raw;
    closeCustomTagCreator();
    renderItemTagSelector();
    showToast(`Etiqueta "${raw}" guardada para esta categoría.`, 'success');
  }

  function removeCustomTag(cat, tagName) {
    const customs = getCategoryCustomTags(cat);
    const prevCustoms = [...customs];
    state.customTags[cat] = customs.filter((t) => t !== tagName);
    if (!persistState()) {
      state.customTags[cat] = prevCustoms;
      return;
    }
    if (selectedManualTag === tagName) {
      selectedManualTag = '';
    }
    renderItemTagSelector();
    showToast(`Etiqueta "${tagName}" eliminada de sugerencias.`, 'info');
  }

  function renderItemTagSelector() {
    const cat = $('item-category').value;
    const name = $('item-name').value;
    const ticker = cat === 'inversiones' ? ($('item-ticker')?.value || '') : '';
    const customs = getCategoryCustomTags(cat);
    const detected = utils.detectItemTag(name, cat, customs, selectedDebtDirection, ticker);
    const presets = utils.TAG_PRESETS[cat] || [];

    const preview = $('item-tag-preview');
    if (preview) {
      preview.textContent = selectedManualTag ? `Manual: ${selectedManualTag}` : `Auto: ${detected}`;
    }

    const container = $('item-tag-chips');
    if (!container) return;
    container.innerHTML = '';

    // 1. Chip Auto + Presets integrados
    const baseOptions = [{ value: '', label: `Auto (${detected})` }, ...presets.map((p) => ({ value: p, label: p }))];
    baseOptions.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tag-chip ${selectedManualTag === opt.value ? 'is-active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(selectedManualTag === opt.value));
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        selectedManualTag = opt.value;
        renderItemTagSelector();
      });
      container.appendChild(btn);
    });

    // 2. Chips personalizados del usuario (sin duplicar presets integrados, con botón × discreto)
    const presetNorms = new Set(presets.map((p) => utils.normalizeText(p).trim()));
    customs
      .filter((tagName) => !presetNorms.has(utils.normalizeText(tagName).trim()))
      .forEach((tagName) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tag-chip is-custom ${selectedManualTag === tagName ? 'is-active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(selectedManualTag === tagName));

      const labelSpan = document.createElement('span');
      labelSpan.textContent = tagName;

      const delSpan = document.createElement('span');
      delSpan.className = 'tag-chip-remove';
      delSpan.setAttribute('role', 'button');
      delSpan.setAttribute('title', `Quitar etiqueta ${tagName}`);
      delSpan.setAttribute('aria-label', `Quitar etiqueta ${tagName}`);
      delSpan.textContent = '×';
      delSpan.addEventListener('click', (e) => {
        e.stopPropagation();
        removeCustomTag(cat, tagName);
      });

      btn.appendChild(labelSpan);
      btn.appendChild(delSpan);
      btn.addEventListener('click', () => {
        selectedManualTag = tagName;
        renderItemTagSelector();
      });
      container.appendChild(btn);
    });

    // 3. Chip "+ Nueva"
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'tag-chip is-add';
    addBtn.textContent = '+ Nueva';
    addBtn.addEventListener('click', openCustomTagCreator);
    container.appendChild(addBtn);

    updateModalLogoPreview(false);
  }

  function updateModalLogoPreview(immediate = false) {
    const slot = $('item-logo-preview');
    if (!slot) return;

    const renderNow = () => {
      const cat = $('item-category').value;
      const catMeta = utils.CATEGORIES[cat] || utils.CATEGORIES.otros;
      const iconClass = (cat === 'pasivos' && selectedDebtDirection === 'cobrar') ? 'pasivos-cobrar' : cat;
      const draftItem = {
        name: $('item-name').value.trim(),
        category: cat,
        tag: selectedManualTag || undefined,
        ticker: cat === 'inversiones' ? utils.normalizeTicker($('item-ticker')?.value || '') : undefined,
        direction: selectedDebtDirection
      };
      const el = logos.renderIconElement(draftItem, catMeta, iconClass, {
        customTags: getCategoryCustomTags(cat),
        autoLogos: state.settings.autoLogos !== false
      });
      slot.innerHTML = '';
      slot.appendChild(el);
    };

    clearTimeout(logoPreviewTimer);
    if (immediate) {
      renderNow();
    } else {
      logoPreviewTimer = setTimeout(renderNow, 600);
    }
  }

  function syncDebtDirectionUI() {
    document.querySelectorAll('[data-debt-dir]').forEach((btn) => {
      const active = btn.dataset.debtDir === selectedDebtDirection;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });
    if ($('item-category').value === 'pasivos') {
      $('item-value-label').textContent = selectedDebtDirection === 'cobrar'
        ? 'IMPORTE A COBRAR (€)'
        : 'IMPORTE A PAGAR (€)';
    }
  }

  function syncItemFormFields() {
    const cat = $('item-category').value;
    const isPortfolioCat = storage.isPortfolioCategory(cat);
    $('item-inv-fields').classList.toggle('hidden', cat !== 'inversiones');
    $('item-debt-fields').classList.toggle('hidden', cat !== 'pasivos');
    $('item-housing-fields').classList.toggle('hidden', cat !== 'vivienda');
    $('item-debt-direction-field').classList.toggle('hidden', cat !== 'pasivos');
    $('item-cost-field').classList.toggle('hidden', cat === 'cuentas' || cat === 'pasivos');
    $('item-portfolio-weight-field').classList.toggle('hidden', !isPortfolioCat);

    if (cat === 'pasivos') {
      syncDebtDirectionUI();
    } else {
      $('item-value-label').textContent = 'VALOR ACTUAL (€)';
    }
    renderItemTagSelector();
    updateInvestmentMetricsPreview();
    updateDebtMetricsPreview();
    updateHousingMetricsPreview();
  }

  function updateNotesCounter() {
    const notesEl = $('item-notes');
    const counterEl = $('item-notes-counter');
    if (notesEl && counterEl) {
      counterEl.textContent = `${notesEl.value.length}/300`;
    }
  }

  function updateInvestmentMetricsPreview() {
    const card = $('item-inv-metrics');
    if (!card) return;

    const cat = $('item-category').value;
    const val = parseFloat($('item-value').value);
    if (!storage.isPortfolioCategory(cat) || !Number.isFinite(val) || val <= 0) {
      card.classList.add('hidden');
      return;
    }

    const includeInPortfolio = $('item-include-portfolio').checked;
    const editId = $('item-id').value;
    const prevItem = editId ? state.items.find((i) => i.id === editId) : null;
    const summary = storage.computeTotalsFromItems(state.items);

    let projPortfolio = summary.portfolioTotal || 0;
    let projAssets = summary.totalAssets || 0;
    if (prevItem) {
      const prevVal = Number(prevItem.value) || 0;
      if (storage.isPortfolioCategory(prevItem.category) && prevItem.includeInPortfolio !== false) {
        projPortfolio -= prevVal;
      }
      if (prevItem.category !== 'pasivos' || prevItem.direction === 'cobrar') {
        projAssets -= prevVal;
      }
    }
    projPortfolio = Math.max(0, projPortfolio) + (includeInPortfolio ? val : 0);
    projAssets = Math.max(0, projAssets) + val;

    if (includeInPortfolio && projPortfolio > 0) {
      $('metric-weight-inv').textContent = utils.formatPercent((val / projPortfolio) * 100);
    } else {
      $('metric-weight-inv').textContent = 'Excluido';
    }

    const assetsPct = projAssets > 0 ? (val / projAssets) * 100 : 0;
    $('metric-weight-total').textContent = utils.formatPercent(assetsPct);

    const shares = parseFloat($('item-shares').value);
    const originalCost = parseFloat($('item-original-cost').value);
    const avgWrap = $('metric-avg-cost-wrap');
    const showAvg = cat === 'inversiones' && Number.isFinite(shares) && shares > 0 && Number.isFinite(originalCost) && originalCost > 0;
    if (avgWrap) {
      avgWrap.classList.toggle('hidden', !showAvg);
      if (showAvg) {
        $('metric-avg-cost').textContent = utils.formatUnitPrice(originalCost / shares, state.settings.discreetMode);
      }
    }
    card.classList.toggle('is-three-cols', showAvg);
    card.classList.remove('hidden');
  }

  function updateDebtMetricsPreview() {
    const card = $('item-debt-metrics');
    if (!card) return;

    const cat = $('item-category').value;
    if (cat !== 'pasivos') {
      card.classList.add('hidden');
      return;
    }

    const val = parseFloat($('item-value').value);
    const origDebt = parseFloat($('item-debt-original').value);
    const freq = $('item-debt-frequency').value;
    const instAmount = parseFloat($('item-debt-installment-amount').value);
    const taeRaw = $('item-debt-tae').value;
    const taeNum = taeRaw !== '' ? parseFloat(taeRaw) : NaN;
    const dueDate = $('item-debt-due-date').value;

    const showPaid = Number.isFinite(origDebt) && origDebt > 0 && Number.isFinite(val) && val >= 0 && origDebt >= val;
    const quotaText = formatDebtQuota(Number.isFinite(instAmount) ? instAmount : 0, freq, state.settings.discreetMode);
    const showQuota = Boolean(quotaText);
    const showTae = Number.isFinite(taeNum) && taeNum >= 0;
    const showDue = Boolean(dueDate);
    const showExtra = showTae || showDue;

    const visibleCount = (showPaid ? 1 : 0) + (showQuota ? 1 : 0) + (showExtra ? 1 : 0);
    if (visibleCount === 0) {
      card.classList.add('hidden');
      return;
    }

    $('metric-debt-paid-wrap').classList.toggle('hidden', !showPaid);
    if (showPaid) {
      const paidPct = ((origDebt - val) / origDebt) * 100;
      $('metric-debt-paid').textContent = utils.formatPercent(paidPct);
    }

    $('metric-debt-quota-wrap').classList.toggle('hidden', !showQuota);
    if (showQuota) {
      $('metric-debt-quota').textContent = quotaText;
    }

    $('metric-debt-extra-wrap').classList.toggle('hidden', !showExtra);
    if (showTae) {
      $('metric-debt-extra-label').textContent = 'Interés';
      $('metric-debt-extra').textContent = utils.formatTae(taeNum);
    } else if (showDue) {
      $('metric-debt-extra-label').textContent = 'Fin previsto';
      $('metric-debt-extra').textContent = utils.formatMonthYearShort(dueDate);
    }

    card.classList.toggle('is-three-cols', visibleCount >= 3);
    card.classList.remove('hidden');
  }

  function updateHousingMetricsPreview() {
    const card = $('item-housing-metrics');
    const copyBtn = $('btn-copy-catastro');
    const catastroVal = ($('item-housing-catastro')?.value || '').trim();
    if (copyBtn) copyBtn.classList.toggle('hidden', !catastroVal);
    if (!card) return;

    const cat = $('item-category').value;
    if (cat !== 'vivienda') {
      card.classList.add('hidden');
      return;
    }

    const val = parseFloat($('item-value').value);
    const sqm = parseFloat($('item-housing-sqm').value);
    const rent = parseFloat($('item-housing-rent').value);
    const expensesRaw = $('item-housing-expenses').value;
    const expenses = expensesRaw !== '' ? parseFloat(expensesRaw) : NaN;
    const own = parseFloat($('item-housing-ownership').value);

    const showSqm = Number.isFinite(val) && val > 0 && Number.isFinite(sqm) && sqm > 0;
    const showYield = Number.isFinite(val) && val > 0 && Number.isFinite(rent) && rent > 0;
    const showOwn = Number.isFinite(own) && own > 0 && own < 100;

    const visibleCount = (showSqm ? 1 : 0) + (showYield ? 1 : 0) + (showOwn ? 1 : 0);
    if (visibleCount === 0) {
      card.classList.add('hidden');
      return;
    }

    $('metric-housing-sqm-wrap').classList.toggle('hidden', !showSqm);
    if (showSqm) {
      const effectiveTotalVal = (Number.isFinite(own) && own > 0 && own < 100)
        ? (val / (own / 100))
        : val;
      const pricePerSqm = effectiveTotalVal / sqm;
      $('metric-housing-price-sqm').textContent = state.settings.discreetMode
        ? '****/m²'
        : `${Math.round(pricePerSqm).toLocaleString('es-ES')} €/m²`;
    }

    $('metric-housing-yield-wrap').classList.toggle('hidden', !showYield);
    if (showYield) {
      const hasNet = Number.isFinite(expenses) && expenses > 0;
      const annualIncome = hasNet ? (rent * 12 - expenses) : (rent * 12);
      const yieldPct = (annualIncome / val) * 100;
      $('metric-housing-yield-label').textContent = hasNet ? 'Rentab. neta' : 'Rentab. bruta';
      $('metric-housing-yield').textContent = utils.formatPercent(yieldPct);
    }

    $('metric-housing-own-wrap').classList.toggle('hidden', !showOwn);
    if (showOwn) {
      const ownStr = Number.isInteger(own) ? `${own}%` : utils.formatPercent(own);
      $('metric-housing-ownership').textContent = ownStr;
    }

    card.classList.toggle('is-three-cols', visibleCount >= 3);
    card.classList.remove('hidden');
  }

  async function copyCadastralRef() {
    const raw = ($('item-housing-catastro')?.value || '').trim().replace(/\s+/g, '').toUpperCase();
    if (!raw) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(raw);
      } else {
        const tmp = document.createElement('textarea');
        tmp.value = raw;
        tmp.style.position = 'fixed';
        tmp.style.opacity = '0';
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        tmp.remove();
      }
      showToast('Referencia catastral copiada.', 'success');
    } catch {
      showToast('No se pudo copiar al portapapeles.', 'error');
    }
  }

  function autoTouchItemDate() {
    if (dateManuallyEdited) return;
    const dateInput = $('item-date');
    const today = utils.getTodayISO();
    if (dateInput && dateInput.value !== today) {
      dateInput.value = today;
      dateInput.classList.remove('is-auto-updated');
      void dateInput.offsetWidth;
      dateInput.classList.add('is-auto-updated');
    }
  }

  function recalcInvestmentTotal() {
    const shares = parseFloat($('item-shares').value);
    const price = parseFloat($('item-unit-price').value);
    if (Number.isFinite(shares) && Number.isFinite(price) && shares > 0 && price > 0) {
      $('item-value').value = (shares * price).toFixed(2);
    }
    autoTouchItemDate();
    updateInvestmentMetricsPreview();
  }

  function openItemModal(editId = null) {
    const isEdit = Boolean(editId);
    const item = isEdit ? state.items.find((i) => i.id === editId) : null;

    $('item-modal-title').textContent = isEdit ? 'Editar Elemento' : 'Nuevo Elemento';
    $('btn-save-item').textContent = isEdit ? 'Guardar' : 'Añadir';
    $('item-id').value = item ? item.id : '';
    $('item-name').value = item ? item.name : '';
    $('item-category').value = item ? item.category : 'cuentas';
    $('item-ticker').value = item?.ticker || '';
    $('item-shares').value = item?.shares ?? '';
    $('item-unit-price').value = item?.unitPrice ?? '';
    $('item-debt-frequency').value = item?.paymentFrequency || '';
    $('item-debt-installment-amount').value = item?.installmentAmount ?? '';
    $('item-debt-tae').value = item?.interestRate ?? '';
    $('item-debt-original').value = item?.originalDebt ?? '';
    $('item-debt-due-date').value = item?.dueDate || '';
    $('item-housing-location').value = item?.location || '';
    $('item-housing-catastro').value = item?.cadastralRef || '';
    $('item-housing-sqm').value = item?.areaSqm ?? '';
    $('item-housing-ownership').value = item?.ownershipPct ?? '';
    $('item-housing-rent').value = item?.monthlyRent ?? '';
    $('item-housing-expenses').value = item?.annualExpenses ?? '';
    $('item-housing-year').value = item?.purchaseYear ?? '';
    $('item-value').value = item ? item.value : '';
    $('item-original-cost').value = item?.originalCost ?? '';
    $('item-include-portfolio').checked = item ? (item.includeInPortfolio !== false) : true;
    $('item-group-by-tag').checked = item ? (item.groupByTag !== false) : true;
    $('item-date').value = item?.date || utils.getTodayISO();
    $('item-date').classList.remove('is-auto-updated');
    $('item-notes').value = item?.notes || '';
    updateNotesCounter();
    $('item-delete-wrap').classList.toggle('hidden', !isEdit);
    selectedManualTag = item?.tag || '';
    selectedDebtDirection = item?.direction === 'cobrar' ? 'cobrar' : 'pagar';
    dateManuallyEdited = false;
    closeCustomTagCreator();

    syncItemFormFields();
    updateModalLogoPreview(true);
    $('form-item').scrollTop = 0;
    openModal('modal-item');
    clearTimeout(itemModalFocusTimer);
    if (!isEdit) {
      itemModalFocusTimer = setTimeout(() => {
        itemModalFocusTimer = null;
        if ($('modal-item').classList.contains('is-open')) {
          $('item-name').focus();
        }
      }, 280);
    }
  }

  function submitItemForm() {
    const id = $('item-id').value;
    const name = $('item-name').value.trim();
    const category = $('item-category').value;
    const value = parseFloat($('item-value').value);
    const costRaw = $('item-original-cost').value.trim();
    const date = $('item-date').value || utils.getTodayISO();

    if (!name || !Number.isFinite(value) || value < 0 || value > 1e12) {
      showToast('Introduce un nombre y un importe válido (entre 0 y 1 billón €).', 'error');
      return;
    }
    if (!utils.isValidISODate(date)) {
      showToast('Introduce una fecha de actualización válida.', 'error');
      return;
    }

    let originalCost;
    if (costRaw !== '' && category !== 'cuentas' && category !== 'pasivos') {
      const parsedCost = parseFloat(costRaw);
      if (!Number.isFinite(parsedCost) || parsedCost < 0 || parsedCost > 1e12) {
        showToast('El coste original debe ser un importe válido mayor o igual a 0 €.', 'error');
        return;
      }
      if (parsedCost > 0) originalCost = parsedCost;
    }

    let shares;
    let unitPrice;
    if (category === 'inversiones') {
      const sharesRaw = $('item-shares').value.trim();
      const unitRaw = $('item-unit-price').value.trim();
      if (sharesRaw !== '') {
        const parsedShares = parseFloat(sharesRaw);
        if (!Number.isFinite(parsedShares) || parsedShares <= 0 || parsedShares > 1e12) {
          showToast('Las acciones / unidades deben ser un número positivo válido.', 'error');
          return;
        }
        shares = parsedShares;
      }
      if (unitRaw !== '') {
        const parsedUnit = parseFloat(unitRaw);
        if (!Number.isFinite(parsedUnit) || parsedUnit <= 0 || parsedUnit > 1e9) {
          showToast('El precio unitario debe ser un importe positivo válido.', 'error');
          return;
        }
        unitPrice = parsedUnit;
      }
    }

    let installmentAmount;
    let interestRate;
    let originalDebt;
    let dueDate;
    if (category === 'pasivos') {
      const instRaw = $('item-debt-installment-amount').value.trim();
      const taeRaw = $('item-debt-tae').value.trim();
      const origRaw = $('item-debt-original').value.trim();
      const dueRaw = $('item-debt-due-date').value.trim();
      if (instRaw !== '') {
        const parsedInst = parseFloat(instRaw);
        if (!Number.isFinite(parsedInst) || parsedInst <= 0 || parsedInst > 1e12) {
          showToast('El importe de la cuota debe ser un número positivo válido.', 'error');
          return;
        }
        installmentAmount = parsedInst;
      }
      if (taeRaw !== '') {
        const parsedTae = parseFloat(taeRaw);
        if (!Number.isFinite(parsedTae) || parsedTae < 0 || parsedTae > 100) {
          showToast('El interés (TAE) debe estar entre 0% y 100%.', 'error');
          return;
        }
        interestRate = parsedTae;
      }
      if (origRaw !== '') {
        const parsedOrig = parseFloat(origRaw);
        if (!Number.isFinite(parsedOrig) || parsedOrig <= 0 || parsedOrig > 1e12) {
          showToast('El importe original debe ser un número positivo válido.', 'error');
          return;
        }
        originalDebt = parsedOrig;
      }
      if (dueRaw !== '') {
        if (!utils.isValidISODate(dueRaw)) {
          showToast('La fecha de vencimiento no es válida.', 'error');
          return;
        }
        dueDate = dueRaw;
      }
    }

    let areaSqm;
    let ownershipPct;
    let monthlyRent;
    let annualExpenses;
    let purchaseYear;
    if (category === 'vivienda') {
      const sqmRaw = $('item-housing-sqm').value.trim();
      const ownRaw = $('item-housing-ownership').value.trim();
      const rentRaw = $('item-housing-rent').value.trim();
      const expRaw = $('item-housing-expenses').value.trim();
      const yrRaw = $('item-housing-year').value.trim();
      if (sqmRaw !== '') {
        const parsedSqm = parseFloat(sqmRaw);
        if (!Number.isFinite(parsedSqm) || parsedSqm <= 0 || parsedSqm > 1e7) {
          showToast('La superficie (m²) debe ser un número positivo válido.', 'error');
          return;
        }
        areaSqm = parsedSqm;
      }
      if (ownRaw !== '') {
        const parsedOwn = parseFloat(ownRaw);
        if (!Number.isFinite(parsedOwn) || parsedOwn <= 0 || parsedOwn > 100) {
          showToast('El porcentaje de propiedad debe estar entre 0 y 100%.', 'error');
          return;
        }
        ownershipPct = parsedOwn;
      }
      if (rentRaw !== '') {
        const parsedRent = parseFloat(rentRaw);
        if (!Number.isFinite(parsedRent) || parsedRent <= 0 || parsedRent > 1e9) {
          showToast('El alquiler mensual debe ser un importe positivo válido.', 'error');
          return;
        }
        monthlyRent = parsedRent;
      }
      if (expRaw !== '') {
        const parsedExp = parseFloat(expRaw);
        if (!Number.isFinite(parsedExp) || parsedExp < 0 || parsedExp > 1e9) {
          showToast('Los gastos anuales deben ser un importe mayor o igual a 0 €.', 'error');
          return;
        }
        annualExpenses = parsedExp;
      }
      if (yrRaw !== '') {
        const parsedYr = Number(yrRaw);
        if (!Number.isInteger(parsedYr) || parsedYr < 1900 || parsedYr > 2100) {
          showToast('El año de compra debe estar entre 1900 y 2100.', 'error');
          return;
        }
        purchaseYear = parsedYr;
      }
    }

    const existingItem = id ? state.items.find((i) => i.id === id) : null;
    if (id && !existingItem) {
      closeModal('modal-item');
      renderAll();
      showToast('Este elemento ya no existe (puede haberse eliminado en otra pestaña).', 'error');
      return;
    }

    const next = storage.normalizeItem({
      id: id || utils.generateId('item'),
      name,
      category,
      tag: selectedManualTag || undefined,
      direction: category === 'pasivos' ? selectedDebtDirection : undefined,
      value,
      originalCost,
      includeInPortfolio: storage.isPortfolioCategory(category) ? $('item-include-portfolio').checked : undefined,
      groupByTag: $('item-group-by-tag').checked,
      createdAt: existingItem?.createdAt || Date.now(),
      ticker: category === 'inversiones' ? $('item-ticker').value : undefined,
      shares,
      unitPrice,
      paymentFrequency: category === 'pasivos' ? ($('item-debt-frequency').value || undefined) : undefined,
      installmentAmount,
      interestRate,
      originalDebt,
      dueDate,
      location: category === 'vivienda' ? $('item-housing-location').value : undefined,
      cadastralRef: category === 'vivienda' ? $('item-housing-catastro').value : undefined,
      areaSqm,
      ownershipPct,
      monthlyRent,
      annualExpenses,
      purchaseYear,
      notes: $('item-notes').value,
      date
    });

    const prevItems = [...state.items];
    let toastMsg = 'Elemento añadido.';
    if (id) {
      const idx = state.items.findIndex((i) => i.id === id);
      if (idx === -1) {
        closeModal('modal-item');
        renderAll();
        showToast('Este elemento ya no existe.', 'error');
        return;
      }
      state.items[idx] = next;
      toastMsg = 'Elemento actualizado.';
    } else {
      state.items.push(next);
    }

    if (!persistState()) {
      state.items = prevItems;
      return;
    }
    closeModal('modal-item');
    renderAll();
    showToast(toastMsg, 'success');
  }

  function requestDeleteCurrentItem() {
    const id = $('item-id').value;
    const item = state.items.find((i) => i.id === id);
    if (!item) return;

    openConfirm({
      title: 'Eliminar elemento',
      message: `¿Seguro que quieres eliminar "${item.name}" de tu patrimonio?`,
      confirmText: 'Eliminar',
      danger: true,
      onConfirm: () => {
        const prevItems = state.items;
        state.items = state.items.filter((i) => i.id !== id);
        if (!persistState()) {
          state.items = prevItems;
          return;
        }
        closeModal('modal-item');
        renderAll();
        showToast('Elemento eliminado.', 'success');
      }
    });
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
    if (immediate) renderNow();
    else folderLogoPreviewTimer = setTimeout(renderNow, 600);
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

  function submitFolderCustomizeForm() {
    if (!activeFolderEdit) return;
    const name = $('folder-input-name').value.trim().slice(0, 40);
    const logoQuery = $('folder-input-logo').value.trim().slice(0, 40);

    const prevOverrides = JSON.parse(JSON.stringify(state.groupOverrides || {}));
    if (!state.groupOverrides) state.groupOverrides = {};
    if (name || logoQuery) {
      const next = {};
      if (name) next.name = name;
      if (logoQuery) next.logoQuery = logoQuery;
      state.groupOverrides[activeFolderEdit.groupKey] = next;
    } else {
      delete state.groupOverrides[activeFolderEdit.groupKey];
    }

    if (!persistState()) {
      state.groupOverrides = prevOverrides;
      return;
    }
    closeModal('modal-folder');
    refreshCategoryLists();
    showToast('Carpeta actualizada.', 'success');
  }

  function resetFolderCustomize() {
    if (!activeFolderEdit) return;
    const prevOverrides = JSON.parse(JSON.stringify(state.groupOverrides || {}));
    if (state.groupOverrides) {
      delete state.groupOverrides[activeFolderEdit.groupKey];
    }
    if (!persistState()) {
      state.groupOverrides = prevOverrides;
      return;
    }
    closeModal('modal-folder');
    refreshCategoryLists();
    showToast('Carpeta restablecida a valores automáticos.', 'info');
  }

  // =========================================================================
  // Modal: Objetivo de Patrimonio
  // =========================================================================
  function openGoalModal() {
    $('goal-input-title').value = state.goal.title || 'Objetivo de Patrimonio';
    $('goal-input-target').value = state.goal.target || 60000;
    openModal('modal-goal');
  }

  function submitGoalForm() {
    const title = $('goal-input-title').value.trim().slice(0, 60) || 'Objetivo de Patrimonio';
    const target = parseFloat($('goal-input-target').value);
    if (!Number.isFinite(target) || target <= 0 || target > 1e12) {
      showToast('Introduce un objetivo válido mayor que 0 €.', 'error');
      return;
    }
    const prevGoal = { ...state.goal };
    state.goal = { title, target: utils.roundMoney(target) };
    if (!persistState()) {
      state.goal = prevGoal;
      return;
    }
    closeModal('modal-goal');
    renderAll();
    showToast('Objetivo actualizado.', 'success');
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

  function commitSnapshot(snap, replaceExistingDate = false) {
    const prevSnaps = state.snapshots;
    const filtered = replaceExistingDate
      ? state.snapshots.filter((s) => s.date !== snap.date)
      : state.snapshots;
    state.snapshots = storage.sortSnapshotsDesc([snap, ...filtered]);
    if (!persistState()) {
      state.snapshots = prevSnaps;
      return;
    }
    closeModal('modal-snapshot');
    renderAll();
    showToast(
      replaceExistingDate ? 'Snapshot de esa fecha actualizado.' : 'Snapshot guardado correctamente.',
      'success'
    );
  }

  function submitSnapshotForm() {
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
        { label: 'Deudas a pagar', val: Number(snap.details?.pasivosPagar ?? snap.details?.pasivos) || 0, sign: '-', cls: 'is-liability' }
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

    ['cuentas', 'inversiones', 'otros', 'vivienda', 'pasivos'].forEach((catKey) => {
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
      if (catKey === 'pasivos') {
        const netDebt = snapTotals.pasivosNeto || 0;
        if (netDebt > 0) {
          totalSpan.classList.add('is-positive');
          totalSpan.textContent = `+${utils.formatCurrency(netDebt, discreet)}`;
        } else if (netDebt < 0) {
          totalSpan.classList.add('is-liability');
          totalSpan.textContent = `-${utils.formatCurrency(Math.abs(netDebt), discreet)}`;
        } else {
          totalSpan.textContent = utils.formatCurrency(0, discreet);
        }
      } else {
        totalSpan.textContent = utils.formatCurrency(snapTotals[catKey] || 0, discreet);
      }

      headDiv.appendChild(titleDiv);
      headDiv.appendChild(totalSpan);

      const listDiv = document.createElement('div');
      listDiv.className = 'fintech-list';

      const customTagsForCat = state.customTags?.[catKey] || [];
      const sortMode = getCategorySort(catKey);
      const entries = buildCategoryEntries(rawIndexed, catKey, customTagsForCat, snapOverrides)
        .sort((a, b) => compareEntries(a, b, sortMode));

      entries.forEach((entry) => {
        if (entry.type === 'group') {
          listDiv.appendChild(
            createFolderCardElement(entry, catKey, catMeta, snapTotals, discreet, sortMode, false, {
              readOnly: true,
              groupOverrides: snapOverrides
            })
          );
        } else {
          listDiv.appendChild(
            createItemCardElement(entry.item, catKey, catMeta, snapTotals, discreet, { readOnly: true })
          );
        }
      });

      wrap.appendChild(headDiv);
      wrap.appendChild(listDiv);
      body.appendChild(wrap);
    });

    openModal('modal-snapshot-detail');
  }

  // =========================================================================
  // Seguridad Estilo Revolut (Face ID protagonista + PIN de respaldo oculto)
  // =========================================================================
  function showLockSubview(viewId) {
    ['lock-view-faceid', 'lock-view-pin', 'lock-view-bio-offer'].forEach((id) => {
      $(id).classList.toggle('hidden', id !== viewId);
    });
  }

  function renderLockDots(length) {
    const wrap = $('lock-pin-dots');
    if (!wrap) return;
    const count = auth.normalizePinLength(length);
    wrap.classList.toggle('is-compact', count >= 7);
    wrap.innerHTML = '';
    for (let i = 0; i < count; i++) {
      const dot = document.createElement('span');
      dot.className = 'lock-dot';
      wrap.appendChild(dot);
    }
    updateLockDots();
  }

  function updateLockDots() {
    document.querySelectorAll('#lock-pin-dots .lock-dot').forEach((dot, idx) => {
      dot.classList.toggle('is-filled', idx < lockPinBuffer.length);
    });
  }

  function syncPinLengthUI(length) {
    const cleanLen = auth.normalizePinLength(length);
    document.querySelectorAll('[data-pin-len]').forEach((btn) => {
      const active = Number(btn.dataset.pinLen) === cleanLen;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });
    const hintEl = $('lock-pin-length-hint');
    const meta = PIN_LENGTH_HINTS[cleanLen] || PIN_LENGTH_HINTS[6];
    if (hintEl) {
      hintEl.textContent = meta.text;
      hintEl.className = `lock-len-hint ${meta.tone}`;
    }
  }

  function setDraftPinLength(length) {
    if (lockMode !== 'setup-first' && lockMode !== 'change-new') return;
    lockTargetLength = auth.normalizePinLength(length);
    lockPinBuffer = '';
    syncPinLengthUI(lockTargetLength);
    renderLockDots(lockTargetLength);
    const sub = $('lock-pin-subtitle');
    if (sub) {
      sub.classList.remove('is-error');
      sub.textContent = lockMode === 'setup-first'
        ? `Paso 1 de 2 · Elige ${lockTargetLength} dígitos`
        : `Elige tu nuevo código de ${lockTargetLength} dígitos`;
    }
  }

  function shakeLockDots(errorMsg) {
    const dotsWrap = $('lock-pin-dots');
    const sub = $('lock-pin-subtitle');
    sub.textContent = errorMsg;
    sub.classList.add('is-error');
    dotsWrap.classList.remove('is-shaking');
    void dotsWrap.offsetWidth;
    dotsWrap.classList.add('is-shaking');
    clearTimeout(lockShakeTimer);
    lockShakeTimer = setTimeout(() => {
      lockShakeTimer = null;
      lockPinBuffer = '';
      updateLockDots();
      dotsWrap.classList.remove('is-shaking');
    }, 340);
  }

  function stopLockoutCountdown() {
    if (lockoutTimer) {
      clearInterval(lockoutTimer);
      lockoutTimer = null;
    }
  }

  function updateLockoutSubtitle() {
    const remMs = auth.getLockoutRemainingMs();
    const sub = $('lock-pin-subtitle');
    if (!sub) return false;
    if (remMs > 0) {
      const secs = Math.ceil(remMs / 1000);
      sub.textContent = `Demasiados intentos. Espera ${secs} s.`;
      sub.classList.add('is-error');
      return true;
    }
    stopLockoutCountdown();
    sub.classList.remove('is-error');
    if (lockMode === 'unlock') sub.textContent = `PIN de respaldo de ${auth.getPinLength()} dígitos`;
    return false;
  }

  function ensureLockoutCountdown() {
    if (!updateLockoutSubtitle()) return;
    stopLockoutCountdown();
    lockoutTimer = setInterval(() => {
      if (!updateLockoutSubtitle()) {
        stopLockoutCountdown();
      }
    }, 500);
  }

  function closeLockGate(unlockedNow = false) {
    stopLockoutCountdown();
    clearLockTimers();
    lockMode = null;
    lockPinBuffer = '';
    lockPinDraft = '';
    faceIdBusy = false;
    pinBusy = false;
    updateLockDots();
    document.documentElement.classList.remove('is-app-locked');
    $('lock-gate').classList.remove('is-open');
    showLockSubview('');
    if (unlockedNow === true && !appHydrated) {
      hydrateAppFromStorage();
    } else if (appHydrated) {
      renderSettingsView();
    }
    if (pendingSwReload && !document.querySelector('.modal-overlay.is-open, .lock-gate.is-open')) {
      pendingSwReload = false;
      window.location.reload();
    }
  }

  function openLockPinMode(mode, preferredLen = null) {
    clearLockTimers();
    pinBusy = false;
    lockMode = mode;
    lockPinBuffer = '';
    if (mode !== 'setup-confirm' && mode !== 'change-confirm') {
      lockPinDraft = '';
    }

    const title = $('lock-pin-title');
    const sub = $('lock-pin-subtitle');
    const backBio = $('btn-switch-to-faceid');
    const cancelBtn = $('btn-lock-cancel');
    const lenWrap = $('lock-pin-length-wrap');
    sub.classList.remove('is-error');

    const savedLen = auth.getPinLength();
    const showLenPicker = mode === 'setup-first' || mode === 'change-new';
    if (lenWrap) lenWrap.classList.toggle('hidden', !showLenPicker);

    if (mode === 'unlock') {
      lockTargetLength = savedLen;
      title.textContent = 'Introduce tu PIN';
      sub.textContent = `PIN de respaldo de ${lockTargetLength} dígitos`;
      backBio.classList.toggle('hidden', !auth.hasBiometric());
      cancelBtn.classList.add('hidden');
    } else if (mode === 'setup-first') {
      lockTargetLength = preferredLen !== null ? auth.normalizePinLength(preferredLen) : 6;
      title.textContent = 'Crea tu PIN de respaldo';
      sub.textContent = `Paso 1 de 2 · Elige ${lockTargetLength} dígitos`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
      syncPinLengthUI(lockTargetLength);
    } else if (mode === 'setup-confirm') {
      lockTargetLength = auth.normalizePinLength(lockPinDraft.length);
      title.textContent = 'Confirma tu PIN';
      sub.textContent = `Vuelve a introducir los ${lockTargetLength} dígitos`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
    } else if (mode === 'disable-verify') {
      lockTargetLength = savedLen;
      title.textContent = 'Desactivar bloqueo';
      sub.textContent = `Introduce tu PIN de ${lockTargetLength} dígitos para confirmar`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
    } else if (mode === 'disable-bio-verify') {
      lockTargetLength = savedLen;
      title.textContent = 'Desactivar Face ID';
      sub.textContent = `Introduce tu PIN de ${lockTargetLength} dígitos para confirmar`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
    } else if (mode === 'change-verify') {
      lockTargetLength = savedLen;
      title.textContent = 'PIN actual';
      sub.textContent = `Introduce tu PIN actual de ${lockTargetLength} dígitos`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
    } else if (mode === 'change-new') {
      lockTargetLength = preferredLen !== null ? auth.normalizePinLength(preferredLen) : savedLen;
      title.textContent = 'Nuevo PIN';
      sub.textContent = `Elige tu nuevo código de ${lockTargetLength} dígitos`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
      syncPinLengthUI(lockTargetLength);
    } else if (mode === 'change-confirm') {
      lockTargetLength = auth.normalizePinLength(lockPinDraft.length);
      title.textContent = 'Confirma el nuevo PIN';
      sub.textContent = `Vuelve a introducir los ${lockTargetLength} dígitos`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
    }

    renderLockDots(lockTargetLength);
    showLockSubview('lock-view-pin');
    document.documentElement.classList.add('is-app-locked');
    $('lock-gate').classList.add('is-open');
    if (mode === 'unlock' || mode === 'disable-verify' || mode === 'disable-bio-verify' || mode === 'change-verify') {
      ensureLockoutCountdown();
    }
  }

  function openLockForUnlock() {
    clearLockTimers();
    setPrivacyCurtain(false);
    lockPinBuffer = '';
    lockPinDraft = '';
    pinBusy = false;
    document.documentElement.classList.add('is-app-locked');
    $('lock-gate').classList.add('is-open');

    if (auth.hasBiometric() && auth.isBiometricSupported()) {
      lockMode = 'unlock';
      const statusEl = $('lock-faceid-status');
      statusEl.textContent = 'Protegido con Face ID';
      statusEl.classList.remove('is-error');
      showLockSubview('lock-view-faceid');

      // Intento automático suave al abrir (si iOS exige toque, el botón queda listo sin error)
      setTimeout(() => triggerFaceIdUnlock(true), 120);
    } else {
      openLockPinMode('unlock');
    }
  }

  async function triggerFaceIdUnlock(silent = false) {
    if (faceIdBusy || lockMode !== 'unlock') return;
    faceIdBusy = true;
    const statusEl = $('lock-faceid-status');
    if (!silent) {
      statusEl.textContent = 'Verificando...';
      statusEl.classList.remove('is-error');
    }

    const ok = await auth.authenticateBiometric();
    faceIdBusy = false;

    if (ok) {
      closeLockGate(true);
    } else if (!silent) {
      statusEl.textContent = 'No reconocido. Inténtalo de nuevo o entra con PIN.';
      statusEl.classList.add('is-error');
    }
  }

  function handleFailedPinAttempt(defaultMsg) {
    const res = auth.recordFailedAttempt();
    if (res.lockoutMs > 0) {
      shakeLockDots(`Demasiados intentos. Espera ${Math.ceil(res.lockoutMs / 1000)} s.`);
      ensureLockoutCountdown();
    } else {
      shakeLockDots(defaultMsg);
    }
  }

  async function handleLockDigit(digit) {
    if (!lockMode || pinBusy || lockPinBuffer.length >= lockTargetLength) return;
    const isVerifyMode = lockMode === 'unlock' || lockMode === 'disable-verify' || lockMode === 'disable-bio-verify' || lockMode === 'change-verify';
    if (isVerifyMode && auth.getLockoutRemainingMs() > 0) {
      ensureLockoutCountdown();
      return;
    }

    lockPinBuffer += String(digit);
    updateLockDots();
    if (lockPinBuffer.length < lockTargetLength) return;

    const code = lockPinBuffer;
    const currentMode = lockMode;
    pinBusy = true;

    try {
      if (currentMode === 'unlock') {
        const ok = await auth.verifyPin(code);
        if (lockMode !== 'unlock') return;
        if (ok) {
          auth.resetFailedAttempts();
          closeLockGate(true);
        } else {
          handleFailedPinAttempt('PIN incorrecto. Inténtalo de nuevo.');
        }
      } else if (currentMode === 'setup-first') {
        lockPinDraft = code;
        lockTransitionTimer = setTimeout(() => {
          lockTransitionTimer = null;
          if (lockMode === 'setup-first') openLockPinMode('setup-confirm');
        }, 130);
      } else if (currentMode === 'setup-confirm') {
        if (code === lockPinDraft) {
          try {
            await auth.setupPin(code);
          } catch (err) {
            closeLockGate(false);
            showToast(err?.message || 'No se pudo configurar el PIN.', 'error');
            return;
          }
          if (auth.isBiometricSupported()) {
            lockMode = 'bio-offer';
            showLockSubview('lock-view-bio-offer');
          } else {
            closeLockGate(false);
            showToast('Bloqueo con PIN activado.', 'success');
          }
        } else {
          const prevLen = lockTargetLength;
          shakeLockDots('Los códigos no coinciden. Empieza de nuevo.');
          lockTransitionTimer = setTimeout(() => {
            lockTransitionTimer = null;
            if (lockMode === 'setup-confirm') openLockPinMode('setup-first', prevLen);
          }, 480);
        }
      } else if (currentMode === 'disable-verify') {
        const ok = await auth.verifyPin(code);
        if (lockMode !== 'disable-verify') return;
        if (ok) {
          auth.disableLock();
          closeLockGate(false);
          showToast('Bloqueo de la app desactivado.', 'info');
        } else {
          handleFailedPinAttempt('PIN incorrecto.');
        }
      } else if (currentMode === 'disable-bio-verify') {
        const ok = await auth.verifyPin(code);
        if (lockMode !== 'disable-bio-verify') return;
        if (ok) {
          auth.resetFailedAttempts();
          auth.removeBiometric();
          closeLockGate(false);
          showToast('Face ID desactivado. Se usará tu PIN.', 'info');
        } else {
          handleFailedPinAttempt('PIN incorrecto.');
        }
      } else if (currentMode === 'change-verify') {
        const ok = await auth.verifyPin(code);
        if (lockMode !== 'change-verify') return;
        if (ok) {
          auth.resetFailedAttempts();
          lockTransitionTimer = setTimeout(() => {
            lockTransitionTimer = null;
            if (lockMode === 'change-verify') openLockPinMode('change-new');
          }, 130);
        } else {
          handleFailedPinAttempt('PIN actual incorrecto.');
        }
      } else if (currentMode === 'change-new') {
        lockPinDraft = code;
        lockTransitionTimer = setTimeout(() => {
          lockTransitionTimer = null;
          if (lockMode === 'change-new') openLockPinMode('change-confirm');
        }, 130);
      } else if (currentMode === 'change-confirm') {
        if (code === lockPinDraft) {
          try {
            await auth.setupPin(code);
          } catch (err) {
            closeLockGate(false);
            showToast(err?.message || 'No se pudo actualizar el PIN.', 'error');
            return;
          }
          closeLockGate(false);
          showToast('PIN de respaldo actualizado.', 'success');
        } else {
          const prevLen = lockTargetLength;
          shakeLockDots('Los códigos no coinciden.');
          lockTransitionTimer = setTimeout(() => {
            lockTransitionTimer = null;
            if (lockMode === 'change-confirm') openLockPinMode('change-new', prevLen);
          }, 480);
        }
      }
    } finally {
      pinBusy = false;
    }
  }

  function handleLockBackspace() {
    if (!lockMode || pinBusy || lockPinBuffer.length === 0) return;
    lockPinBuffer = lockPinBuffer.slice(0, -1);
    updateLockDots();
  }

  // =========================================================================
  // Copias de Seguridad (Exportar / Importar V1, V2 y Cifradas)
  // =========================================================================
  function openExportModal() {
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
    if (btn) btn.disabled = true;
    try {
      const res = await storage.exportBackupJson(state, { password });
      closeModal('modal-export');
      showToast(
        res.encrypted
          ? 'Copia protegida con contraseña descargada (.json).'
          : 'Copia de seguridad descargada (.json).',
        'success'
      );
    } catch (err) {
      showToast(err?.message || 'No se pudo generar la copia de seguridad.', 'error');
    } finally {
      if (btn) btn.disabled = false;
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

    openConfirm({
      title: `Importar copia (${result.sourceVersion})`,
      message: `Se han detectado ${result.itemsCount} elementos y ${result.snapshotsCount} snapshots.${warningsNote} Esto sustituirá tus datos actuales. ¿Continuar?`,
      confirmText: 'Importar datos',
      danger: false,
      onConfirm: () => {
        const prevState = state;
        state = result.state;
        if (!persistState()) {
          state = prevState;
          return;
        }
        renderAll();
        showToast(`Copia ${result.sourceVersion} importada con éxito.`, 'success');
      }
    });
  }

  async function submitImportPasswordForm() {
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
    if (btn) btn.disabled = true;
    try {
      const dec = await storage.decryptBackupPayload(rawEncrypted, password);
      if (!dec.ok) {
        showToast(dec.error, 'error');
        return;
      }
      closeModal('modal-import-password');
      proceedWithPlaintextImport(dec.plaintext);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function handleImportFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      showToast('El archivo es demasiado grande para el almacenamiento local (máx. 4,5 MB).', 'error');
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

  // =========================================================================
  // Registro de Eventos
  // =========================================================================
  function bindEvents() {
    window.addEventListener('online', updateNetworkStatus);
    window.addEventListener('offline', updateNetworkStatus);

    // Cortina opcional en segundo plano + auto-bloqueo tras 60 s fuera de la app
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        backgroundedAt = Date.now();
        setPrivacyCurtain(true);
      } else if (document.visibilityState === 'visible') {
        setPrivacyCurtain(false);
        if (auth.isLockEnabled() && appHydrated && backgroundedAt > 0 && (Date.now() - backgroundedAt) >= AUTO_LOCK_IDLE_MS) {
          clearSensitiveDomAndMemory();
          openLockForUnlock();
        }
        backgroundedAt = 0;
      }
    });
    window.addEventListener('pagehide', () => {
      backgroundedAt = Date.now();
      setPrivacyCurtain(true);
    });
    window.addEventListener('pageshow', () => {
      setPrivacyCurtain(false);
    });

    // Sincronización multi-pestaña (evita sobrescritura por pestañas antiguas y gestiona localStorage.clear())
    window.addEventListener('storage', (e) => {
      if (e.key === null) {
        if (appHydrated) {
          state = storage.createDefaultState();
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
        e.key === auth.PIN_HASH_KEY ||
        e.key === auth.PIN_LENGTH_KEY ||
        e.key === auth.BIO_CRED_KEY
      ) {
        if (auth.isLockEnabled() && appHydrated) {
          clearSensitiveDomAndMemory();
          openLockForUnlock();
        } else if (appHydrated) {
          renderSettingsView();
        }
        return;
      }
      if (e.key === storage.STORAGE_KEY && appHydrated) {
        const reloaded = storage.loadState();
        if (!reloaded.corrupted) {
          state = reloaded.state;
          logos.setExternalEnabled(state.settings.autoLogos !== false);
          applyTheme(state.settings.theme);
          renderAll();
          showToast('Datos sincronizados desde otra pestaña.', 'info');
        }
      }
    });

    // Bloquear pinch-zoom y gestos de zoom en iOS Safari (sensación app nativa)
    document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('touchmove', (e) => {
      if (e.touches && e.touches.length > 1) e.preventDefault();
    }, { passive: false });

    // Header & empty state CTA
    $('btn-discreet-header').addEventListener('click', () => setDiscreetMode(!state.settings.discreetMode));
    $('btn-open-add').addEventListener('click', () => openItemModal(null));
    $('btn-empty-add').addEventListener('click', () => openItemModal(null));

    // Toque en cifra principal del Hero alterna modo discreto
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

    // Buscador, filtros y orden (actualiza solo listas sin redibujar la gráfica)
    $('search-input').addEventListener('input', (e) => {
      searchQuery = e.target.value;
      refreshCategoryLists();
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
        if (!state.settings.categorySorts) {
          state.settings.categorySorts = storage.createDefaultCategorySorts();
        }
        state.settings.categorySorts[catKey] = e.target.value;
        persistState();
        refreshCategoryLists();
      });
    });

    // Histórico
    $('btn-open-snapshot').addEventListener('click', openSnapshotModal);
    $('compare-from-select').addEventListener('change', (e) => {
      compareFromId = e.target.value;
      renderSnapshotComparator(state.settings.discreetMode);
    });
    $('compare-to-select').addEventListener('change', (e) => {
      compareToId = e.target.value;
      renderSnapshotComparator(state.settings.discreetMode);
    });

    // Ajustes
    $('toggle-dark-mode').addEventListener('change', (e) => toggleTheme(e.target.checked));
    $('toggle-discreet-mode').addEventListener('change', (e) => setDiscreetMode(e.target.checked));
    $('toggle-auto-logos').addEventListener('change', (e) => {
      const prev = state.settings.autoLogos;
      const next = Boolean(e.target.checked);
      state.settings.autoLogos = next;
      if (!persistState()) {
        state.settings.autoLogos = prev;
        e.target.checked = prev !== false;
        return;
      }
      clearTimeout(logoPreviewTimer);
      clearTimeout(folderLogoPreviewTimer);
      logos.setExternalEnabled(next);
      renderAll();
      showToast(next ? 'Logos automáticos activados.' : 'Logos externos desactivados (modo 100% local).', 'info');
    });
    const userNameInput = $('input-user-name');
    userNameInput.addEventListener('input', (e) => {
      state.settings.userName = String(e.target.value || '').trim().slice(0, 24);
      persistState();
      updateBrandGreeting();
    });
    userNameInput.addEventListener('blur', (e) => {
      const clean = String(e.target.value || '').trim().slice(0, 24);
      e.target.value = clean;
      state.settings.userName = clean;
      persistState();
      updateBrandGreeting();
    });

    // Ajustes -> Seguridad (Estilo Revolut)
    $('toggle-app-lock').addEventListener('change', async (e) => {
      if (e.target.checked) {
        // Volverá a true al completar el flujo; si cancela queda false
        e.target.checked = false;
        openLockPinMode('setup-first');
      } else {
        // Volverá a false solo si verifica correctamente
        e.target.checked = true;
        if (auth.hasBiometric() && auth.isBiometricSupported()) {
          const ok = await auth.authenticateBiometric();
          if (ok) {
            auth.disableLock();
            renderSettingsView();
            showToast('Bloqueo de la app desactivado.', 'info');
            return;
          }
        }
        openLockPinMode('disable-verify');
      }
    });

    $('toggle-faceid').addEventListener('change', async (e) => {
      if (e.target.checked) {
        const res = await auth.registerBiometric();
        if (res.ok) {
          showToast('Face ID activado como acceso principal.', 'success');
        } else {
          e.target.checked = false;
          showToast(res.reason, 'error');
        }
        renderSettingsView();
      } else {
        // Exigir verificación antes de desactivar Face ID
        e.target.checked = true;
        if (auth.hasBiometric() && auth.isBiometricSupported()) {
          const ok = await auth.authenticateBiometric();
          if (ok) {
            auth.removeBiometric();
            renderSettingsView();
            showToast('Face ID desactivado. Se usará tu PIN.', 'info');
            return;
          }
        }
        openLockPinMode('disable-bio-verify');
      }
    });

    $('btn-change-pin').addEventListener('click', () => {
      openLockPinMode('change-verify');
    });

    $('toggle-hide-background')?.addEventListener('change', (e) => {
      const prev = state.settings.hideOnBackground;
      const next = Boolean(e.target.checked);
      state.settings.hideOnBackground = next;
      if (!persistState()) {
        state.settings.hideOnBackground = prev;
        e.target.checked = prev !== false;
        return;
      }
      if (!next) setPrivacyCurtain(false);
      showToast(
        next ? 'Ocultación en segundo plano activada.' : 'Ocultación en segundo plano desactivada.',
        'info'
      );
    });

    // Controles de la pantalla de bloqueo (#lock-gate)
    $('btn-unlock-faceid').addEventListener('click', () => triggerFaceIdUnlock(false));
    $('btn-switch-to-pin').addEventListener('click', () => openLockPinMode('unlock'));
    $('btn-switch-to-faceid').addEventListener('click', () => {
      if (auth.hasBiometric()) {
        showLockSubview('lock-view-faceid');
        triggerFaceIdUnlock(false);
      }
    });
    $('btn-lock-cancel').addEventListener('click', () => closeLockGate(false));
    document.querySelectorAll('[data-pin-len]').forEach((btn) => {
      btn.addEventListener('click', () => setDraftPinLength(Number(btn.dataset.pinLen)));
    });
    document.querySelectorAll('[data-lock-digit]').forEach((btn) => {
      btn.addEventListener('click', () => handleLockDigit(btn.dataset.lockDigit));
    });
    $('btn-lock-backspace').addEventListener('click', handleLockBackspace);

    $('btn-offer-enable-faceid').addEventListener('click', async () => {
      const res = await auth.registerBiometric();
      closeLockGate();
      if (res.ok) {
        showToast('Bloqueo con Face ID y PIN activado.', 'success');
      } else {
        showToast(`${res.reason} Tu PIN de respaldo queda activado.`, 'info');
      }
    });
    $('btn-offer-skip-faceid').addEventListener('click', () => {
      closeLockGate();
      showToast('Bloqueo con PIN activado.', 'success');
    });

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

    $('btn-import-backup').addEventListener('click', () => $('input-import-file').click());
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
    $('btn-reset-corrupt')?.addEventListener('click', () => {
      state = storage.createDefaultState();
      if (persistState()) {
        storage.clearCorruptBackup();
        pendingCorruptRaw = null;
        closeModal('modal-corrupt-recovery');
        renderAll();
        showToast('Almacenamiento reiniciado.', 'info');
      }
    });

    $('btn-reset-data').addEventListener('click', () => {
      openConfirm({
        title: 'Borrar todos los datos',
        message: 'Se eliminarán todos tus activos, pasivos y snapshots de este navegador. Te recomendamos exportar una copia antes.',
        confirmText: 'Borrar todo',
        danger: true,
        onConfirm: () => {
          const prevState = state;
          const prevSettings = { ...state.settings };
          state = storage.createDefaultState();
          state.settings = prevSettings;
          if (!persistState()) {
            state = prevState;
            return;
          }
          storage.clearLegacyV1Data();
          storage.clearCorruptBackup();
          logos.clearCache();
          expandedGroups.clear();
          renderAll();
          showToast('Datos restablecidos.', 'info');
        }
      });
    });

    // Modal Item
    $('item-name').addEventListener('input', renderItemTagSelector);
    $('item-ticker').addEventListener('input', renderItemTagSelector);
    $('item-category').addEventListener('change', () => {
      selectedManualTag = '';
      selectedDebtDirection = 'pagar';
      closeCustomTagCreator();
      syncItemFormFields();
    });
    document.querySelectorAll('[data-debt-dir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDebtDirection = btn.dataset.debtDir === 'cobrar' ? 'cobrar' : 'pagar';
        syncDebtDirectionUI();
        renderItemTagSelector();
        autoTouchItemDate();
      });
    });
    $('btn-confirm-custom-tag').addEventListener('click', addCustomTag);
    $('btn-cancel-custom-tag').addEventListener('click', closeCustomTagCreator);
    $('custom-tag-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addCustomTag();
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        closeCustomTagCreator();
      }
    });
    $('item-shares').addEventListener('input', recalcInvestmentTotal);
    $('item-unit-price').addEventListener('input', recalcInvestmentTotal);
    $('item-debt-frequency').addEventListener('change', updateDebtMetricsPreview);
    $('item-debt-installment-amount').addEventListener('input', updateDebtMetricsPreview);
    $('item-debt-tae').addEventListener('input', updateDebtMetricsPreview);
    $('item-debt-original').addEventListener('input', updateDebtMetricsPreview);
    $('item-debt-due-date').addEventListener('change', updateDebtMetricsPreview);
    $('item-debt-due-date').addEventListener('input', updateDebtMetricsPreview);
    $('item-housing-catastro').addEventListener('input', updateHousingMetricsPreview);
    $('item-housing-sqm').addEventListener('input', updateHousingMetricsPreview);
    $('item-housing-ownership').addEventListener('input', updateHousingMetricsPreview);
    $('item-housing-rent').addEventListener('input', updateHousingMetricsPreview);
    $('item-housing-expenses').addEventListener('input', updateHousingMetricsPreview);
    $('btn-copy-catastro').addEventListener('click', copyCadastralRef);
    $('item-value').addEventListener('input', () => {
      if ($('item-category').value === 'inversiones') {
        const shares = parseFloat($('item-shares').value);
        const val = parseFloat($('item-value').value);
        if (Number.isFinite(shares) && shares > 0 && Number.isFinite(val) && val > 0) {
          const rawUnit = val / shares;
          const decimals = rawUnit >= 1 ? 4 : 8;
          const roundedUnit = Number(rawUnit.toFixed(decimals));
          if (roundedUnit > 0) {
            $('item-unit-price').value = String(roundedUnit);
          }
        }
      }
      autoTouchItemDate();
      updateInvestmentMetricsPreview();
      updateDebtMetricsPreview();
      updateHousingMetricsPreview();
    });
    $('item-original-cost').addEventListener('input', () => {
      autoTouchItemDate();
      updateInvestmentMetricsPreview();
    });
    $('item-include-portfolio').addEventListener('change', updateInvestmentMetricsPreview);
    $('item-notes').addEventListener('input', updateNotesCounter);
    $('item-date').addEventListener('change', () => { dateManuallyEdited = true; });
    $('item-date').addEventListener('input', () => { dateManuallyEdited = true; });
    $('btn-save-item').addEventListener('click', submitItemForm);
    $('form-item').addEventListener('submit', (e) => {
      e.preventDefault();
      submitItemForm();
    });
    $('btn-delete-item').addEventListener('click', requestDeleteCurrentItem);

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
    $('btn-confirm-ok').addEventListener('click', () => {
      const cb = confirmCallback;
      confirmCallback = null;
      closeModal('modal-confirm');
      if (cb) cb();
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
      const lockOpen = $('lock-gate').classList.contains('is-open') || document.documentElement.classList.contains('is-app-locked');
      if (lockOpen && !$('lock-view-pin').classList.contains('hidden')) {
        if (/^\d$/.test(e.key)) handleLockDigit(e.key);
        else if (e.key === 'Backspace') handleLockBackspace();
        else if (e.key === 'Escape' && lockMode !== 'unlock') closeLockGate(false);
        return;
      }
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-overlay.is-open').forEach((m) => {
          if (m.id !== 'modal-corrupt-recovery') closeModal(m.id);
        });
      }
    });
  }
})();
