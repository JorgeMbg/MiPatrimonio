(() => {
  const MP = window.MiPatrimonio;
  const { utils, logos, storage, security, charts } = MP;

  let state = storage.createDefaultState();
  let activeView = 'resumen';
  let activeFilter = 'all';
  let searchQuery = '';
  let sortBy = 'value-desc';

  // Estado del modal de confirmación reutilizable
  let confirmCallback = null;

  // Etiqueta manual elegida en el modal de añadir/editar ('' = Automático)
  let selectedManualTag = '';

  // Dirección de operación en Deudas y Préstamos ('pagar' | 'cobrar')
  let selectedDebtDirection = 'pagar';

  // Temporizador para debounce de la vista previa de logo en el modal
  let logoPreviewTimer = null;

  // Estado de la pantalla PIN (unlock | setup-first | setup-confirm | disable-verify)
  let pinMode = 'unlock';
  let pinBuffer = '';
  let pinPendingFirst = '';
  let pinResetArmed = false;
  let pinResetTimer = null;

  const $ = (id) => document.getElementById(id);

  // =========================================================================
  // Inicialización
  // =========================================================================
  document.addEventListener('DOMContentLoaded', async () => {
    const loaded = storage.loadState();
    state = loaded.state;

    applyTheme(state.settings.theme);
    await security.migrateLegacyPinIfNeeded();

    bindEvents();
    updateNetworkStatus();
    renderAll();

    if (loaded.migratedFromV1) {
      showToast('Datos de MiPatrimonio V1 migrados automáticamente.', 'success');
    }

    // Seguridad al abrir (sin parpadeo)
    if (security.hasPin()) {
      openPinScreen('unlock');
      if (security.isBiometricEnabled()) {
        const ok = await security.authenticateBiometric();
        if (ok) closePinScreen();
      }
    }

    registerServiceWorker();
  });

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return;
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

  function openModal(id) {
    const el = $(id);
    if (el) el.classList.add('is-open');
  }

  function closeModal(id) {
    const el = $(id);
    if (el) el.classList.remove('is-open');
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
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'light' ? '#f4f6fa' : '#0b0d12');
    }
    const toggle = $('toggle-dark-mode');
    if (toggle) toggle.checked = theme === 'dark';
  }

  function toggleTheme(isDark) {
    state.settings.theme = isDark ? 'dark' : 'light';
    storage.saveState(state);
    applyTheme(state.settings.theme);
  }

  function setDiscreetMode(enabled) {
    state.settings.discreetMode = Boolean(enabled);
    storage.saveState(state);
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
  }

  // =========================================================================
  // Renderizado Completo
  // =========================================================================
  function renderAll() {
    updateHeaderDiscreetButton();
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
    const sortedAsc = [...state.snapshots].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const series = sortedAsc.map((s) => ({
      label: utils.formatDateShort(s.date),
      fullLabel: utils.formatDateES(s.date),
      value: s.totalNet
    }));

    if (series.length >= 1) {
      const lastSnap = sortedAsc[sortedAsc.length - 1];
      const todayIso = utils.getTodayISO();
      if (lastSnap.date !== todayIso || Math.abs(lastSnap.totalNet - currentNetWorth) > 0.01) {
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

    // Hero
    $('hero-net-worth').textContent = utils.formatCurrency(summary.totalNet, discreet);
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
      const pctStr = utils.formatSignedPercent(pct);
      deltaPill.textContent = `${moneyStr} (${pctStr}) · ${label}`;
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

    $('pct-cuentas').textContent = `${Math.round(summary.pctCuentas)}%`;
    $('pct-inversiones').textContent = `${Math.round(summary.pctInversiones)}%`;
    $('pct-otros').textContent = `${Math.round(summary.pctOtros)}%`;
    $('pct-vivienda').textContent = `${Math.round(summary.pctVivienda)}%`;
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

  function sortItems(items) {
    const arr = [...items];
    if (sortBy === 'value-desc') arr.sort((a, b) => b.value - a.value);
    else if (sortBy === 'value-asc') arr.sort((a, b) => a.value - b.value);
    else if (sortBy === 'name-asc') arr.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    else if (sortBy === 'date-desc') arr.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return arr;
  }

  function renderCategoryLists(summary, discreet) {
    const query = searchQuery.trim().toLowerCase();
    const catKeys = ['cuentas', 'inversiones', 'otros', 'vivienda', 'pasivos'];
    const totalItemsCount = state.items.length;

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

      const rawList = state.items.filter((i) => i.category === catKey);
      const filtered = sortItems(
        query ? rawList.filter((i) => i.name.toLowerCase().includes(query)) : rawList
      );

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
      const shouldShow = rawList.length > 0 && matchesFilter && filtered.length > 0;
      block.classList.toggle('is-hidden', !shouldShow);

      if (!shouldShow) {
        listEl.innerHTML = '';
        return;
      }

      visibleBlocksCount += 1;
      listEl.innerHTML = '';
      filtered.forEach((item) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'fintech-row';
        row.addEventListener('click', () => openItemModal(item.id));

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
          const diff = item.value - item.originalCost;
          const pct = (diff / item.originalCost) * 100;
          const cls = diff >= 0 ? 'is-positive' : 'is-negative';
          badgeHtml = `<span class="roi-chip tabular ${cls}">${utils.formatSignedCurrency(diff, discreet)} (${utils.formatSignedPercent(pct)})</span>`;
        }

        row.innerHTML = `
          <div class="row-left">
            <div class="row-icon-slot"></div>
            <div class="row-info">
              <span class="row-name">${utils.escapeHtml(item.name)}</span>
              <span class="row-sub">${utils.escapeHtml(utils.getItemSubtitle(item, discreet, state.customTags?.[catKey] || []))}</span>
            </div>
          </div>
          <div class="row-right">
            <span class="row-value tabular ${valueClass}">${valueStr}</span>
            ${badgeHtml}
          </div>
        `;
        const iconEl = logos.renderIconElement(item, catMeta, iconClass, {
          customTags: state.customTags?.[catKey] || [],
          autoLogos: state.settings.autoLogos !== false
        });
        row.querySelector('.row-icon-slot').replaceWith(iconEl);
        listEl.appendChild(row);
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

  function renderHistoryView() {
    const discreet = state.settings.discreetMode;
    const summary = storage.computeSummary(state);
    const series = buildEvolutionSeries(summary.totalNet);

    charts.renderEvolutionChart($('history-chart'), series, {
      discreet,
      isLarge: true,
      onSaveFirstSnapshot: () => openSnapshotModal()
    });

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
            state.snapshots = state.snapshots.filter((s) => s.id !== snap.id);
            storage.saveState(state);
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

    const pinActive = security.hasPin();
    $('pin-status-desc').textContent = pinActive ? 'Activado (PIN de 4 dígitos)' : 'Desactivado';

    const bioToggle = $('toggle-biometric');
    const bioSupported = security.isBiometricSupported();
    const bioEnabled = security.isBiometricEnabled();
    bioToggle.checked = bioEnabled;
    bioToggle.disabled = !pinActive;

    if (!pinActive) {
      $('biometric-status-desc').textContent = 'Activa primero el bloqueo por PIN';
    } else if (!bioSupported) {
      $('biometric-status-desc').textContent = 'Requiere HTTPS (GitHub Pages) o localhost';
    } else {
      $('biometric-status-desc').textContent = bioEnabled ? 'Activado en este dispositivo' : 'Desactivado';
    }

    $('goal-settings-desc').textContent = `${state.goal.title} · ${utils.formatCurrency(state.goal.target, discreet)}`;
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
    storage.saveState(state);
    selectedManualTag = raw;
    closeCustomTagCreator();
    renderItemTagSelector();
    showToast(`Etiqueta "${raw}" guardada para esta categoría.`, 'success');
  }

  function removeCustomTag(cat, tagName) {
    const customs = getCategoryCustomTags(cat);
    state.customTags[cat] = customs.filter((t) => t !== tagName);
    if (selectedManualTag === tagName) {
      selectedManualTag = '';
    }
    storage.saveState(state);
    renderItemTagSelector();
    showToast(`Etiqueta "${tagName}" eliminada de sugerencias.`, 'info');
  }

  function renderItemTagSelector() {
    const cat = $('item-category').value;
    const name = $('item-name').value;
    const customs = getCategoryCustomTags(cat);
    const detected = utils.detectItemTag(name, cat, customs, selectedDebtDirection);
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

    // 2. Chips personalizados del usuario (con botón × discreto)
    customs.forEach((tagName) => {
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
      logoPreviewTimer = setTimeout(renderNow, 220);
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
    $('item-inv-fields').classList.toggle('hidden', cat !== 'inversiones');
    $('item-debt-direction-field').classList.toggle('hidden', cat !== 'pasivos');
    $('item-cost-field').classList.toggle('hidden', cat === 'cuentas' || cat === 'pasivos');

    if (cat === 'pasivos') {
      syncDebtDirectionUI();
    } else {
      $('item-value-label').textContent = 'VALOR ACTUAL (€)';
    }
    renderItemTagSelector();
  }

  function recalcInvestmentTotal() {
    const shares = parseFloat($('item-shares').value);
    const price = parseFloat($('item-unit-price').value);
    if (Number.isFinite(shares) && Number.isFinite(price) && shares > 0 && price > 0) {
      $('item-value').value = (shares * price).toFixed(2);
    }
  }

  function openItemModal(editId = null) {
    const isEdit = Boolean(editId);
    const item = isEdit ? state.items.find((i) => i.id === editId) : null;

    $('item-modal-title').textContent = isEdit ? 'Editar Elemento' : 'Nuevo Elemento';
    $('btn-save-item').textContent = isEdit ? 'Guardar' : 'Añadir';
    $('item-id').value = item ? item.id : '';
    $('item-name').value = item ? item.name : '';
    $('item-category').value = item ? item.category : 'cuentas';
    $('item-shares').value = item?.shares ?? '';
    $('item-unit-price').value = item?.unitPrice ?? '';
    $('item-value').value = item ? item.value : '';
    $('item-original-cost').value = item?.originalCost ?? '';
    $('item-date').value = item?.date || utils.getTodayISO();
    $('item-delete-wrap').classList.toggle('hidden', !isEdit);
    selectedManualTag = item?.tag || '';
    selectedDebtDirection = item?.direction === 'cobrar' ? 'cobrar' : 'pagar';
    closeCustomTagCreator();

    syncItemFormFields();
    updateModalLogoPreview(true);
    openModal('modal-item');
    setTimeout(() => $('item-name').focus(), 120);
  }

  function submitItemForm() {
    const id = $('item-id').value;
    const name = $('item-name').value.trim();
    const category = $('item-category').value;
    const value = parseFloat($('item-value').value);
    const costRaw = $('item-original-cost').value;
    const date = $('item-date').value || utils.getTodayISO();

    if (!name || !Number.isFinite(value) || value < 0) {
      showToast('Introduce un nombre y un importe válido.', 'error');
      return;
    }

    const next = storage.normalizeItem({
      id: id || `${Date.now()}`,
      name,
      category,
      tag: selectedManualTag || undefined,
      direction: category === 'pasivos' ? selectedDebtDirection : undefined,
      value,
      originalCost: costRaw !== '' ? parseFloat(costRaw) : undefined,
      shares: $('item-shares').value !== '' ? parseFloat($('item-shares').value) : undefined,
      unitPrice: $('item-unit-price').value !== '' ? parseFloat($('item-unit-price').value) : undefined,
      date
    });

    if (id) {
      const idx = state.items.findIndex((i) => i.id === id);
      if (idx !== -1) state.items[idx] = next;
      showToast('Elemento actualizado.', 'success');
    } else {
      state.items.push(next);
      showToast('Elemento añadido.', 'success');
    }

    storage.saveState(state);
    closeModal('modal-item');
    renderAll();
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
        state.items = state.items.filter((i) => i.id !== id);
        storage.saveState(state);
        closeModal('modal-item');
        renderAll();
        showToast('Elemento eliminado.', 'success');
      }
    });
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
    const title = $('goal-input-title').value.trim() || 'Objetivo de Patrimonio';
    const target = parseFloat($('goal-input-target').value);
    if (!Number.isFinite(target) || target <= 0) {
      showToast('Introduce un objetivo mayor que 0 €.', 'error');
      return;
    }
    state.goal = { title, target };
    storage.saveState(state);
    closeModal('modal-goal');
    renderAll();
    showToast('Objetivo actualizado.', 'success');
  }

  // =========================================================================
  // Modales: Guardar Snapshot & Detalle Snapshot
  // =========================================================================
  function openSnapshotModal() {
    $('snapshot-input-date').value = utils.getTodayISO();
    openModal('modal-snapshot');
  }

  function submitSnapshotForm() {
    const date = $('snapshot-input-date').value;
    if (!date) {
      showToast('Selecciona una fecha para el snapshot.', 'error');
      return;
    }

    const clonedItems = JSON.parse(JSON.stringify(state.items));
    const totals = storage.computeTotalsFromItems(clonedItems);

    const snap = {
      id: `snap_${Date.now()}`,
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
      items: clonedItems
    };

    state.snapshots = storage.sortSnapshotsDesc([snap, ...state.snapshots]);
    storage.saveState(state);
    closeModal('modal-snapshot');
    renderAll();
    showToast('Snapshot guardado correctamente.', 'success');
  }

  function openSnapshotDetailModal(snapId) {
    const snap = state.snapshots.find((s) => s.id === snapId);
    if (!snap) return;
    const discreet = state.settings.discreetMode;

    $('snapshot-detail-title').textContent = `Snapshot · ${utils.formatDateES(snap.date)}`;
    const body = $('snapshot-detail-body');
    body.innerHTML = `
      <div class="card" style="padding: 14px 16px;">
        <div class="form-label">PATRIMONIO NETO EN ESA FECHA</div>
        <div style="font-size: 26px; font-weight: 800; margin-top: 4px;" class="tabular">${utils.formatCurrency(snap.totalNet, discreet)}</div>
      </div>
    `;

    ['cuentas', 'inversiones', 'otros', 'vivienda', 'pasivos'].forEach((catKey) => {
      const catMeta = utils.CATEGORIES[catKey];
      const catItems = snap.items.filter((i) => i.category === catKey);
      if (catItems.length === 0) return;

      const wrap = document.createElement('div');
      const titleDiv = document.createElement('div');
      titleDiv.className = 'settings-group-title';
      titleDiv.textContent = catMeta.title;
      const listDiv = document.createElement('div');
      listDiv.className = 'fintech-list';

      catItems.forEach((it) => {
        let iconCls = catKey;
        let valCls = '';
        let val = utils.formatCurrency(it.value, discreet);
        let dirBadge = '';
        if (catKey === 'pasivos') {
          if (it.direction === 'cobrar') {
            iconCls = 'pasivos-cobrar';
            valCls = 'is-positive';
            val = `+${utils.formatCurrency(it.value, discreet)}`;
            dirBadge = '<span class="roi-chip is-positive">A cobrar</span>';
          } else {
            valCls = 'is-liability';
            val = `-${utils.formatCurrency(it.value, discreet)}`;
            dirBadge = '<span class="roi-chip is-negative">A pagar</span>';
          }
        }
        const row = document.createElement('div');
        row.className = 'fintech-row';
        row.style.cursor = 'default';
        row.innerHTML = `
          <div class="row-left">
            <div class="row-icon-slot"></div>
            <div class="row-info">
              <span class="row-name">${utils.escapeHtml(it.name)}</span>
              <span class="row-sub">${utils.escapeHtml(utils.getItemSubtitle(it, discreet, state.customTags?.[catKey] || []))}</span>
            </div>
          </div>
          <div class="row-right">
            <span class="row-value tabular ${valCls}">${val}</span>
            ${dirBadge}
          </div>
        `;
        const iconEl = logos.renderIconElement(it, catMeta, iconCls, {
          customTags: state.customTags?.[catKey] || [],
          autoLogos: state.settings.autoLogos !== false
        });
        row.querySelector('.row-icon-slot').replaceWith(iconEl);
        listDiv.appendChild(row);
      });

      wrap.appendChild(titleDiv);
      wrap.appendChild(listDiv);
      body.appendChild(wrap);
    });

    openModal('modal-snapshot-detail');
  }

  // =========================================================================
  // Seguridad: Pantalla PIN (Desbloqueo, Creación y Desactivación sin prompt)
  // =========================================================================
  function openPinScreen(mode) {
    pinMode = mode;
    pinBuffer = '';
    if (mode !== 'setup-confirm') pinPendingFirst = '';

    const screen = $('pin-screen');
    const title = $('pin-title');
    const subtitle = $('pin-subtitle');
    const bioBtn = $('btn-pin-biometric');
    const cancelBtn = $('btn-pin-cancel');
    const resetBtn = $('btn-pin-reset');

    subtitle.classList.remove('is-error');

    if (mode === 'unlock') {
      document.body.classList.add('is-locked');
      title.textContent = 'Introduce tu PIN';
      subtitle.textContent = 'Tu patrimonio está protegido';
      bioBtn.disabled = !security.isBiometricEnabled();
      cancelBtn.classList.add('hidden');
      if (resetBtn) resetBtn.classList.remove('hidden');
    } else if (mode === 'setup-first') {
      title.textContent = 'Crea tu PIN';
      subtitle.textContent = 'Elige un código numérico de 4 dígitos';
      bioBtn.disabled = true;
      cancelBtn.classList.remove('hidden');
      if (resetBtn) resetBtn.classList.add('hidden');
    } else if (mode === 'setup-confirm') {
      title.textContent = 'Confirma tu PIN';
      subtitle.textContent = 'Vuelve a introducir los 4 dígitos';
      bioBtn.disabled = true;
      cancelBtn.classList.remove('hidden');
      if (resetBtn) resetBtn.classList.add('hidden');
    } else if (mode === 'disable-verify') {
      title.textContent = 'Desactivar PIN';
      subtitle.textContent = 'Introduce tu PIN actual para confirmar';
      bioBtn.disabled = true;
      cancelBtn.classList.remove('hidden');
      if (resetBtn) resetBtn.classList.add('hidden');
    }

    updatePinDots();
    screen.classList.add('is-visible');
  }

  function disarmPinResetButton() {
    pinResetArmed = false;
    clearTimeout(pinResetTimer);
    const btn = $('btn-pin-reset');
    if (btn) {
      btn.classList.remove('is-armed');
      btn.textContent = 'Borrar PIN guardado';
    }
  }

  function closePinScreen() {
    pinBuffer = '';
    pinPendingFirst = '';
    disarmPinResetButton();
    updatePinDots();
    document.body.classList.remove('is-locked');
    $('pin-screen').classList.remove('is-visible');
  }

  function updatePinDots() {
    document.querySelectorAll('#pin-dots .pin-dot').forEach((dot, idx) => {
      dot.classList.toggle('is-filled', idx < pinBuffer.length);
    });
  }

  async function handlePinDigit(digit) {
    if (pinBuffer.length >= 4) return;
    pinBuffer += String(digit);
    updatePinDots();

    if (pinBuffer.length < 4) return;

    const code = pinBuffer;
    const subtitle = $('pin-subtitle');

    if (pinMode === 'unlock') {
      const valid = await security.verifyPin(code);
      if (valid) {
        closePinScreen();
      } else {
        subtitle.textContent = 'PIN incorrecto. Inténtalo de nuevo.';
        subtitle.classList.add('is-error');
        setTimeout(() => {
          pinBuffer = '';
          updatePinDots();
        }, 250);
      }
    } else if (pinMode === 'setup-first') {
      pinPendingFirst = code;
      setTimeout(() => openPinScreen('setup-confirm'), 150);
    } else if (pinMode === 'setup-confirm') {
      if (code === pinPendingFirst) {
        await security.setPin(code);
        closePinScreen();
        renderSettingsView();
        showToast('PIN configurado correctamente.', 'success');
      } else {
        subtitle.textContent = 'Los códigos no coinciden. Empieza de nuevo.';
        subtitle.classList.add('is-error');
        setTimeout(() => openPinScreen('setup-first'), 550);
      }
    } else if (pinMode === 'disable-verify') {
      const valid = await security.verifyPin(code);
      if (valid) {
        security.clearPin();
        closePinScreen();
        renderSettingsView();
        showToast('Bloqueo por PIN desactivado.', 'success');
      } else {
        subtitle.textContent = 'PIN incorrecto.';
        subtitle.classList.add('is-error');
        setTimeout(() => {
          pinBuffer = '';
          updatePinDots();
        }, 250);
      }
    }
  }

  function handlePinBackspace() {
    if (pinBuffer.length === 0) return;
    pinBuffer = pinBuffer.slice(0, -1);
    updatePinDots();
  }

  // =========================================================================
  // Copias de Seguridad (Exportar / Importar V1 y V2)
  // =========================================================================
  function handleImportFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const result = storage.parseBackupJson(e.target.result, state.settings);
      if (!result.ok) {
        showToast(result.error, 'error');
        return;
      }

      openConfirm({
        title: `Importar copia (${result.sourceVersion})`,
        message: `Se han detectado ${result.itemsCount} elementos y ${result.snapshotsCount} snapshots. Esto sustituirá tus datos actuales. ¿Continuar?`,
        confirmText: 'Importar datos',
        danger: false,
        onConfirm: () => {
          state = result.state;
          storage.saveState(state);
          renderAll();
          showToast(`Copia ${result.sourceVersion} importada con éxito.`, 'success');
        }
      });
    };
    reader.readAsText(file);
  }

  // =========================================================================
  // Registro de Eventos
  // =========================================================================
  function bindEvents() {
    window.addEventListener('online', updateNetworkStatus);
    window.addEventListener('offline', updateNetworkStatus);

    // Header & empty state CTA
    $('btn-discreet-header').addEventListener('click', () => setDiscreetMode(!state.settings.discreetMode));
    $('btn-open-add').addEventListener('click', () => openItemModal(null));
    $('btn-empty-add').addEventListener('click', () => openItemModal(null));

    // Navegación flotante
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.nav));
    });

    // Tarjeta objetivo
    $('goal-card').addEventListener('click', openGoalModal);
    $('btn-edit-goal-settings').addEventListener('click', openGoalModal);

    // Buscador, filtros y orden
    $('search-input').addEventListener('input', (e) => {
      searchQuery = e.target.value;
      renderSummaryView();
    });

    document.querySelectorAll('[data-filter]').forEach((chip) => {
      chip.addEventListener('click', () => {
        activeFilter = chip.dataset.filter;
        document.querySelectorAll('[data-filter]').forEach((c) => {
          c.classList.toggle('is-active', c.dataset.filter === activeFilter);
        });
        renderSummaryView();
      });
    });

    $('sort-select').addEventListener('change', (e) => {
      sortBy = e.target.value;
      renderSummaryView();
    });

    // Histórico
    $('btn-open-snapshot').addEventListener('click', openSnapshotModal);

    // Ajustes
    $('toggle-dark-mode').addEventListener('change', (e) => toggleTheme(e.target.checked));
    $('toggle-discreet-mode').addEventListener('change', (e) => setDiscreetMode(e.target.checked));
    $('toggle-auto-logos').addEventListener('change', (e) => {
      state.settings.autoLogos = Boolean(e.target.checked);
      storage.saveState(state);
      renderAll();
      showToast(state.settings.autoLogos ? 'Logos automáticos activados.' : 'Logos externos desactivados (modo offline puro).', 'info');
    });
    $('btn-pin-settings').addEventListener('click', () => {
      openPinScreen(security.hasPin() ? 'disable-verify' : 'setup-first');
    });

    $('btn-clear-security-settings').addEventListener('click', () => {
      openConfirm({
        title: 'Borrar datos de PIN y Biometría',
        message: 'Se eliminarán el PIN antiguo, el PIN V2 y la biometría guardados en este navegador. Tus activos, pasivos y snapshots NO se tocarán.',
        confirmText: 'Borrar PIN',
        danger: true,
        onConfirm: () => {
          security.clearAllSecurityData();
          closePinScreen();
          renderSettingsView();
          showToast('Datos de PIN y biometría eliminados.', 'success');
        }
      });
    });

    $('toggle-biometric').addEventListener('change', async (e) => {
      if (e.target.checked) {
        const res = await security.enableBiometric();
        if (!res.ok) {
          e.target.checked = false;
          showToast(res.reason, 'error');
        } else {
          showToast('Biometría activada correctamente.', 'success');
        }
      } else {
        security.disableBiometric();
        showToast('Biometría desactivada.', 'info');
      }
      renderSettingsView();
    });

    $('btn-export-backup').addEventListener('click', () => {
      storage.exportBackupJson(state);
      showToast('Copia de seguridad descargada (.json).', 'success');
    });

    $('btn-import-backup').addEventListener('click', () => $('input-import-file').click());
    $('input-import-file').addEventListener('change', handleImportFile);

    $('btn-reset-data').addEventListener('click', () => {
      openConfirm({
        title: 'Borrar todos los datos',
        message: 'Se eliminarán todos tus activos, pasivos y snapshots de este navegador. Te recomendamos exportar una copia antes.',
        confirmText: 'Borrar todo',
        danger: true,
        onConfirm: () => {
          const prevSettings = { ...state.settings };
          state = storage.createDefaultState();
          state.settings = prevSettings;
          storage.saveState(state);
          renderAll();
          showToast('Datos restablecidos.', 'info');
        }
      });
    });

    // Modal Item
    $('item-name').addEventListener('input', renderItemTagSelector);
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
    $('btn-save-item').addEventListener('click', submitItemForm);
    $('form-item').addEventListener('submit', (e) => {
      e.preventDefault();
      submitItemForm();
    });
    $('btn-delete-item').addEventListener('click', requestDeleteCurrentItem);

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
        if (e.target === overlay) closeModal(overlay.id);
      });
    });

    // Teclado PIN
    document.querySelectorAll('[data-pin-digit]').forEach((btn) => {
      btn.addEventListener('click', () => handlePinDigit(btn.dataset.pinDigit));
    });
    $('btn-pin-backspace').addEventListener('click', handlePinBackspace);
    $('btn-pin-cancel').addEventListener('click', closePinScreen);
    $('btn-pin-reset').addEventListener('click', () => {
      const btn = $('btn-pin-reset');
      if (!pinResetArmed) {
        pinResetArmed = true;
        btn.classList.add('is-armed');
        btn.textContent = '¿Seguro? Pulsa otra vez para borrar';
        clearTimeout(pinResetTimer);
        pinResetTimer = setTimeout(disarmPinResetButton, 6000);
        return;
      }
      security.clearAllSecurityData();
      closePinScreen();
      renderSettingsView();
      showToast('PIN eliminado. Tus datos siguen intactos.', 'success');
    });
    $('btn-pin-biometric').addEventListener('click', async () => {
      const ok = await security.authenticateBiometric();
      if (ok) closePinScreen();
      else showToast('No se pudo verificar con biometría.', 'error');
    });

    document.addEventListener('keydown', (e) => {
      if ($('pin-screen').classList.contains('is-visible')) {
        if (/^\d$/.test(e.key)) handlePinDigit(e.key);
        else if (e.key === 'Backspace') handlePinBackspace();
        else if (e.key === 'Escape' && pinMode !== 'unlock') closePinScreen();
      } else if (e.key === 'Escape') {
        document.querySelectorAll('.modal-overlay.is-open').forEach((m) => m.classList.remove('is-open'));
      }
    });
  }
})();
