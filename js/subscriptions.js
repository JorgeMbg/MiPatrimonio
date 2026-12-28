(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});
  const { utils, logos, storage } = MP;

  const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  const SUB_CATEGORIES = {
    streaming: {
      key: 'streaming',
      title: 'Streaming y ocio',
      shortTitle: 'Streaming',
      color: '#f43f5e',
      iconClass: 'sub-cat-streaming',
      iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>`
    },
    software: {
      key: 'software',
      title: 'IA y Software',
      shortTitle: 'IA / Soft',
      color: '#3b82f6',
      iconClass: 'sub-cat-software',
      iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><line x1="8" y1="20" x2="16" y2="20"/><line x1="12" y1="16" x2="12" y2="20"/></svg>`
    },
    salud: {
      key: 'salud',
      title: 'Salud y Gym',
      shortTitle: 'Salud / Gym',
      color: '#10b981',
      iconClass: 'sub-cat-salud',
      iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`
    },
    hogar: {
      key: 'hogar',
      title: 'Hogar y Telco',
      shortTitle: 'Hogar / Telco',
      color: '#f59e0b',
      iconClass: 'sub-cat-hogar',
      iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>`
    },
    seguros: {
      key: 'seguros',
      title: 'Seguros y Coche',
      shortTitle: 'Seguros',
      color: '#a855f7',
      iconClass: 'sub-cat-seguros',
      iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`
    },
    otros: {
      key: 'otros',
      title: 'Otros fijos',
      shortTitle: 'Otros',
      color: '#64748b',
      iconClass: 'sub-cat-otros',
      iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`
    }
  };

  const SUB_CATEGORY_KEYS = ['streaming', 'software', 'salud', 'hogar', 'seguros', 'otros'];

  const QUICK_CATALOG = [
    { name: 'Netflix', category: 'streaming', intervalMonths: 1, autoRenew: true },
    { name: 'Spotify', category: 'streaming', intervalMonths: 1, autoRenew: true },
    { name: 'Amazon Prime', category: 'streaming', intervalMonths: 12, autoRenew: true },
    { name: 'Disney+', category: 'streaming', intervalMonths: 1, autoRenew: true },
    { name: 'HBO Max', category: 'streaming', intervalMonths: 1, autoRenew: true },
    { name: 'YouTube Premium', category: 'streaming', intervalMonths: 1, autoRenew: true },
    { name: 'ChatGPT Plus', category: 'software', intervalMonths: 1, autoRenew: true },
    { name: 'Claude Pro', category: 'software', intervalMonths: 1, autoRenew: true },
    { name: 'iCloud+', category: 'software', intervalMonths: 1, autoRenew: true },
    { name: 'Google One', category: 'software', intervalMonths: 1, autoRenew: true },
    { name: 'Gimnasio', category: 'salud', intervalMonths: 6, autoRenew: false },
    { name: 'Seguro Coche', category: 'seguros', intervalMonths: 12, autoRenew: true },
    { name: 'Fibra + Móvil', category: 'hogar', intervalMonths: 1, autoRenew: true },
    { name: 'Microsoft 365', category: 'software', intervalMonths: 12, autoRenew: true },
    { name: 'DAZN', category: 'streaming', intervalMonths: 1, autoRenew: true },
    { name: 'PlayStation Plus', category: 'streaming', intervalMonths: 12, autoRenew: true }
  ];

  // =========================================================================
  // Utilidades puras de meses (YYYY-MM) y motor de cálculo (listo para IA)
  // =========================================================================
  function getCurrentYearMonth(refDate = new Date()) {
    const d = refDate instanceof Date ? refDate : new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function toMonthIndex(ym) {
    if (typeof ym !== 'string') return NaN;
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(ym.trim());
    if (!match) return NaN;
    return Number(match[1]) * 12 + (Number(match[2]) - 1);
  }

  function fromMonthIndex(idx) {
    if (!Number.isFinite(idx)) return getCurrentYearMonth();
    const safe = Math.floor(idx);
    const year = Math.floor(safe / 12);
    const month = ((safe % 12) + 12) % 12;
    return `${year}-${String(month + 1).padStart(2, '0')}`;
  }

  function parseYearMonth(ym) {
    const idx = toMonthIndex(ym);
    if (!Number.isFinite(idx)) {
      const fallback = getCurrentYearMonth();
      return { year: Number(fallback.slice(0, 4)), month: Number(fallback.slice(5, 7)) };
    }
    const year = Math.floor(idx / 12);
    const month = (idx % 12) + 1;
    return { year, month };
  }

  function formatYearMonthShort(ym, omitYearIf = null) {
    const { year, month } = parseYearMonth(ym);
    const mName = MONTHS_SHORT[month - 1] || '';
    return omitYearIf !== null && year === omitYearIf ? mName : `${mName} ${year}`;
  }

  function formatYearMonthLong(ym) {
    const { year, month } = parseYearMonth(ym);
    return `${MONTHS_LONG[month - 1] || ''} ${year}`;
  }

  function formatCycleRange(startYm, endYm) {
    const s = parseYearMonth(startYm);
    const e = parseYearMonth(endYm);
    if (startYm === endYm) return `${MONTHS_SHORT[s.month - 1]} ${s.year}`;
    if (s.year === e.year) {
      return `${MONTHS_SHORT[s.month - 1]} → ${MONTHS_SHORT[e.month - 1]} ${e.year}`;
    }
    return `${MONTHS_SHORT[s.month - 1]} ${s.year} → ${MONTHS_SHORT[e.month - 1]} ${e.year}`;
  }

  function formatIntervalLabel(intervalMonths, autoRenew = true) {
    const n = Math.max(1, Math.min(24, Math.round(Number(intervalMonths) || 1)));
    if (n === 1) return autoRenew ? 'Mensual' : '1 mes';
    if (n === 12) return autoRenew ? 'Anual' : '12 meses';
    if (n === 6) return autoRenew ? 'Cada 6 meses' : '6 meses';
    if (n === 3) return autoRenew ? 'Trimestral' : '3 meses';
    return autoRenew ? `Cada ${n} meses` : `${n} meses`;
  }

  function computeEquivalentCents(amount, intervalMonths) {
    const amountC = utils.toCents(utils.toFiniteNonNegative(amount, 0));
    const n = Math.max(1, Math.min(24, Math.round(Number(intervalMonths) || 1)));
    return {
      amountC,
      monthlyC: Math.round(amountC / n),
      annualC: Math.round((amountC * 12) / n)
    };
  }

  function getSubscriptionStatusInMonth(sub, yearMonth) {
    const n = Math.max(1, Math.min(24, Math.round(Number(sub?.intervalMonths) || 1)));
    const autoRenew = sub?.autoRenew !== false;
    const paused = Boolean(sub?.paused);
    const startIdx = toMonthIndex(sub?.startMonth);
    const targetIdx = toMonthIndex(yearMonth);
    const { amountC, monthlyC, annualC } = computeEquivalentCents(sub?.amount || 0, n);

    const base = {
      paused,
      autoRenew,
      intervalMonths: n,
      amount: utils.fromCents(amountC),
      monthlyEquivalent: utils.fromCents(monthlyC),
      annualEquivalent: utils.fromCents(annualC),
      monthlyCents: monthlyC,
      annualCents: annualC,
      amountCents: amountC,
      isBeforeStart: false,
      isPaymentMonth: false,
      isCovered: false,
      isExpired: false,
      isLastMonth: false,
      isFromPastCycle: false,
      cycleStart: sub?.startMonth || yearMonth,
      cycleEnd: Number.isFinite(startIdx) ? fromMonthIndex(startIdx + n - 1) : yearMonth,
      nextPaymentMonth: null,
      monthInCycle: 0,
      totalMonths: n,
      progressPct: 0
    };

    if (paused || !Number.isFinite(startIdx) || !Number.isFinite(targetIdx)) {
      return base;
    }

    if (targetIdx < startIdx) {
      if (Array.isArray(sub?.pastCycles) && sub.pastCycles.length > 0) {
        for (let i = sub.pastCycles.length - 1; i >= 0; i--) {
          const cycle = sub.pastCycles[i];
          const cStartIdx = toMonthIndex(cycle?.startMonth);
          const cN = Math.max(1, Math.min(24, Math.round(Number(cycle?.intervalMonths) || n)));
          if (!Number.isFinite(cStartIdx)) continue;
          const cEndIdx = cStartIdx + cN - 1;
          if (targetIdx >= cStartIdx && targetIdx <= cEndIdx) {
            const cEq = computeEquivalentCents(cycle?.amount ?? sub?.amount ?? 0, cN);
            const nextCycle = sub.pastCycles[i + 1];
            const nextYm = (nextCycle && toMonthIndex(nextCycle.startMonth) >= cEndIdx + 1)
              ? nextCycle.startMonth
              : fromMonthIndex(startIdx);
            const monthInCycle = (targetIdx - cStartIdx) + 1;
            return {
              ...base,
              intervalMonths: cN,
              amount: utils.fromCents(cEq.amountC),
              monthlyEquivalent: utils.fromCents(cEq.monthlyC),
              annualEquivalent: utils.fromCents(cEq.annualC),
              monthlyCents: cEq.monthlyC,
              annualCents: cEq.annualC,
              amountCents: cEq.amountC,
              isPaymentMonth: targetIdx === cStartIdx,
              isCovered: true,
              isFromPastCycle: true,
              cycleStart: fromMonthIndex(cStartIdx),
              cycleEnd: fromMonthIndex(cEndIdx),
              nextPaymentMonth: nextYm,
              monthInCycle,
              totalMonths: cN,
              isLastMonth: cN > 1 && monthInCycle === cN,
              progressPct: Math.round((monthInCycle / cN) * 100)
            };
          }
        }
      }
      base.isBeforeStart = true;
      base.nextPaymentMonth = fromMonthIndex(startIdx);
      return base;
    }

    if (autoRenew) {
      const diff = targetIdx - startIdx;
      const offset = diff % n;
      const cycleStartIdx = targetIdx - offset;
      const cycleEndIdx = cycleStartIdx + n - 1;
      base.isPaymentMonth = offset === 0;
      base.isCovered = true;
      base.cycleStart = fromMonthIndex(cycleStartIdx);
      base.cycleEnd = fromMonthIndex(cycleEndIdx);
      base.nextPaymentMonth = fromMonthIndex(cycleStartIdx + n);
      base.monthInCycle = offset + 1;
      base.isLastMonth = n > 1 && base.monthInCycle === n;
      base.progressPct = Math.round((base.monthInCycle / n) * 100);
      return base;
    }

    // Pago / bono manual sin autorrenovación
    const endIdx = startIdx + n - 1;
    base.cycleStart = fromMonthIndex(startIdx);
    base.cycleEnd = fromMonthIndex(endIdx);
    if (targetIdx <= endIdx) {
      base.isPaymentMonth = targetIdx === startIdx;
      base.isCovered = true;
      base.monthInCycle = (targetIdx - startIdx) + 1;
      base.isLastMonth = n > 1 && base.monthInCycle === n;
      base.progressPct = Math.round((base.monthInCycle / n) * 100);
      return base;
    }

    base.isExpired = true;
    base.monthInCycle = n;
    base.progressPct = 100;
    return base;
  }

  function isCountedInActiveRunRate(sub, refYearMonth) {
    if (!sub || sub.paused) return false;
    const status = getSubscriptionStatusInMonth(sub, refYearMonth);
    return status.isCovered;
  }

  function computeSubscriptionsSummary(subscriptions, refYearMonth = getCurrentYearMonth()) {
    const list = Array.isArray(subscriptions) ? subscriptions : [];
    let monthlyTotalC = 0;
    let annualTotalC = 0;
    let currentMonthCashflowC = 0;
    let activeCount = 0;
    let pausedCount = 0;
    let expiredCount = 0;
    let upcomingCount = 0;

    const catMonthlyC = {};
    SUB_CATEGORY_KEYS.forEach((k) => { catMonthlyC[k] = 0; });

    list.forEach((sub) => {
      if (!sub) return;
      if (sub.paused) {
        pausedCount += 1;
        return;
      }
      const status = getSubscriptionStatusInMonth(sub, refYearMonth);
      if (status.isExpired) {
        expiredCount += 1;
        return;
      }
      if (status.isBeforeStart || !status.isCovered) {
        upcomingCount += 1;
        return;
      }
      activeCount += 1;
      monthlyTotalC += status.monthlyCents;
      annualTotalC += status.annualCents;
      const cat = SUB_CATEGORIES[sub.category] ? sub.category : 'otros';
      catMonthlyC[cat] += status.monthlyCents;
      if (status.isPaymentMonth) {
        currentMonthCashflowC += status.amountCents;
      }
    });

    const rawCatValues = SUB_CATEGORY_KEYS.map((k) => utils.fromCents(catMonthlyC[k]));
    const roundedPcts = utils.roundPercentagesTo100(rawCatValues);
    const byCategory = {};
    const pctRounded = {};
    const pctExact = {};
    SUB_CATEGORY_KEYS.forEach((k, idx) => {
      byCategory[k] = rawCatValues[idx];
      pctRounded[k] = roundedPcts[idx];
      pctExact[k] = monthlyTotalC > 0 ? (catMonthlyC[k] / monthlyTotalC) * 100 : 0;
    });

    return {
      monthlyTotal: utils.fromCents(monthlyTotalC),
      annualTotal: utils.fromCents(annualTotalC),
      currentMonthCashflow: utils.fromCents(currentMonthCashflowC),
      activeCount,
      pausedCount,
      expiredCount,
      upcomingCount,
      totalCount: list.length,
      byCategory,
      pctRounded,
      pctExact
    };
  }

  function getMonthBreakdown(subscriptions, yearMonth) {
    const list = Array.isArray(subscriptions) ? subscriptions : [];
    const paymentsDue = [];
    const coveredFromEarlier = [];
    let totalDueC = 0;
    let totalProratedC = 0;

    list.forEach((sub) => {
      if (!sub || sub.paused) return;
      const status = getSubscriptionStatusInMonth(sub, yearMonth);
      if (!status.isCovered) return;
      totalProratedC += status.monthlyCents;
      if (status.isPaymentMonth) {
        totalDueC += status.amountCents;
        paymentsDue.push({ sub, status });
      } else if (status.intervalMonths > 1) {
        coveredFromEarlier.push({ sub, status });
      }
    });

    // Primero cobros multi-mes más grandes, luego mensuales de mayor a menor
    paymentsDue.sort((a, b) => {
      const aMulti = a.status.intervalMonths > 1 ? 1 : 0;
      const bMulti = b.status.intervalMonths > 1 ? 1 : 0;
      if (bMulti !== aMulti) return bMulti - aMulti;
      if (b.status.amountCents !== a.status.amountCents) return b.status.amountCents - a.status.amountCents;
      return String(a.sub.name).localeCompare(String(b.sub.name), 'es');
    });

    coveredFromEarlier.sort((a, b) => {
      if (b.status.monthlyCents !== a.status.monthlyCents) return b.status.monthlyCents - a.status.monthlyCents;
      return String(a.sub.name).localeCompare(String(b.sub.name), 'es');
    });

    return {
      yearMonth,
      paymentsDue,
      coveredFromEarlier,
      totalDue: utils.fromCents(totalDueC),
      totalProrated: utils.fromCents(totalProratedC)
    };
  }

  function buildYearCalendarData(subscriptions, year) {
    const list = Array.isArray(subscriptions) ? subscriptions : [];
    const months = [];
    let maxDueC = 0;

    for (let m = 1; m <= 12; m++) {
      const ym = `${year}-${String(m).padStart(2, '0')}`;
      let totalDueC = 0;
      let totalProratedC = 0;
      let paymentCount = 0;
      const multiMonthPayments = [];
      const coveredMultiMonth = [];

      list.forEach((sub) => {
        if (!sub || sub.paused) return;
        const status = getSubscriptionStatusInMonth(sub, ym);
        if (!status.isCovered) return;
        totalProratedC += status.monthlyCents;
        if (status.isPaymentMonth) {
          totalDueC += status.amountCents;
          paymentCount += 1;
          if (status.intervalMonths > 1) {
            multiMonthPayments.push({ sub, status });
          }
        } else if (status.intervalMonths > 1) {
          coveredMultiMonth.push({ sub, status });
        }
      });

      if (totalDueC > maxDueC) maxDueC = totalDueC;
      months.push({
        year,
        month: m,
        yearMonth: ym,
        shortLabel: MONTHS_SHORT[m - 1],
        totalDue: utils.fromCents(totalDueC),
        totalDueC,
        totalProrated: utils.fromCents(totalProratedC),
        paymentCount,
        multiMonthPayments,
        coveredMultiMonth
      });
    }

    months.forEach((entry) => {
      entry.intensityPct = maxDueC > 0 ? Math.round((entry.totalDueC / maxDueC) * 100) : 0;
    });

    return months;
  }

  // =========================================================================
  // Controlador UI y Modal de Suscripciones
  // =========================================================================
  const MIN_SUB_YEAR = 1990;
  const MAX_SUB_YEAR = 2099;
  let host = null;
  let selectedYear = new Date().getFullYear();
  let selectedMonth = getCurrentYearMonth();
  let subLogoPreviewTimer = null;
  let subModalFocusTimer = null;
  let savingSub = false;
  let draftSaveCallback = null;
  let draftSaveAndApplyCallback = null;

  const $ = (id) => document.getElementById(id);

  function init(hostApi) {
    host = hostApi;
    resetUiState();
  }

  function resetUiState() {
    const nowYm = getCurrentYearMonth();
    selectedMonth = nowYm;
    selectedYear = parseYearMonth(nowYm).year;
  }

  function cleanup() {
    clearTimeout(subLogoPreviewTimer);
    clearTimeout(subModalFocusTimer);
    subLogoPreviewTimer = null;
    subModalFocusTimer = null;
    draftSaveCallback = null;
    draftSaveAndApplyCallback = null;
  }

  function clearDomForLock() {
    cleanup();
    savingSub = false;
    resetUiState();
    const form = $('form-subscription');
    if (form && typeof form.reset === 'function') form.reset();
    ['sub-hero-amount'].forEach((id) => {
      const el = $(id);
      if (el) el.textContent = '0,00 €';
    });
    ['sub-hero-annual', 'sub-hero-month-cashflow', 'sub-month-header-title', 'sub-month-header-totals'].forEach((id) => {
      const el = $(id);
      if (el) el.textContent = '';
    });
    ['sub-calendar-grid', 'sub-legend-list', 'sub-month-payments-list', 'sub-month-covered-list', 'sub-all-upcoming-list', 'sub-all-expired-list', 'sub-all-paused-list', 'sub-logo-preview'].forEach((id) => {
      const el = $(id);
      if (el) el.innerHTML = '';
    });
  }

  function getCategoryMeta(catKey) {
    return SUB_CATEGORIES[catKey] || SUB_CATEGORIES.otros;
  }

  function createSubscriptionCardElement(sub, status, options = {}) {
    const {
      mode = 'payment', // 'payment' | 'covered' | 'all' | 'expired' | 'paused'
      discreet = false,
      autoLogos = true
    } = options;

    const catMeta = getCategoryMeta(sub.category);
    const isMulti = status.intervalMonths > 1;

    const card = document.createElement('div');
    card.className = 'fintech-row has-footer sub-card';
    if (mode === 'expired') card.classList.add('is-expired-row');
    card.dataset.subId = sub.id;

    let rightPrimary = '';
    let rightSecondary = '';
    let metaPrefix = '';

    if (mode === 'payment' || mode === 'paused') {
      rightPrimary = utils.formatCurrency(status.amount, discreet);
      rightSecondary = isMulti
        ? `${utils.formatCurrency(status.monthlyEquivalent, discreet)}/mes`
        : 'Mensual';
      metaPrefix = isMulti
        ? formatIntervalLabel(status.intervalMonths, status.autoRenew)
        : catMeta.shortTitle;
    } else if (mode === 'covered') {
      const paidMonthOnly = formatYearMonthShort(status.cycleStart, parseYearMonth(status.cycleStart).year);
      rightPrimary = `${utils.formatCurrency(status.monthlyEquivalent, discreet)}/mes`;
      rightSecondary = `${utils.formatCurrency(status.amount, discreet)} en ${paidMonthOnly}`;
      metaPrefix = formatIntervalLabel(status.intervalMonths, status.autoRenew);
    } else if (mode === 'upcoming') {
      rightPrimary = utils.formatCurrency(status.amount, discreet);
      rightSecondary = `Empieza ${formatYearMonthShort(sub.startMonth)}`;
      metaPrefix = isMulti
        ? formatIntervalLabel(status.intervalMonths, status.autoRenew)
        : catMeta.shortTitle;
    } else {
      // mode === 'expired'
      rightPrimary = utils.formatCurrency(status.amount, discreet);
      rightSecondary = `Venció ${formatYearMonthShort(status.cycleEnd)}`;
      metaPrefix = formatIntervalLabel(status.intervalMonths, false);
    }

    let validityHtml = '';
    if (isMulti && mode !== 'paused' && mode !== 'upcoming' && !status.isBeforeStart) {
      const total = Math.max(2, status.totalMonths);
      const filled = Math.max(0, Math.min(total, status.monthInCycle));
      let segClass = status.autoRenew ? 'is-auto' : 'is-manual';
      let validityLeft = '';
      let validityRight = '';

      if (mode === 'expired' || status.isExpired) {
        segClass = 'is-expired';
        validityLeft = formatCycleRange(status.cycleStart, status.cycleEnd);
        validityRight = 'Finalizado';
      } else {
        if (status.isLastMonth) {
          segClass = status.isFromPastCycle ? 'is-auto' : 'is-manual';
          validityLeft = `Último mes (${filled}/${total})`;
          validityRight = (status.autoRenew || status.isFromPastCycle) && status.nextPaymentMonth
            ? `Renueva ${formatYearMonthShort(status.nextPaymentMonth)}`
            : `Fin ${formatYearMonthShort(status.cycleEnd)}`;
        } else {
          validityLeft = `Mes ${filled} de ${total}`;
          validityRight = formatCycleRange(status.cycleStart, status.cycleEnd);
        }
      }

      let segsHtml = '';
      for (let i = 1; i <= total; i++) {
        segsHtml += `<span class="sub-seg-bar${i <= filled ? ` ${segClass}` : ''}"></span>`;
      }

      validityHtml = `
        <div class="sub-validity-wrap">
          <div class="sub-validity-labels tabular">
            <span>${utils.escapeHtml(validityLeft)}</span>
            <span>${utils.escapeHtml(validityRight)}</span>
          </div>
          <div class="sub-seg-row${total > 12 ? ' is-dense' : ''}" aria-hidden="true">${segsHtml}</div>
        </div>
      `;
    }

    let actionPillHtml = '';
    if (mode === 'expired' || (!status.autoRenew && status.isLastMonth && !status.isFromPastCycle && mode !== 'paused' && mode !== 'upcoming')) {
      actionPillHtml = `<button type="button" class="sub-inline-action-btn" data-sub-renew="${utils.escapeHtml(sub.id)}">Renovar</button>`;
    }

    const modeSpanHtml = status.autoRenew
      ? '<span class="sub-mode-auto">Automático</span>'
      : '<span class="sub-mode-manual">Manual</span>';

    const noteTooltip = discreet ? 'Nota oculta en modo discreto' : (sub.notes || '');
    const noteIndicatorHtml = sub.notes
      ? `<span class="note-indicator" title="${utils.escapeHtml(noteTooltip)}" aria-label="Tiene nota"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg></span>`
      : '';

    card.innerHTML = `
      <div class="row-main">
        <div class="row-left">
          <span class="row-icon-slot"></span>
          <div class="row-info">
            <div class="sub-name-line">
              <span class="row-name">${utils.escapeHtml(sub.name)}</span>
              ${noteIndicatorHtml}
            </div>
            <div class="row-sub" style="margin-top: 3px;">${utils.escapeHtml(metaPrefix)} · ${modeSpanHtml}</div>
          </div>
        </div>
        <div class="row-right tabular">
          <div class="row-value">${utils.escapeHtml(rightPrimary)}</div>
          <div class="sub-row-subval">${utils.escapeHtml(rightSecondary)}</div>
          ${actionPillHtml}
        </div>
      </div>
      ${validityHtml}
    `;

    const slot = card.querySelector('.row-icon-slot');
    if (slot) {
      slot.replaceWith(logos.renderSubscriptionIconElement(sub, catMeta, { autoLogos }));
    }

    return card;
  }

  function renderView() {
    if (!host) return;
    const state = host.getState();
    const subs = Array.isArray(state.subscriptions) ? state.subscriptions : [];
    const discreet = Boolean(state.settings?.discreetMode);
    const autoLogos = state.settings?.autoLogos !== false;
    const nowYm = getCurrentYearMonth();
    const summary = computeSubscriptionsSummary(subs, nowYm);

    // 1. Hero
    const heroAmountEl = $('sub-hero-amount');
    if (heroAmountEl) {
      heroAmountEl.textContent = `${utils.formatCurrency(summary.monthlyTotal, discreet)} / mes`;
    }
    const annualEl = $('sub-hero-annual');
    if (annualEl) annualEl.textContent = utils.formatCurrency(summary.annualTotal, discreet);

    const curMonthLabel = $('sub-hero-month-cashflow-label');
    if (curMonthLabel) curMonthLabel.textContent = `Cobros ${formatYearMonthShort(nowYm, parseYearMonth(nowYm).year)}:`;
    const curMonthVal = $('sub-hero-month-cashflow');
    if (curMonthVal) curMonthVal.textContent = utils.formatCurrency(summary.currentMonthCashflow, discreet);

    // 2. Estado vacío global vs contenido
    const emptyEl = $('sub-empty-state');
    const contentWrap = $('sub-content-wrap');
    if (subs.length === 0) {
      if (emptyEl) emptyEl.classList.remove('hidden');
      if (contentWrap) contentWrap.classList.add('hidden');
      return;
    }
    if (emptyEl) emptyEl.classList.add('hidden');
    if (contentWrap) contentWrap.classList.remove('hidden');

    // 3. Calendario Anual 12 Meses
    const yearTitle = $('sub-calendar-year-title');
    if (yearTitle) yearTitle.textContent = String(selectedYear);

    const prevYearBtn = $('btn-sub-year-prev');
    if (prevYearBtn) prevYearBtn.disabled = selectedYear <= MIN_SUB_YEAR;
    const nextYearBtn = $('btn-sub-year-next');
    if (nextYearBtn) nextYearBtn.disabled = selectedYear >= MAX_SUB_YEAR;

    const todayBtn = $('btn-sub-today');
    if (todayBtn) {
      todayBtn.classList.toggle('hidden', selectedMonth === nowYm && selectedYear === parseYearMonth(nowYm).year);
    }

    const calendarData = buildYearCalendarData(subs, selectedYear);
    const gridEl = $('sub-calendar-grid');
    if (gridEl) {
      gridEl.innerHTML = '';
      const frag = document.createDocumentFragment();
      calendarData.forEach((cell) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sub-month-cell';
        btn.dataset.subMonth = cell.yearMonth;
        if (cell.yearMonth === selectedMonth) btn.classList.add('is-selected');
        if (cell.totalDueC === 0) btn.classList.add('is-zero');

        const amountText = cell.totalDueC > 0
          ? utils.formatCurrency(cell.totalDue, discreet)
          : (discreet ? '••••' : '0 €');

        btn.innerHTML = `
          <div class="sub-month-top">
            <span class="sub-month-name">${cell.shortLabel}</span>
          </div>
          <div class="sub-month-amount tabular">${utils.escapeHtml(amountText)}</div>
          <div class="sub-month-bar-track" aria-hidden="true">
            <div class="sub-month-bar-fill" style="width: ${cell.intensityPct}%"></div>
          </div>
        `;
        frag.appendChild(btn);
      });
      gridEl.appendChild(frag);
    }

    // 4. Barra de distribución por categoría
    const distCard = $('sub-distribution-card');
    if (distCard) {
      const showDist = summary.monthlyTotal > 0;
      distCard.classList.toggle('hidden', !showDist);
      if (showDist) {
        SUB_CATEGORY_KEYS.forEach((catKey) => {
          const bar = $(`sub-bar-${catKey}`);
          if (bar) bar.style.width = `${summary.pctExact[catKey].toFixed(2)}%`;
        });
        const legendEl = $('sub-legend-list');
        if (legendEl) {
          legendEl.innerHTML = SUB_CATEGORY_KEYS
            .filter((k) => summary.byCategory[k] > 0)
            .map((k) => {
              const meta = getCategoryMeta(k);
              return `
                <span class="legend-item">
                  <span class="legend-dot" style="background: ${meta.color};"></span>
                  ${utils.escapeHtml(meta.shortTitle)} <strong>${summary.pctRounded[k]}%</strong>
                </span>
              `;
            })
            .join('');
        }
        const annualPill = $('sub-dist-annual-pill');
        if (annualPill) {
          annualPill.textContent = `${utils.formatCurrency(summary.annualTotal, discreet)} / año`;
        }
      }
    }

    // 5. Renderizar vista unificada del mes seleccionado + vencidas/pausadas
    renderMonthBreakdownView(subs, selectedMonth, discreet, autoLogos);
    renderInactiveSubscriptions(subs, nowYm, discreet, autoLogos);
  }

  function renderMonthBreakdownView(subs, yearMonth, discreet, autoLogos) {
    const breakdown = getMonthBreakdown(subs, yearMonth);
    const titleEl = $('sub-month-header-title');
    if (titleEl) {
      titleEl.textContent = `Gastos de ${formatYearMonthLong(yearMonth)}`;
    }
    const totalsEl = $('sub-month-header-totals');
    if (totalsEl) {
      totalsEl.textContent = `Cobros: ${utils.formatCurrency(breakdown.totalDue, discreet)} · Prorrateo: ${utils.formatCurrency(breakdown.totalProrated, discreet)}/mes`;
    }

    const payBlock = $('sub-month-payments-block');
    const payList = $('sub-month-payments-list');
    const payTotalBadge = $('sub-month-payments-total');
    if (payList) {
      payList.innerHTML = '';
      if (breakdown.paymentsDue.length > 0) {
        if (payBlock) payBlock.classList.remove('hidden');
        if (payTotalBadge) payTotalBadge.textContent = utils.formatCurrency(breakdown.totalDue, discreet);
        const frag = document.createDocumentFragment();
        breakdown.paymentsDue.forEach(({ sub, status }) => {
          frag.appendChild(createSubscriptionCardElement(sub, status, { mode: 'payment', discreet, autoLogos }));
        });
        payList.appendChild(frag);
      } else if (payBlock) {
        payBlock.classList.add('hidden');
      }
    }

    const covBlock = $('sub-month-covered-block');
    const covList = $('sub-month-covered-list');
    if (covList && covBlock) {
      covList.innerHTML = '';
      if (breakdown.coveredFromEarlier.length > 0) {
        covBlock.classList.remove('hidden');
        const frag = document.createDocumentFragment();
        breakdown.coveredFromEarlier.forEach(({ sub, status }) => {
          frag.appendChild(createSubscriptionCardElement(sub, status, { mode: 'covered', discreet, autoLogos }));
        });
        covList.appendChild(frag);
      } else {
        covBlock.classList.add('hidden');
      }
    }

    const emptyMonth = $('sub-month-empty');
    if (emptyMonth) {
      const nothingInMonth = breakdown.paymentsDue.length === 0 && breakdown.coveredFromEarlier.length === 0;
      emptyMonth.classList.toggle('hidden', !nothingInMonth);
    }
  }

  function renderInactiveSubscriptions(subs, nowYm, discreet, autoLogos) {
    const upcomingEntries = [];
    const expiredEntries = [];
    const pausedEntries = [];

    subs.forEach((sub) => {
      if (!sub) return;
      const status = getSubscriptionStatusInMonth(sub, nowYm);
      if (sub.paused) pausedEntries.push({ sub, status });
      else if (status.isBeforeStart) upcomingEntries.push({ sub, status });
      else if (status.isExpired) expiredEntries.push({ sub, status });
    });

    upcomingEntries.sort((a, b) => String(a.sub.startMonth).localeCompare(String(b.sub.startMonth)));

    const upBlock = $('sub-all-upcoming-block');
    const upList = $('sub-all-upcoming-list');
    if (upBlock && upList) {
      upList.innerHTML = '';
      if (upcomingEntries.length > 0) {
        upBlock.classList.remove('hidden');
        const frag = document.createDocumentFragment();
        upcomingEntries.forEach(({ sub, status }) => {
          frag.appendChild(createSubscriptionCardElement(sub, status, { mode: 'upcoming', discreet, autoLogos }));
        });
        upList.appendChild(frag);
      } else {
        upBlock.classList.add('hidden');
      }
    }

    const expBlock = $('sub-all-expired-block');
    const expList = $('sub-all-expired-list');
    if (expBlock && expList) {
      expList.innerHTML = '';
      if (expiredEntries.length > 0) {
        expBlock.classList.remove('hidden');
        const frag = document.createDocumentFragment();
        expiredEntries.forEach(({ sub, status }) => {
          frag.appendChild(createSubscriptionCardElement(sub, status, { mode: 'expired', discreet, autoLogos }));
        });
        expList.appendChild(frag);
      } else {
        expBlock.classList.add('hidden');
      }
    }

    const pausedBlock = $('sub-all-paused-block');
    const pausedList = $('sub-all-paused-list');
    if (pausedBlock && pausedList) {
      pausedList.innerHTML = '';
      if (pausedEntries.length > 0) {
        pausedBlock.classList.remove('hidden');
        const frag = document.createDocumentFragment();
        pausedEntries.forEach(({ sub, status }) => {
          frag.appendChild(createSubscriptionCardElement(sub, status, { mode: 'paused', discreet, autoLogos }));
        });
        pausedList.appendChild(frag);
      } else {
        pausedBlock.classList.add('hidden');
      }
    }
  }

  // =========================================================================
  // Modal Añadir / Editar Suscripción
  // =========================================================================
  let cachedNativeMonthSupport = null;

  function supportsNativeMonthInput() {
    if (cachedNativeMonthSupport !== null) return cachedNativeMonthSupport;
    try {
      const test = document.createElement('input');
      test.type = 'month';
      test.value = 'not-a-month';
      cachedNativeMonthSupport = test.type === 'month' && test.value === '';
    } catch {
      cachedNativeMonthSupport = false;
    }
    return cachedNativeMonthSupport;
  }

  function syncStartMonthPickerMode() {
    const useNative = supportsNativeMonthInput();
    const nativeEl = $('sub-start-month-native');
    const fallbackEl = $('sub-start-month-fallback');
    const labelEl = $('sub-start-month-label');
    if (nativeEl) nativeEl.classList.toggle('hidden', !useNative);
    if (fallbackEl) fallbackEl.classList.toggle('hidden', useNative);
    if (labelEl) labelEl.setAttribute('for', useNative ? 'sub-start-month-native' : 'sub-start-month-select');
  }

  function populateYearOptions(targetYear) {
    const sel = $('sub-start-year-select');
    if (!sel) return;
    const minY = Math.min(1990, targetYear - 1);
    const maxY = Math.max(2050, targetYear + 1);
    sel.innerHTML = '';
    for (let y = minY; y <= maxY; y++) {
      const opt = document.createElement('option');
      opt.value = String(y);
      opt.textContent = String(y);
      sel.appendChild(opt);
    }
    sel.value = String(targetYear);
  }

  function setStartMonthValue(ym) {
    const { year, month } = parseYearMonth(ym);
    const cleanYm = `${year}-${String(month).padStart(2, '0')}`;
    const nativeEl = $('sub-start-month-native');
    if (nativeEl) nativeEl.value = cleanYm;
    const monthSel = $('sub-start-month-select');
    if (monthSel) monthSel.value = String(month).padStart(2, '0');
    populateYearOptions(year);
  }

  function readStartMonthValue() {
    if (supportsNativeMonthInput()) {
      return ($('sub-start-month-native')?.value || '').trim();
    }
    const monthVal = $('sub-start-month-select')?.value || '';
    const yearVal = $('sub-start-year-select')?.value || '';
    return monthVal && yearVal ? `${yearVal}-${monthVal}` : '';
  }

  function renderQuickCatalogChips() {
    const wrap = $('sub-quick-chips');
    if (!wrap) return;
    wrap.innerHTML = '';
    const frag = document.createDocumentFragment();
    QUICK_CATALOG.forEach((entry, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sub-quick-chip';
      btn.dataset.quickIdx = String(idx);
      btn.textContent = entry.name;
      frag.appendChild(btn);
    });
    wrap.appendChild(frag);
  }

  function syncIntervalChips(intervalVal) {
    document.querySelectorAll('[data-sub-interval]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.subInterval) === Number(intervalVal));
    });
  }

  function updateModalLogoPreview(immediate = false) {
    const slot = $('sub-logo-preview');
    if (!slot || !host) return;
    const renderNow = () => {
      const state = host.getState();
      const name = $('sub-name')?.value.trim() || '';
      const category = $('sub-category')?.value || 'otros';
      const el = logos.renderSubscriptionIconElement(
        { name, category },
        getCategoryMeta(category),
        { autoLogos: state.settings?.autoLogos !== false }
      );
      slot.innerHTML = '';
      slot.appendChild(el);
    };
    clearTimeout(subLogoPreviewTimer);
    if (immediate) {
      subLogoPreviewTimer = null;
      renderNow();
    } else {
      subLogoPreviewTimer = setTimeout(() => {
        subLogoPreviewTimer = null;
        renderNow();
      }, 450);
    }
  }

  function updateModalAutoRenewHelper() {
    const checked = Boolean($('sub-auto-renew')?.checked);
    const desc = $('sub-auto-renew-desc');
    if (!desc) return;
    desc.textContent = checked
      ? 'Automático: se proyectará de nuevo cada vez que toque renovar en el calendario'
      : 'Manual: mostrará la vigencia y te avisará al finalizar sin proyectar nuevos cobros';
  }

  function updateModalLiveMetrics() {
    const amountRaw = parseFloat($('sub-amount')?.value);
    const intervalRaw = Math.round(Number($('sub-interval')?.value));
    const interval = Number.isFinite(intervalRaw) ? Math.max(1, Math.min(24, intervalRaw)) : 1;
    const startYm = readStartMonthValue();
    const card = $('sub-live-metrics');
    if (!card) return;

    const validAmount = Number.isFinite(amountRaw) && amountRaw >= 0;
    const { monthlyC, annualC } = computeEquivalentCents(validAmount ? amountRaw : 0, interval);
    $('sub-metric-monthly').textContent = `${utils.formatCurrency(utils.fromCents(monthlyC))}/mes`;
    $('sub-metric-annual').textContent = `${utils.formatCurrency(utils.fromCents(annualC))}/año`;

    const validityWrap = $('sub-metric-validity-wrap');
    const validityEl = $('sub-metric-validity');
    const validityLabel = $('sub-metric-validity-label');
    if (validityWrap && validityEl) {
      if (interval > 1 && storage.isValidYearMonth(startYm)) {
        const endYm = fromMonthIndex(toMonthIndex(startYm) + interval - 1);
        validityWrap.classList.remove('hidden');
        if (validityLabel) validityLabel.textContent = `Cubre (${interval} m)`;
        validityEl.textContent = formatCycleRange(startYm, endYm);
      } else {
        validityWrap.classList.add('hidden');
      }
    }
  }

  function updateNotesCounter() {
    const input = $('sub-notes');
    const counter = $('sub-notes-counter');
    if (input && counter) {
      counter.textContent = `${input.value.length}/200`;
    }
  }

  function populateSubscriptionModalFields(sub, { title, saveLabel, showQuickCatalog, showPaused, showDelete, showRenew, showResume, showDraftActions, fieldId }) {
    const modalTitle = $('sub-modal-title');
    const saveBtn = $('btn-save-sub');
    if (modalTitle) modalTitle.textContent = title;
    if (saveBtn) saveBtn.textContent = saveLabel;

    $('sub-id').value = fieldId || '';
    $('sub-name').value = sub?.name || '';
    $('sub-amount').value = sub && sub.amount !== undefined && sub.amount !== null ? String(sub.amount) : '';
    const initInterval = sub?.intervalMonths || 1;
    $('sub-interval').value = String(initInterval);
    syncIntervalChips(initInterval);

    const initYm = sub?.startMonth || selectedMonth;
    syncStartMonthPickerMode();
    setStartMonthValue(initYm);

    $('sub-category').value = sub?.category || 'streaming';
    $('sub-auto-renew').checked = sub ? sub.autoRenew !== false : true;
    $('sub-paused').checked = Boolean(sub?.paused);
    $('sub-notes').value = sub?.notes || '';

    $('sub-quick-catalog-wrap')?.classList.toggle('hidden', !showQuickCatalog);
    if (showQuickCatalog) renderQuickCatalogChips();

    $('sub-paused-wrap')?.classList.toggle('hidden', !showPaused);
    $('sub-delete-wrap')?.classList.toggle('hidden', !showDelete);
    $('sub-renew-wrap')?.classList.toggle('hidden', !showRenew);
    $('sub-resume-wrap')?.classList.toggle('hidden', !showResume);
    $('sub-draft-actions-wrap')?.classList.toggle('hidden', !showDraftActions);

    updateModalAutoRenewHelper();
    updateNotesCounter();
    updateModalLiveMetrics();
    updateModalLogoPreview(true);
  }

  function openSubscriptionModal(subId = null) {
    if (!host) return;
    draftSaveCallback = null;
    draftSaveAndApplyCallback = null;
    const state = host.getState();
    const subs = Array.isArray(state.subscriptions) ? state.subscriptions : [];
    const existing = subId ? subs.find((s) => s.id === subId) : null;
    const isEdit = Boolean(existing);

    let showRenew = false;
    if (isEdit && !existing.paused && existing.autoRenew === false) {
      const stNow = getSubscriptionStatusInMonth(existing, getCurrentYearMonth());
      showRenew = !stNow.isFromPastCycle && (stNow.isExpired || stNow.isLastMonth);
    }

    populateSubscriptionModalFields(existing, {
      title: isEdit ? 'Editar suscripción' : 'Nueva suscripción',
      saveLabel: isEdit ? 'Guardar' : 'Añadir',
      showQuickCatalog: !isEdit,
      showPaused: isEdit,
      showDelete: isEdit,
      showRenew,
      showResume: Boolean(isEdit && existing.paused),
      showDraftActions: false,
      fieldId: isEdit ? existing.id : ''
    });

    host.openModal('modal-subscription');
    clearTimeout(subModalFocusTimer);
    if (!isEdit) {
      subModalFocusTimer = setTimeout(() => {
        subModalFocusTimer = null;
        if ($('modal-subscription')?.classList.contains('is-open')) {
          $('sub-name')?.focus();
        }
      }, 140);
    }
  }

  function openDraftSubscriptionModal(draftSub, { title = 'Revisar', saveLabel = 'Guardar', showPaused = false, onSaveDraft = null, onSaveAndApply = null } = {}) {
    if (!host || !draftSub) return;
    draftSaveCallback = typeof onSaveDraft === 'function' ? onSaveDraft : null;
    draftSaveAndApplyCallback = typeof onSaveAndApply === 'function' ? onSaveAndApply : null;

    populateSubscriptionModalFields(draftSub, {
      title,
      saveLabel,
      showQuickCatalog: false,
      showPaused: Boolean(showPaused || draftSub.paused),
      showDelete: false,
      showRenew: false,
      showResume: false,
      showDraftActions: Boolean(draftSaveCallback && draftSaveAndApplyCallback),
      fieldId: draftSub.id || ''
    });

    host.openModal('modal-subscription');
  }

  async function submitSubscriptionForm({ applyImmediately = false, renewCycle = false, forceResume = false } = {}) {
    if (!host || savingSub) return;
    const id = $('sub-id').value.trim();
    const name = $('sub-name').value.trim().slice(0, 80);
    const rawAmount = parseFloat($('sub-amount').value);
    const rawInterval = Math.round(Number($('sub-interval').value));
    const startMonth = readStartMonthValue();
    const category = $('sub-category').value;
    const autoRenew = Boolean($('sub-auto-renew').checked);
    const paused = Boolean($('sub-paused').checked);
    const notes = $('sub-notes').value.trim().slice(0, 200);

    if (!name) {
      host.showToast('Introduce el nombre del servicio o gasto fijo.', 'error');
      $('sub-name')?.focus();
      return;
    }
    if (!Number.isFinite(rawAmount) || rawAmount < 0 || rawAmount > 1e9) {
      host.showToast('Introduce un importe válido mayor o igual a 0 €.', 'error');
      $('sub-amount')?.focus();
      return;
    }
    if (!Number.isFinite(rawInterval) || rawInterval < 1 || rawInterval > 24) {
      host.showToast('La periodicidad debe estar entre 1 y 24 meses.', 'error');
      $('sub-interval')?.focus();
      return;
    }
    if (!storage.isValidYearMonth(startMonth)) {
      host.showToast('Selecciona un mes y año válidos.', 'error');
      return;
    }

    const isDraftMode = typeof draftSaveCallback === 'function';
    if (isDraftMode) {
      const cb = (applyImmediately === true && typeof draftSaveAndApplyCallback === 'function')
        ? draftSaveAndApplyCallback
        : draftSaveCallback;
      const nextDraft = storage.normalizeSubscription({
        id: id || utils.generateId('sub'),
        name,
        amount: utils.roundMoney(rawAmount),
        intervalMonths: rawInterval,
        startMonth,
        autoRenew,
        category,
        paused,
        notes: notes || undefined,
        createdAt: Date.now()
      });
      savingSub = true;
      try {
        draftSaveCallback = null;
        draftSaveAndApplyCallback = null;
        host.closeModal('modal-subscription', { deferSwReload: true });
        await cb(nextDraft);
        if (typeof host.checkPendingSwReload === 'function') {
          host.checkPendingSwReload();
        }
      } finally {
        savingSub = false;
      }
      return;
    }

    savingSub = true;
    const saveBtn = $('btn-save-sub');
    const renewModalBtn = $('btn-renew-sub');
    const resumeModalBtn = $('btn-resume-sub');
    if (saveBtn) saveBtn.disabled = true;
    if (renewModalBtn) renewModalBtn.disabled = true;
    if (resumeModalBtn) resumeModalBtn.disabled = true;

    try {
      const targetState = host.getState();
      if (!Array.isArray(targetState.subscriptions)) targetState.subscriptions = [];
      const prevSubs = targetState.subscriptions;
      const existing = id ? prevSubs.find((s) => s.id === id) : null;
      if (id && !existing) {
        host.closeModal('modal-subscription');
        host.renderAll();
        host.showToast('Esta suscripción ya no existe (puede haberse eliminado en otra pestaña).', 'error');
        return;
      }

      let finalStartMonth = startMonth;
      let finalPaused = existing ? paused : false;
      let finalPastCycles = existing?.pastCycles;
      let toastText = existing ? 'Suscripción actualizada.' : 'Suscripción añadida.';

      if (existing && renewCycle) {
        const nowYm = getCurrentYearMonth();
        const statusNow = getSubscriptionStatusInMonth(existing, nowYm);
        const existingStartIdx = toMonthIndex(existing.startMonth);
        const existingInterval = Math.max(1, Math.min(24, Math.round(Number(existing.intervalMonths) || 1)));
        const existingEndIdx = Number.isFinite(existingStartIdx) ? existingStartIdx + existingInterval - 1 : toMonthIndex(nowYm);
        const autoNextStartYm = !statusNow.isExpired
          ? fromMonthIndex(existingEndIdx + 1)
          : nowYm;
        const userMovedStartForward = startMonth !== existing.startMonth && toMonthIndex(startMonth) > existingStartIdx;
        finalStartMonth = userMovedStartForward ? startMonth : autoNextStartYm;
        if (!storage.isValidYearMonth(finalStartMonth)) {
          host.showToast('La fecha de renovación queda fuera del rango permitido.', 'error');
          return;
        }
        const prevCycles = Array.isArray(existing.pastCycles) ? existing.pastCycles.slice() : [];
        if (
          storage.isValidYearMonth(existing.startMonth) &&
          existingEndIdx < toMonthIndex(finalStartMonth) &&
          !prevCycles.some((c) => c && c.startMonth === existing.startMonth)
        ) {
          prevCycles.push({
            startMonth: existing.startMonth,
            intervalMonths: existingInterval,
            amount: existing.amount
          });
        }
        finalPastCycles = prevCycles;
        finalPaused = false;
      } else if (existing && forceResume) {
        finalPaused = false;
      }

      const nextSub = storage.normalizeSubscription({
        id: existing ? existing.id : utils.generateId('sub'),
        name,
        amount: utils.roundMoney(rawAmount),
        intervalMonths: rawInterval,
        startMonth: finalStartMonth,
        autoRenew,
        category,
        paused: finalPaused,
        notes: notes || undefined,
        createdAt: existing?.createdAt || Date.now(),
        pastCycles: finalPastCycles
      });

      targetState.subscriptions = existing
        ? prevSubs.map((s) => (s.id === existing.id ? nextSub : s))
        : [...prevSubs, nextSub];

      if (!(await host.persistState())) {
        if (host.getState() === targetState) targetState.subscriptions = prevSubs;
        return;
      }
      if (host.getState() !== targetState) return;

      if (existing && renewCycle) {
        selectedMonth = finalStartMonth;
        selectedYear = parseYearMonth(finalStartMonth).year;
        toastText = `«${nextSub.name}» renovada desde ${formatYearMonthShort(finalStartMonth)}.`;
      } else if (existing && forceResume) {
        toastText = `«${nextSub.name}» reactivada.`;
      } else if (!existing && finalStartMonth !== selectedMonth) {
        // Si el usuario creó un pago en otro mes/año, situamos la vista en ese mes para que lo vea al instante
        selectedMonth = finalStartMonth;
        selectedYear = parseYearMonth(finalStartMonth).year;
      }

      host.closeModal('modal-subscription');
      host.renderAll();
      host.showToast(toastText, 'success');
    } finally {
      savingSub = false;
      if (saveBtn) saveBtn.disabled = false;
      if (renewModalBtn) renewModalBtn.disabled = false;
      if (resumeModalBtn) resumeModalBtn.disabled = false;
    }
  }

  function requestDeleteSubscription(subId) {
    if (!host || savingSub) return;
    const state = host.getState();
    const sub = (state.subscriptions || []).find((s) => s.id === subId);
    if (!sub) return;

    host.openConfirm({
      title: 'Eliminar suscripción',
      message: `¿Seguro que quieres eliminar «${sub.name}»?`,
      confirmText: 'Eliminar',
      danger: true,
      onConfirm: async () => {
        if (savingSub) return;
        savingSub = true;
        const saveBtn = $('btn-save-sub');
        const delBtn = $('btn-delete-sub');
        if (saveBtn) saveBtn.disabled = true;
        if (delBtn) delBtn.disabled = true;
        try {
          const targetState = host.getState();
          const prevSubs = targetState.subscriptions || [];
          targetState.subscriptions = prevSubs.filter((s) => s.id !== sub.id);
          if (!(await host.persistState())) {
            if (host.getState() === targetState) targetState.subscriptions = prevSubs;
            return;
          }
          if (host.getState() !== targetState) return;
          host.closeModal('modal-subscription', { deferSwReload: true });
          host.renderAll();
          host.showToast('Suscripción eliminada.', 'info');
        } finally {
          savingSub = false;
          if (saveBtn) saveBtn.disabled = false;
          if (delBtn) delBtn.disabled = false;
        }
      }
    });
  }

  async function renewSubscription(subId) {
    if (!host || savingSub) return;
    savingSub = true;
    try {
      const targetState = host.getState();
      const prevSubs = targetState.subscriptions || [];
      const existing = prevSubs.find((s) => s.id === subId);
      if (!existing) return;

      const nowYm = getCurrentYearMonth();
      const statusNow = getSubscriptionStatusInMonth(existing, nowYm);
      const existingStartIdx = toMonthIndex(existing.startMonth);
      const existingInterval = Math.max(1, Math.min(24, Math.round(Number(existing.intervalMonths) || 1)));
      const existingEndIdx = Number.isFinite(existingStartIdx) ? existingStartIdx + existingInterval - 1 : toMonthIndex(nowYm);

      // Si el ciclo vigente aún no ha vencido (en curso o futuro), encadena justo tras su fin; si ya venció, arranca este mes
      const nextStartYm = !statusNow.isExpired
        ? fromMonthIndex(existingEndIdx + 1)
        : nowYm;
      if (!storage.isValidYearMonth(nextStartYm)) {
        host.showToast('La fecha de renovación queda fuera del rango permitido.', 'error');
        return;
      }

      const prevCycles = Array.isArray(existing.pastCycles) ? existing.pastCycles.slice() : [];
      if (storage.isValidYearMonth(existing.startMonth) && existingEndIdx < toMonthIndex(nextStartYm)) {
        prevCycles.push({
          startMonth: existing.startMonth,
          intervalMonths: existingInterval,
          amount: existing.amount
        });
      }

      const updated = storage.normalizeSubscription({
        ...existing,
        startMonth: nextStartYm,
        paused: false,
        pastCycles: prevCycles
      });

      targetState.subscriptions = prevSubs.map((s) => (s.id === existing.id ? updated : s));
      if (!(await host.persistState())) {
        if (host.getState() === targetState) targetState.subscriptions = prevSubs;
        return;
      }
      if (host.getState() !== targetState) return;

      selectedMonth = nextStartYm;
      selectedYear = parseYearMonth(nextStartYm).year;
      if ($('modal-subscription')?.classList.contains('is-open')) {
        host.closeModal('modal-subscription');
      }
      host.renderAll();
      host.showToast(`«${existing.name}» renovada desde ${formatYearMonthShort(nextStartYm)}.`, 'success');
    } finally {
      savingSub = false;
    }
  }

  async function resumeSubscription(subId) {
    if (!host || savingSub) return;
    savingSub = true;
    try {
      const targetState = host.getState();
      const prevSubs = targetState.subscriptions || [];
      const existing = prevSubs.find((s) => s.id === subId);
      if (!existing) return;

      const updated = storage.normalizeSubscription({ ...existing, paused: false });
      targetState.subscriptions = prevSubs.map((s) => (s.id === existing.id ? updated : s));
      if (!(await host.persistState())) {
        if (host.getState() === targetState) targetState.subscriptions = prevSubs;
        return;
      }
      if (host.getState() !== targetState) return;

      if ($('modal-subscription')?.classList.contains('is-open')) {
        host.closeModal('modal-subscription');
      }
      host.renderAll();
      host.showToast(`«${existing.name}» reactivada.`, 'success');
    } finally {
      savingSub = false;
    }
  }

  function bindEvents() {
    const heroEl = $('sub-hero-amount');
    if (heroEl) {
      heroEl.addEventListener('click', () => {
        heroEl.blur();
        host?.toggleDiscreetMode?.();
      });
      heroEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          host?.toggleDiscreetMode?.();
        }
      });
    }

    $('btn-sub-empty-add')?.addEventListener('click', () => openSubscriptionModal(null));

    $('btn-sub-year-prev')?.addEventListener('click', () => {
      if (selectedYear <= MIN_SUB_YEAR) return;
      selectedYear -= 1;
      const { month } = parseYearMonth(selectedMonth);
      selectedMonth = `${selectedYear}-${String(month).padStart(2, '0')}`;
      renderView();
    });

    $('btn-sub-year-next')?.addEventListener('click', () => {
      if (selectedYear >= MAX_SUB_YEAR) return;
      selectedYear += 1;
      const { month } = parseYearMonth(selectedMonth);
      selectedMonth = `${selectedYear}-${String(month).padStart(2, '0')}`;
      renderView();
    });

    $('btn-sub-today')?.addEventListener('click', () => {
      const nowYm = getCurrentYearMonth();
      selectedMonth = nowYm;
      selectedYear = parseYearMonth(nowYm).year;
      renderView();
    });

    $('sub-calendar-grid')?.addEventListener('click', (e) => {
      const cell = e.target.closest('[data-sub-month]');
      if (!cell) return;
      selectedMonth = cell.dataset.subMonth;
      selectedYear = parseYearMonth(selectedMonth).year;
      renderView();
    });

    // Delegación de clics sobre listas de suscripciones (editar, renovar, reactivar)
    const contentWrap = $('sub-content-wrap');
    contentWrap?.addEventListener('click', (e) => {
      const renewBtn = e.target.closest('[data-sub-renew]');
      if (renewBtn) {
        e.stopPropagation();
        renewSubscription(renewBtn.dataset.subRenew);
        return;
      }
      const resumeBtn = e.target.closest('[data-sub-resume]');
      if (resumeBtn) {
        e.stopPropagation();
        resumeSubscription(resumeBtn.dataset.subResume);
        return;
      }
      const card = e.target.closest('.sub-card[data-sub-id]');
      if (card) {
        openSubscriptionModal(card.dataset.subId);
      }
    });

    // Eventos del modal
    $('sub-quick-chips')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-quick-idx]');
      if (!chip) return;
      const preset = QUICK_CATALOG[Number(chip.dataset.quickIdx)];
      if (!preset) return;
      $('sub-name').value = preset.name;
      $('sub-category').value = preset.category;
      $('sub-interval').value = String(preset.intervalMonths);
      $('sub-auto-renew').checked = preset.autoRenew !== false;
      syncIntervalChips(preset.intervalMonths);
      updateModalAutoRenewHelper();
      updateModalLiveMetrics();
      updateModalLogoPreview(true);
      $('sub-amount')?.focus();
    });

    document.querySelectorAll('[data-sub-interval]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.subInterval);
        $('sub-interval').value = String(val);
        syncIntervalChips(val);
        updateModalLiveMetrics();
      });
    });

    $('sub-name')?.addEventListener('input', () => updateModalLogoPreview(false));
    $('sub-category')?.addEventListener('change', () => updateModalLogoPreview(true));
    $('sub-amount')?.addEventListener('input', updateModalLiveMetrics);
    $('sub-interval')?.addEventListener('input', (e) => {
      syncIntervalChips(Number(e.target.value));
      updateModalLiveMetrics();
    });
    $('sub-start-month-native')?.addEventListener('input', updateModalLiveMetrics);
    $('sub-start-month-native')?.addEventListener('change', updateModalLiveMetrics);
    $('sub-start-month-select')?.addEventListener('change', updateModalLiveMetrics);
    $('sub-start-year-select')?.addEventListener('change', updateModalLiveMetrics);
    $('sub-auto-renew')?.addEventListener('change', updateModalAutoRenewHelper);
    $('sub-notes')?.addEventListener('input', updateNotesCounter);

    $('btn-save-sub')?.addEventListener('click', () => submitSubscriptionForm({ applyImmediately: false }));
    $('btn-sub-draft-save-only')?.addEventListener('click', () => submitSubscriptionForm({ applyImmediately: false }));
    $('btn-sub-draft-save-apply')?.addEventListener('click', () => submitSubscriptionForm({ applyImmediately: true }));
    $('form-subscription')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitSubscriptionForm({ applyImmediately: false });
    });
    $('btn-delete-sub')?.addEventListener('click', () => {
      const id = $('sub-id')?.value.trim();
      if (id) requestDeleteSubscription(id);
    });
    $('btn-renew-sub')?.addEventListener('click', () => {
      const id = $('sub-id')?.value.trim();
      if (id) submitSubscriptionForm({ renewCycle: true });
    });
    $('btn-resume-sub')?.addEventListener('click', () => {
      const id = $('sub-id')?.value.trim();
      if (id) submitSubscriptionForm({ forceResume: true });
    });
  }

  MP.subscriptions = {
    SUB_CATEGORIES,
    SUB_CATEGORY_KEYS,
    QUICK_CATALOG,
    getCurrentYearMonth,
    toMonthIndex,
    fromMonthIndex,
    formatYearMonthShort,
    formatYearMonthLong,
    formatCycleRange,
    formatIntervalLabel,
    computeEquivalentCents,
    getSubscriptionStatusInMonth,
    isCountedInActiveRunRate,
    computeSubscriptionsSummary,
    getMonthBreakdown,
    buildYearCalendarData,
    init,
    bindEvents,
    renderView,
    openModal: openSubscriptionModal,
    openDraftModal: openDraftSubscriptionModal,
    resetUiState,
    cleanup,
    clearDomForLock
  };
})();
