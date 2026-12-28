(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});
  const { utils, storage, logos } = MP;

  const $ = (id) => document.getElementById(id);

  // Control independiente del botón "Personalizar carpeta" dentro del desplegable
  const SHOW_FOLDER_EDIT_BUTTON = true;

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

  function getItemRoiPct(item) {
    if (item.category === 'pasivos' || !(item.originalCost > 0)) return null;
    return ((item.value - item.originalCost) / item.originalCost) * 100;
  }

  function makeSortEntry(item, origIndex) {
    return {
      type: 'item',
      item,
      sortName: item.name,
      totalValue: Number(item.value) || 0,
      latestDate: item.date || '',
      createdOrder: item.createdAt || (origIndex + 1),
      roiPct: getItemRoiPct(item)
    };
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

  function buildValueBadgeMeta({ catKey, direction, value, totalCost = 0, totalValWithCost = value, discreet = false }) {
    let badgeHtml = '';
    let valueClass = '';
    let valueStr = utils.formatCurrency(value, discreet);
    let iconClass = catKey;

    if (catKey === 'pasivos') {
      if (direction === 'cobrar') {
        iconClass = 'pasivos-cobrar';
        valueClass = 'is-positive';
        valueStr = `+${utils.formatCurrency(value, discreet)}`;
        badgeHtml = `<span class="roi-chip is-positive">A cobrar</span>`;
      } else {
        valueClass = 'is-liability';
        valueStr = `-${utils.formatCurrency(value, discreet)}`;
        badgeHtml = `<span class="roi-chip is-negative">A pagar</span>`;
      }
    } else if (totalCost > 0) {
      const diff = utils.fromCents(utils.toCents(totalValWithCost) - utils.toCents(totalCost));
      const pct = (diff / totalCost) * 100;
      const cls = diff >= 0 ? 'is-positive' : 'is-negative';
      badgeHtml = `<span class="roi-chip tabular ${cls}">${utils.formatSignedCurrency(diff, discreet)} (${utils.formatSignedPercent(pct)})</span>`;
    }

    return { badgeHtml, valueClass, valueStr, iconClass };
  }

  function applyCategoryTotalToEl(totalEl, catKey, totals, discreet) {
    if (!totalEl) return;
    totalEl.classList.remove('is-liability', 'is-positive');
    if (catKey === 'pasivos') {
      const netDebt = totals.pasivosNeto || 0;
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
      totalEl.textContent = utils.formatCurrency(totals[catKey] || 0, discreet);
    }
  }

  function buildCategoryEntries(indexedItems, catKey, customTags = [], groupOverrides = {}) {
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
    singles.forEach((s) => result.push(makeSortEntry(s.item, s.origIndex)));

    buckets.forEach((bucket) => {
      if (bucket.entries.length < 2) {
        const first = bucket.entries[0];
        result.push(makeSortEntry(first.item, first.origIndex));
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
    const customTagsForCat = opts.customTags || [];
    const autoLogos = opts.autoLogos !== false;
    const row = document.createElement(readOnly ? 'div' : 'button');
    if (!readOnly) {
      row.type = 'button';
      if (typeof opts.onOpenItem === 'function') {
        row.addEventListener('click', () => opts.onOpenItem(item.id));
      }
    }
    row.className = readOnly ? 'fintech-row is-readonly' : 'fintech-row';

    const { badgeHtml, valueClass, valueStr, iconClass } = buildValueBadgeMeta({
      catKey,
      direction: item.direction,
      value: item.value,
      totalCost: item.originalCost > 0 ? item.originalCost : 0,
      totalValWithCost: item.value,
      discreet
    });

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
      (item.originalDebt > 0 && item.originalDebt >= item.value) ||
      Boolean(item.dueDate)
    );
    const hasHousingExtras = catKey === 'vivienda' && (
      Boolean(item.location) ||
      item.monthlyRent > 0
    );
    const useFooter = isWeighted || hasShares || hasDebtExtras || hasHousingExtras;

    if (useFooter) {
      row.classList.add('has-footer');
      const tagOnly = utils.getItemTagLabel(item, customTagsForCat);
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
              <span class="row-sub">${utils.escapeHtml(utils.getItemSubtitle(item, discreet, customTagsForCat))}</span>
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
      customTags: customTagsForCat,
      autoLogos
    });
    row.querySelector('.row-icon-slot').replaceWith(iconEl);
    return row;
  }

  function createFolderCardElement(group, catKey, catMeta, summary, discreet, sortMode, forceOpen, opts = {}) {
    const readOnly = Boolean(opts.readOnly);
    const overridesSource = opts.groupOverrides || {};
    const expandedGroups = opts.expandedGroups || null;
    const customTagsForCat = opts.customTags || [];
    const autoLogos = opts.autoLogos !== false;
    const isOpen = readOnly
      ? Boolean(forceOpen)
      : (forceOpen || Boolean(expandedGroups && expandedGroups.has(group.groupKey)));

    const card = document.createElement('div');
    card.className = `folder-card${isOpen ? ' is-open' : ''}`;

    const { badgeHtml, valueClass, valueStr, iconClass } = buildValueBadgeMeta({
      catKey,
      direction: group.direction,
      value: group.totalValue,
      totalCost: group.totalCost > 0 ? group.totalCost : 0,
      totalValWithCost: group.totalValWithCost,
      discreet
    });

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
      customTags: customTagsForCat,
      autoLogos,
      logoOverride: override.logoQuery || ''
    });
    trigger.querySelector('.row-icon-slot').replaceWith(groupIconEl);

    let longPressFired = false;

    if (!readOnly && typeof opts.onCustomizeFolder === 'function') {
      const openCustomizeThisFolder = () => {
        opts.onCustomizeFolder({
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
          if (!trigger.isConnected) return;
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

    const body = document.createElement('div');
    body.className = 'folder-body';
    let bodyPopulated = false;

    // Renderizado perezoso: evita crear nodos DOM ni sondas de logos en carpetas cerradas
    const populateBody = () => {
      if (bodyPopulated) return;
      bodyPopulated = true;

      const frag = document.createDocumentFragment();
      const childEntries = group.indexedItems
        .map(({ item, origIndex }) => makeSortEntry(item, origIndex))
        .sort((a, b) => compareEntries(a, b, sortMode));

      childEntries.forEach(({ item }) => {
        frag.appendChild(createItemCardElement(item, catKey, catMeta, summary, discreet, {
          readOnly,
          customTags: customTagsForCat,
          autoLogos,
          onOpenItem: opts.onOpenItem
        }));
      });

      if (!readOnly && SHOW_FOLDER_EDIT_BUTTON && typeof opts.onCustomizeFolder === 'function') {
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
          opts.onCustomizeFolder({
            groupKey: group.groupKey,
            defaultLabel: group.label,
            catKey,
            catMeta,
            iconClass,
            items: groupItemsRaw
          });
        });
        frag.appendChild(editBtn);
      }

      body.appendChild(frag);
    };

    if (isOpen) {
      populateBody();
    }

    trigger.addEventListener('click', () => {
      trigger.blur();
      if (longPressFired) {
        longPressFired = false;
        return;
      }
      const nowOpen = !card.classList.contains('is-open');
      if (nowOpen && !bodyPopulated) {
        populateBody();
      }
      card.classList.toggle('is-open', nowOpen);
      trigger.setAttribute('aria-expanded', String(nowOpen));
      if (!readOnly && expandedGroups) {
        if (nowOpen) expandedGroups.add(group.groupKey);
        else expandedGroups.delete(group.groupKey);
      }
    });

    card.appendChild(trigger);
    card.appendChild(body);
    return card;
  }

  function syncCategorySortControls(getCategorySort) {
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

  function renderCategoryLists({
    state,
    totals,
    discreet,
    searchQuery,
    activeFilter,
    onResetFilter,
    getCategorySort,
    expandedGroups,
    onOpenItem,
    onCustomizeFolder
  }) {
    const query = utils.normalizeText(searchQuery).trim();
    const catKeys = utils.CATEGORY_KEYS;
    const totalItemsCount = state.items.length;
    const autoLogos = state.settings.autoLogos !== false;

    syncCategorySortControls(getCategorySort);

    const toolbar = $('toolbar-section');
    if (toolbar) toolbar.classList.toggle('hidden', totalItemsCount === 0);

    // Agrupar items por categoría en una sola pasada
    const itemsByCat = new Map(catKeys.map((k) => [k, []]));
    state.items.forEach((item, origIndex) => {
      const bucket = itemsByCat.get(item.category);
      if (bucket) bucket.push({ item, origIndex });
    });

    let effectiveFilter = activeFilter;
    catKeys.forEach((catKey) => {
      const hasAny = itemsByCat.get(catKey).length > 0;
      const chip = document.querySelector(`[data-filter="${catKey}"]`);
      if (chip) chip.classList.toggle('hidden', !hasAny);
      if (!hasAny && effectiveFilter === catKey) {
        effectiveFilter = 'all';
        if (typeof onResetFilter === 'function') onResetFilter();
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
      const rawIndexed = itemsByCat.get(catKey);
      const customTagsForCat = state.customTags?.[catKey] || [];

      let activeFolderNames = null;
      if (query && state.groupOverrides) {
        const groupCounts = new Map();
        rawIndexed.forEach(({ item }) => {
          const tagLabel = utils.getItemTagLabel(item, customTagsForCat);
          if (item.groupByTag === false || !tagLabel) return;
          const normTag = utils.normalizeText(tagLabel).trim();
          const dirSuffix = catKey === 'pasivos' ? `::${item.direction === 'cobrar' ? 'cobrar' : 'pagar'}` : '';
          const gKey = `${catKey}::${normTag}${dirSuffix}`;
          groupCounts.set(gKey, (groupCounts.get(gKey) || 0) + 1);
        });
        activeFolderNames = new Map();
        groupCounts.forEach((count, gKey) => {
          if (count >= 2 && state.groupOverrides[gKey]?.name) {
            activeFolderNames.set(gKey, utils.normalizeText(state.groupOverrides[gKey].name));
          }
        });
      }

      const filteredIndexed = query
        ? rawIndexed.filter(({ item }) => {
            const normName = utils.normalizeText(item.name);
            const normTicker = item.ticker ? utils.normalizeText(`$${item.ticker}`) : '';
            const tagLabel = utils.getItemTagLabel(item, customTagsForCat);
            const normTag = utils.normalizeText(tagLabel);
            const normNotes = item.notes ? utils.normalizeText(item.notes) : '';
            const normLocation = item.location ? utils.normalizeText(item.location) : '';
            const normCatastro = item.cadastralRef ? utils.normalizeText(item.cadastralRef) : '';
            let normFolder = '';
            if (activeFolderNames && activeFolderNames.size > 0 && item.groupByTag !== false && tagLabel) {
              const dirSuffix = catKey === 'pasivos' ? `::${item.direction === 'cobrar' ? 'cobrar' : 'pagar'}` : '';
              normFolder = activeFolderNames.get(`${catKey}::${normTag.trim()}${dirSuffix}`) || '';
            }
            return (
              normName.includes(query) ||
              normTicker.includes(query) ||
              normTag.includes(query) ||
              Boolean(normFolder && normFolder.includes(query)) ||
              normNotes.includes(query) ||
              normLocation.includes(query) ||
              normCatastro.includes(query)
            );
          })
        : rawIndexed;

      applyCategoryTotalToEl(totalEl, catKey, totals, discreet);

      const matchesFilter = effectiveFilter === 'all' || effectiveFilter === catKey;
      const shouldShow = rawIndexed.length > 0 && matchesFilter && filteredIndexed.length > 0;
      block.classList.toggle('is-hidden', !shouldShow);

      if (!shouldShow) {
        listEl.innerHTML = '';
        return;
      }

      visibleBlocksCount += 1;
      listEl.innerHTML = '';

      const entries = buildCategoryEntries(filteredIndexed, catKey, customTagsForCat, state.groupOverrides)
        .sort((a, b) => compareEntries(a, b, sortMode));

      const forceOpen = Boolean(query);
      const frag = document.createDocumentFragment();
      entries.forEach((entry) => {
        if (entry.type === 'group') {
          frag.appendChild(createFolderCardElement(entry, catKey, catMeta, totals, discreet, sortMode, forceOpen, {
            groupOverrides: state.groupOverrides,
            expandedGroups,
            customTags: customTagsForCat,
            autoLogos,
            onOpenItem,
            onCustomizeFolder
          }));
        } else {
          frag.appendChild(createItemCardElement(entry.item, catKey, catMeta, totals, discreet, {
            customTags: customTagsForCat,
            autoLogos,
            onOpenItem
          }));
        }
      });
      listEl.appendChild(frag);
    });

    const emptyCard = $('empty-portfolio-state');
    if (emptyCard) {
      const demoBtn = $('btn-empty-demo');
      if (totalItemsCount === 0) {
        emptyCard.classList.remove('hidden');
        $('empty-portfolio-title').textContent = 'Tu patrimonio está vacío';
        $('empty-portfolio-desc').textContent = 'Añade tu primera cuenta, inversión, vivienda o deuda para empezar a ver tus apartados y gráficos.';
        $('btn-empty-add').classList.remove('hidden');
        if (demoBtn) demoBtn.classList.remove('hidden');
      } else if (visibleBlocksCount === 0) {
        emptyCard.classList.remove('hidden');
        $('empty-portfolio-title').textContent = 'Sin resultados';
        $('empty-portfolio-desc').textContent = 'Ningún elemento coincide con tu búsqueda actual.';
        $('btn-empty-add').classList.add('hidden');
        if (demoBtn) demoBtn.classList.add('hidden');
      } else {
        emptyCard.classList.add('hidden');
      }
    }
  }

  MP.lists = {
    SHOW_FOLDER_EDIT_BUTTON,
    SORT_SHORT_LABELS,
    DEBT_FREQ_LABELS,
    formatDebtQuota,
    getItemRoiPct,
    makeSortEntry,
    compareEntries,
    buildValueBadgeMeta,
    applyCategoryTotalToEl,
    buildCategoryEntries,
    createItemCardElement,
    createFolderCardElement,
    renderCategoryLists
  };
})();
