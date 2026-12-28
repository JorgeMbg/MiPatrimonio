(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});
  const { utils, storage, logos, lists } = MP;

  const $ = (id) => document.getElementById(id);

  let host = null;
  let selectedManualTag = '';
  let selectedDebtDirection = 'pagar';
  let dateManuallyEdited = false;
  let logoPreviewTimer = null;
  let itemModalFocusTimer = null;
  let savingItem = false;
  let draftSaveCallback = null;
  let draftSaveAndApplyCallback = null;
  let draftProposedTag = '';
  let draftProposedCat = '';

  // Caché de totales de cartera mientras el modal está abierto (evita recalcular en cada tecla)
  let cachedItemsRef = null;
  let cachedItemsLen = -1;
  let cachedTotals = null;

  function init(hostApi) {
    host = hostApi;
  }

  function getState() {
    return host.getState();
  }

  function invalidateTotalsCache() {
    cachedItemsRef = null;
    cachedItemsLen = -1;
    cachedTotals = null;
  }

  function getCachedItemTotals() {
    const items = getState().items;
    if (cachedTotals && cachedItemsRef === items && cachedItemsLen === items.length) {
      return cachedTotals;
    }
    cachedItemsRef = items;
    cachedItemsLen = items.length;
    cachedTotals = storage.computeTotalsFromItems(items);
    return cachedTotals;
  }

  function clearLogoTimer() {
    clearTimeout(logoPreviewTimer);
    logoPreviewTimer = null;
  }

  function cleanup() {
    clearTimeout(itemModalFocusTimer);
    itemModalFocusTimer = null;
    draftSaveCallback = null;
    draftSaveAndApplyCallback = null;
    draftProposedTag = '';
    draftProposedCat = '';
    const draftWrap = $('item-draft-actions-wrap');
    if (draftWrap) draftWrap.classList.add('hidden');
    clearLogoTimer();
    invalidateTotalsCache();
  }

  function getCategoryCustomTags(cat) {
    const state = getState();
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

  async function addCustomTag() {
    const input = $('custom-tag-input');
    if (!input) return;
    const raw = input.value.trim().slice(0, 30);
    if (!raw) {
      host.showToast('Escribe un nombre para la etiqueta.', 'error');
      return;
    }

    const cat = $('item-category').value;
    const normNew = utils.normalizeText(raw);
    const builtIns = utils.TAG_PRESETS[cat] || [];
    const customs = getCategoryCustomTags(cat);

    const existingBuiltIn = builtIns.find((t) => utils.normalizeText(t) === normNew);
    if (existingBuiltIn) {
      selectedManualTag = existingBuiltIn;
      closeCustomTagCreator();
      renderItemTagSelector();
      host.showToast(`La etiqueta "${existingBuiltIn}" ya existe y se ha seleccionado.`, 'info');
      return;
    }

    const existingCustom = customs.find((t) => utils.normalizeText(t) === normNew);
    if (existingCustom) {
      selectedManualTag = existingCustom;
      closeCustomTagCreator();
      renderItemTagSelector();
      host.showToast(`La etiqueta "${existingCustom}" ya estaba guardada.`, 'info');
      return;
    }

    customs.push(raw);
    if (!(await host.persistState())) {
      customs.pop();
      return;
    }
    selectedManualTag = raw;
    closeCustomTagCreator();
    renderItemTagSelector();
    host.showToast(`Etiqueta "${raw}" guardada para esta categoría.`, 'success');
  }

  async function removeCustomTag(cat, tagName) {
    const state = getState();
    const customs = getCategoryCustomTags(cat);
    const normTarget = utils.normalizeText(tagName).trim();

    const linkedCount = (state.items || []).filter((it) => {
      if (it.category !== cat) return false;
      return utils.normalizeText(utils.getItemTagLabel(it, customs)).trim() === normTarget;
    }).length;

    if (linkedCount > 0) {
      host.showToast(
        `No puedes borrar "${tagName}": tiene ${linkedCount} ${linkedCount === 1 ? 'elemento vinculado' : 'elementos vinculados'}.`,
        'error'
      );
      return;
    }

    const prevCustoms = [...customs];
    const prevOverrides = (state.groupOverrides && typeof state.groupOverrides === 'object')
      ? { ...state.groupOverrides }
      : null;
    state.customTags[cat] = customs.filter((t) => t !== tagName);
    if (state.groupOverrides && typeof state.groupOverrides === 'object') {
      if (cat === 'pasivos') {
        delete state.groupOverrides[`pasivos::${normTarget}::pagar`];
        delete state.groupOverrides[`pasivos::${normTarget}::cobrar`];
      } else {
        delete state.groupOverrides[`${cat}::${normTarget}`];
      }
    }
    if (!(await host.persistState())) {
      state.customTags[cat] = prevCustoms;
      if (prevOverrides) state.groupOverrides = prevOverrides;
      return;
    }
    if (selectedManualTag === tagName) {
      selectedManualTag = '';
    }
    renderItemTagSelector();
    host.showToast(`Etiqueta "${tagName}" eliminada de sugerencias.`, 'info');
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

    const frag = document.createDocumentFragment();

    // 1. Chip Auto + Presets integrados
    const baseOptions = [{ value: '', label: `Auto (${detected})` }, ...presets.map((p) => ({ value: p, label: p }))];
    baseOptions.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tag-chip ${selectedManualTag === opt.value ? 'is-active' : ''}`;
      if (opt.value === '') btn.dataset.tagAuto = '1';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(selectedManualTag === opt.value));
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        selectedManualTag = opt.value;
        renderItemTagSelector();
      });
      frag.appendChild(btn);
    });

    // 2. Chips personalizados del usuario (+ etiqueta nueva propuesta por IA en modo borrador)
    const presetNorms = new Set(presets.map((p) => utils.normalizeText(p).trim()));
    const customNorms = new Set(customs.map((t) => utils.normalizeText(t).trim()));
    if (
      draftProposedTag &&
      cat === draftProposedCat &&
      !presetNorms.has(utils.normalizeText(draftProposedTag).trim()) &&
      !customNorms.has(utils.normalizeText(draftProposedTag).trim())
    ) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tag-chip is-custom ${selectedManualTag === draftProposedTag ? 'is-active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(selectedManualTag === draftProposedTag));
      btn.textContent = `${draftProposedTag} (nueva)`;
      btn.addEventListener('click', () => {
        selectedManualTag = draftProposedTag;
        renderItemTagSelector();
      });
      frag.appendChild(btn);
    }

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
        frag.appendChild(btn);
      });

    // 3. Chip "+ Nueva"
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'tag-chip is-add';
    addBtn.textContent = '+ Nueva';
    addBtn.addEventListener('click', openCustomTagCreator);
    frag.appendChild(addBtn);

    container.appendChild(frag);
    updateModalLogoPreview(false);
  }

  function updateAutoTagPreview() {
    const cat = $('item-category').value;
    const name = $('item-name').value;
    const ticker = cat === 'inversiones' ? ($('item-ticker')?.value || '') : '';
    const customs = getCategoryCustomTags(cat);
    const detected = utils.detectItemTag(name, cat, customs, selectedDebtDirection, ticker);

    const preview = $('item-tag-preview');
    if (preview && !selectedManualTag) {
      preview.textContent = `Auto: ${detected}`;
    }

    const autoBtn = document.querySelector('#item-tag-chips [data-tag-auto="1"]');
    if (autoBtn) {
      autoBtn.textContent = `Auto (${detected})`;
    }

    updateModalLogoPreview(false);
  }

  function updateModalLogoPreview(immediate = false) {
    const slot = $('item-logo-preview');
    if (!slot) return;

    const renderNow = () => {
      const state = getState();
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
      logoPreviewTimer = null;
      renderNow();
    } else {
      logoPreviewTimer = setTimeout(() => {
        logoPreviewTimer = null;
        renderNow();
      }, 600);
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

    const state = getState();
    const cat = $('item-category').value;
    const val = parseFloat($('item-value').value);
    if (!storage.isPortfolioCategory(cat) || !Number.isFinite(val) || val <= 0) {
      card.classList.add('hidden');
      return;
    }

    const includeInPortfolio = $('item-include-portfolio').checked;
    const editId = $('item-id').value;
    const prevItem = editId ? state.items.find((i) => i.id === editId) : null;
    const summary = getCachedItemTotals();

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

    const state = getState();
    const val = parseFloat($('item-value').value);
    const origDebt = parseFloat($('item-debt-original').value);
    const freq = $('item-debt-frequency').value;
    const instAmount = parseFloat($('item-debt-installment-amount').value);
    const taeRaw = $('item-debt-tae').value;
    const taeNum = taeRaw !== '' ? parseFloat(taeRaw) : NaN;
    const dueDate = $('item-debt-due-date').value;

    const showPaid = Number.isFinite(origDebt) && origDebt > 0 && Number.isFinite(val) && val >= 0 && origDebt >= val;
    const quotaText = lists.formatDebtQuota(Number.isFinite(instAmount) ? instAmount : 0, freq, state.settings.discreetMode);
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

    const state = getState();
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
      host.showToast('Referencia catastral copiada.', 'success');
    } catch {
      host.showToast('No se pudo copiar al portapapeles.', 'error');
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

  function populateModalFields(item, { title, saveLabel, showDelete, showDraftActions = false, fieldId = '' }) {
    invalidateTotalsCache();
    $('item-modal-title').textContent = title;
    $('btn-save-item').textContent = saveLabel;
    $('item-id').value = fieldId;
    $('item-name').value = item ? (item.name || '') : '';
    $('item-category').value = item ? (item.category || 'cuentas') : 'cuentas';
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
    $('item-value').value = item && item.value !== undefined ? item.value : '';
    $('item-original-cost').value = item?.originalCost ?? '';
    $('item-include-portfolio').checked = item ? (item.includeInPortfolio !== false) : true;
    $('item-group-by-tag').checked = item ? (item.groupByTag !== false) : true;
    $('item-date').value = item?.date || utils.getTodayISO();
    $('item-date').classList.remove('is-auto-updated');
    $('item-notes').value = item?.notes || '';
    updateNotesCounter();
    $('item-delete-wrap').classList.toggle('hidden', !showDelete);
    const draftWrap = $('item-draft-actions-wrap');
    if (draftWrap) draftWrap.classList.toggle('hidden', !showDraftActions);
    selectedManualTag = item?.tag || '';
    selectedDebtDirection = item?.direction === 'cobrar' ? 'cobrar' : 'pagar';
    dateManuallyEdited = false;
    closeCustomTagCreator();

    syncItemFormFields();
    updateModalLogoPreview(true);
    $('form-item').scrollTop = 0;
  }

  function openItemModal(editId = null) {
    const state = getState();
    const isEdit = Boolean(editId);
    const item = isEdit ? state.items.find((i) => i.id === editId) : null;
    draftSaveCallback = null;
    draftSaveAndApplyCallback = null;
    draftProposedTag = '';
    draftProposedCat = '';

    populateModalFields(item, {
      title: isEdit ? 'Editar Elemento' : 'Nuevo Elemento',
      saveLabel: isEdit ? 'Guardar' : 'Añadir',
      showDelete: isEdit,
      showDraftActions: false,
      fieldId: item ? item.id : ''
    });

    host.openModal('modal-item');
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

  function openDraftItemModal(draftItem, { title = 'Revisar', saveLabel = 'Guardar', onSaveDraft, onSaveAndApply } = {}) {
    if (!draftItem || typeof onSaveDraft !== 'function') return;
    draftSaveCallback = onSaveDraft;
    draftSaveAndApplyCallback = typeof onSaveAndApply === 'function' ? onSaveAndApply : null;
    draftProposedTag = typeof draftItem.tag === 'string' ? draftItem.tag.trim() : '';
    draftProposedCat = draftItem.category || 'cuentas';

    const applyBtn = $('btn-draft-save-apply');
    if (applyBtn) applyBtn.classList.toggle('hidden', !draftSaveAndApplyCallback);

    populateModalFields(draftItem, {
      title,
      saveLabel,
      showDelete: false,
      showDraftActions: true,
      fieldId: draftItem.id || ''
    });

    host.openModal('modal-item');
  }

  function readOptionalNumberField(elId, { min = 0, max = 1e12, strictMin = false, integer = false, errorMsg }) {
    const el = $(elId);
    if (!el) return { ok: true, value: undefined };
    if (el.validity && el.validity.badInput) {
      host.showToast(errorMsg, 'error');
      return { ok: false, value: undefined };
    }
    const raw = el.value.trim();
    if (raw === '') return { ok: true, value: undefined };
    const parsed = Number(raw);
    const invalidRange = strictMin ? (parsed <= min) : (parsed < min);
    if (!Number.isFinite(parsed) || invalidRange || parsed > max || (integer && !Number.isInteger(parsed))) {
      host.showToast(errorMsg, 'error');
      return { ok: false, value: undefined };
    }
    return { ok: true, value: parsed };
  }

  async function submitItemForm(applyImmediately = false) {
    if (savingItem) return;
    const state = getState();
    const id = $('item-id').value;
    const name = $('item-name').value.trim();
    const category = $('item-category').value;
    const valueEl = $('item-value');
    const value = valueEl?.validity?.badInput ? NaN : parseFloat(valueEl.value);
    const date = $('item-date').value || utils.getTodayISO();

    if (!name || !Number.isFinite(value) || value < 0 || value > 1e12) {
      host.showToast('Introduce un nombre y un importe válido (entre 0 y 1 billón €).', 'error');
      return;
    }
    if (!utils.isValidISODate(date)) {
      host.showToast('Introduce una fecha de actualización válida.', 'error');
      return;
    }

    let originalCost;
    if (category !== 'cuentas' && category !== 'pasivos') {
      const costRes = readOptionalNumberField('item-original-cost', {
        min: 0,
        max: 1e12,
        errorMsg: 'El coste original debe ser un importe válido mayor o igual a 0 €.'
      });
      if (!costRes.ok) return;
      if (costRes.value > 0) originalCost = costRes.value;
    }

    let shares;
    let unitPrice;
    if (category === 'inversiones') {
      const sharesRes = readOptionalNumberField('item-shares', {
        min: 0,
        max: 1e12,
        strictMin: true,
        errorMsg: 'Las acciones / unidades deben ser un número positivo válido.'
      });
      if (!sharesRes.ok) return;
      shares = sharesRes.value;

      const unitRes = readOptionalNumberField('item-unit-price', {
        min: 0,
        max: 1e9,
        strictMin: true,
        errorMsg: 'El precio unitario debe ser un importe positivo válido.'
      });
      if (!unitRes.ok) return;
      unitPrice = unitRes.value;

      if (unitPrice !== undefined && shares === undefined) {
        host.showToast('Para guardar un precio unitario, indica también las acciones / unidades.', 'error');
        return;
      }
    }

    let installmentAmount;
    let interestRate;
    let originalDebt;
    let dueDate;
    if (category === 'pasivos') {
      const instRes = readOptionalNumberField('item-debt-installment-amount', {
        min: 0,
        max: 1e12,
        strictMin: true,
        errorMsg: 'El importe de la cuota debe ser un número positivo válido.'
      });
      if (!instRes.ok) return;
      installmentAmount = instRes.value;

      const taeRes = readOptionalNumberField('item-debt-tae', {
        min: 0,
        max: 100,
        errorMsg: 'El interés (TAE) debe estar entre 0% y 100%.'
      });
      if (!taeRes.ok) return;
      interestRate = taeRes.value;

      const origRes = readOptionalNumberField('item-debt-original', {
        min: 0,
        max: 1e12,
        strictMin: true,
        errorMsg: 'El importe original debe ser un número positivo válido.'
      });
      if (!origRes.ok) return;
      originalDebt = origRes.value;

      const dueRaw = $('item-debt-due-date').value.trim();
      if (dueRaw !== '') {
        if (!utils.isValidISODate(dueRaw)) {
          host.showToast('La fecha de vencimiento no es válida.', 'error');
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
      const sqmRes = readOptionalNumberField('item-housing-sqm', {
        min: 0,
        max: 1e7,
        strictMin: true,
        errorMsg: 'La superficie (m²) debe ser un número positivo válido.'
      });
      if (!sqmRes.ok) return;
      areaSqm = sqmRes.value;

      const ownRes = readOptionalNumberField('item-housing-ownership', {
        min: 0,
        max: 100,
        strictMin: true,
        errorMsg: 'El porcentaje de propiedad debe estar entre 0 y 100%.'
      });
      if (!ownRes.ok) return;
      ownershipPct = ownRes.value;

      const rentRes = readOptionalNumberField('item-housing-rent', {
        min: 0,
        max: 1e9,
        strictMin: true,
        errorMsg: 'El alquiler mensual debe ser un importe positivo válido.'
      });
      if (!rentRes.ok) return;
      monthlyRent = rentRes.value;

      const expRes = readOptionalNumberField('item-housing-expenses', {
        min: 0,
        max: 1e9,
        errorMsg: 'Los gastos anuales deben ser un importe mayor o igual a 0 €.'
      });
      if (!expRes.ok) return;
      annualExpenses = expRes.value;

      const yrRes = readOptionalNumberField('item-housing-year', {
        min: 1900,
        max: 2100,
        integer: true,
        errorMsg: 'El año de compra debe estar entre 1900 y 2100.'
      });
      if (!yrRes.ok) return;
      purchaseYear = yrRes.value;
    }

    const isDraftMode = typeof draftSaveCallback === 'function';
    const existingItem = (!isDraftMode && id) ? state.items.find((i) => i.id === id) : null;
    if (!isDraftMode && id && !existingItem) {
      host.closeModal('modal-item');
      host.renderAll();
      host.showToast('Este elemento ya no existe (puede haberse eliminado en otra pestaña).', 'error');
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

    if (isDraftMode) {
      const cb = (applyImmediately === true && typeof draftSaveAndApplyCallback === 'function')
        ? draftSaveAndApplyCallback
        : draftSaveCallback;
      savingItem = true;
      try {
        draftSaveCallback = null;
        draftSaveAndApplyCallback = null;
        draftProposedTag = '';
        draftProposedCat = '';
        host.closeModal('modal-item', { deferSwReload: true });
        await cb(next);
        if (typeof host.checkPendingSwReload === 'function') {
          host.checkPendingSwReload();
        }
      } finally {
        savingItem = false;
      }
      return;
    }

    savingItem = true;
    const saveBtn = $('btn-save-item');
    if (saveBtn) saveBtn.disabled = true;
    try {
      const prevItems = [...state.items];
      let toastMsg = 'Elemento añadido.';
      if (id) {
        const idx = state.items.findIndex((i) => i.id === id);
        if (idx === -1) {
          host.closeModal('modal-item');
          host.renderAll();
          host.showToast('Este elemento ya no existe.', 'error');
          return;
        }
        state.items[idx] = next;
        toastMsg = 'Elemento actualizado.';
      } else {
        state.items.push(next);
      }

      if (!(await host.persistState())) {
        if (getState() === state) state.items = prevItems;
        return;
      }
      if (getState() !== state) return;
      invalidateTotalsCache();
      host.closeModal('modal-item');
      host.renderAll();
      host.showToast(toastMsg, 'success');
    } finally {
      savingItem = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  function requestDeleteCurrentItem() {
    if (savingItem) return;
    const state = getState();
    const id = $('item-id').value;
    const item = state.items.find((i) => i.id === id);
    if (!item) return;

    host.openConfirm({
      title: 'Eliminar elemento',
      message: `¿Seguro que quieres eliminar "${item.name}" de tu patrimonio?`,
      confirmText: 'Eliminar',
      danger: true,
      onConfirm: async () => {
        if (savingItem) return;
        savingItem = true;
        const saveBtn = $('btn-save-item');
        const delBtn = $('btn-delete-item');
        if (saveBtn) saveBtn.disabled = true;
        if (delBtn) delBtn.disabled = true;
        try {
          const curState = getState();
          const prevItems = curState.items;
          curState.items = curState.items.filter((i) => i.id !== id);
          if (!(await host.persistState())) {
            if (getState() === curState) curState.items = prevItems;
            return;
          }
          if (getState() !== curState) return;
          invalidateTotalsCache();
          host.closeModal('modal-item', { deferSwReload: true });
          host.renderAll();
          host.showToast('Elemento eliminado.', 'success');
        } finally {
          savingItem = false;
          if (saveBtn) saveBtn.disabled = false;
          if (delBtn) delBtn.disabled = false;
        }
      }
    });
  }

  function bindEvents() {
    $('item-name').addEventListener('input', updateAutoTagPreview);
    $('item-ticker').addEventListener('input', updateAutoTagPreview);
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
        if (Number.isFinite(shares) && shares > 0 && Number.isFinite(val)) {
          if (val > 0) {
            const rawUnit = val / shares;
            const decimals = rawUnit >= 1 ? 4 : 8;
            const roundedUnit = Number(rawUnit.toFixed(decimals));
            $('item-unit-price').value = roundedUnit > 0 ? String(roundedUnit) : '';
          } else if (val === 0) {
            $('item-unit-price').value = '';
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
    $('btn-save-item').addEventListener('click', () => submitItemForm(false));
    $('form-item').addEventListener('submit', (e) => {
      e.preventDefault();
      submitItemForm(false);
    });
    const draftSaveOnlyBtn = $('btn-draft-save-only');
    if (draftSaveOnlyBtn) draftSaveOnlyBtn.addEventListener('click', () => submitItemForm(false));
    const draftSaveApplyBtn = $('btn-draft-save-apply');
    if (draftSaveApplyBtn) draftSaveApplyBtn.addEventListener('click', () => submitItemForm(true));
    $('btn-delete-item').addEventListener('click', requestDeleteCurrentItem);
  }

  MP.itemModal = {
    init,
    bindEvents,
    openItemModal,
    openDraftItemModal,
    cleanup,
    clearLogoTimer,
    invalidateTotalsCache
  };
})();
