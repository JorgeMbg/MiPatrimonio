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
    if (n === 1) return autoRenew ? 'Mensual' : 'Pago único (1 mes)';
    if (n === 12) return autoRenew ? 'Anual' : 'Bono 12 meses';
    if (n === 6) return autoRenew ? 'Cada 6 meses' : 'Bono 6 meses';
    if (n === 3) return autoRenew ? 'Trimestral' : 'Bono 3 meses';
    return autoRenew ? `Cada ${n} meses` : `Bono ${n} meses`;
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
    if (sub.autoRenew !== false) return true;
    // Para bonos sin autorrenovación, cuenta mientras no haya vencido respecto al mes de referencia
    const status = getSubscriptionStatusInMonth(sub, refYearMonth);
    return !status.isExpired;
  }

  function computeSubscriptionsSummary(subscriptions, refYearMonth = getCurrentYearMonth()) {
    const list = Array.isArray(subscriptions) ? subscriptions : [];
    let monthlyTotalC = 0;
    let annualTotalC = 0;
    let currentMonthCashflowC = 0;
    let activeCount = 0;
    let pausedCount = 0;
    let expiredCount = 0;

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
  let host = null;
  let selectedYear = new Date().getFullYear();
  let selectedMonth = getCurrentYearMonth();
  let activeSubTab = 'month'; // 'month' | 'all'
  let activeAllSort = 'monthly-desc';
  let subLogoPreviewTimer = null;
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
    activeSubTab = 'month';
    activeAllSort = 'monthly-desc';
  }

  function cleanup() {
    clearTimeout(subLogoPreviewTimer);
    subLogoPreviewTimer = null;
    savingSub = false;
    draftSaveCallback = null;
    draftSaveAndApplyCallback = null;
  }

  function clearDomForLock() {
    cleanup();
    resetUiState();
    const form = $('form-subscription');
    if (form && typeof form.reset === 'function') form.reset();
    ['sub-hero-amount'].forEach((id) => {
      const el = $(id);
      if (el) el.textContent = '0,00 €';
    });
    ['sub-hero-annual', 'sub-hero-month-cashflow', 'sub-hero-count', 'sub-month-header-title', 'sub-month-header-totals'].forEach((id) => {
      const el = $(id);
      if (el) el.textContent = '';
    });
    ['sub-calendar-grid', 'sub-legend-list', 'sub-month-payments-list', 'sub-month-covered-list', 'sub-all-active-list', 'sub-all-expired-list', 'sub-all-paused-list', 'sub-logo-preview'].forEach((id) => {
      const el = $(id);
      if (el) el.innerHTML = '';
    });
  }

  function getCategoryMeta(catKey) {
    return SUB_CATEGORIES[catKey] || SUB_CATEGORIES.otros;
  }

  // Determina los meses cubiertos por pagos multi-mes del mes actualmente seleccionado
  // para resaltarlos visualmente en la rejilla del calendario anual.
  function computeCoveredSpanSet(subscriptions, selectedYm) {
    const spanSet = new Set();
    const breakdown = getMonthBreakdown(subscriptions, selectedYm);
    const relevant = [
      ...breakdown.paymentsDue.filter((e) => e.status.intervalMonths > 1),
      ...breakdown.coveredFromEarlier
    ];
    relevant.forEach(({ status }) => {
      const sIdx = toMonthIndex(status.cycleStart);
      const eIdx = toMonthIndex(status.cycleEnd);
      if (!Number.isFinite(sIdx) || !Number.isFinite(eIdx)) return;
      for (let i = sIdx; i <= eIdx; i++) {
        spanSet.add(fromMonthIndex(i));
      }
    });
    return spanSet;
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
    if (mode === 'covered') card.classList.add('is-covered-row');
    if (mode === 'paused') card.classList.add('is-paused-row');
    if (mode === 'expired') card.classList.add('is-expired-row');
    card.dataset.subId = sub.id;

    let rightPrimary = '';
    let rightSecondary = '';
    let metaLine = '';

    if (mode === 'payment') {
      rightPrimary = utils.formatCurrency(status.amount, discreet);
      rightSecondary = isMulti
        ? `${utils.formatCurrency(status.monthlyEquivalent, discreet)}/mes`
        : 'Mensual';
      metaLine = isMulti
        ? `${formatIntervalLabel(status.intervalMonths, status.autoRenew)} · ${formatCycleRange(status.cycleStart, status.cycleEnd)}`
        : catMeta.shortTitle;
    } else if (mode === 'covered') {
      rightPrimary = `${utils.formatCurrency(status.monthlyEquivalent, discreet)}/mes`;
      rightSecondary = `Pagado en ${formatYearMonthShort(status.cycleStart)} (${utils.formatCurrency(status.amount, discreet)})`;
      metaLine = `${formatIntervalLabel(status.intervalMonths, status.autoRenew)} · Cubre ${formatCycleRange(status.cycleStart, status.cycleEnd)}`;
    } else if (mode === 'expired') {
      rightPrimary = utils.formatCurrency(status.amount, discreet);
      rightSecondary = `Venció en ${formatYearMonthShort(status.cycleEnd)}`;
      metaLine = `${formatIntervalLabel(status.intervalMonths, false)} · ${formatCycleRange(status.cycleStart, status.cycleEnd)}`;
    } else if (mode === 'paused') {
      rightPrimary = `${utils.formatCurrency(status.monthlyEquivalent, discreet)}/mes`;
      rightSecondary = isMulti ? `${utils.formatCurrency(status.amount, discreet)} / ${status.intervalMonths} m` : 'Pausada';
      metaLine = `${catMeta.shortTitle} · ${formatIntervalLabel(status.intervalMonths, status.autoRenew)}`;
    } else {
      // mode === 'all'
      rightPrimary = `${utils.formatCurrency(status.monthlyEquivalent, discreet)}/mes`;
      rightSecondary = isMulti
        ? `${utils.formatCurrency(status.amount, discreet)} cada ${status.intervalMonths} m`
        : formatIntervalLabel(1, status.autoRenew);
      if (isMulti) {
        metaLine = status.isBeforeStart
          ? `Empieza en ${formatYearMonthShort(sub.startMonth)} · ${formatIntervalLabel(status.intervalMonths, status.autoRenew)}`
          : `${formatIntervalLabel(status.intervalMonths, status.autoRenew)} · ${formatCycleRange(status.cycleStart, status.cycleEnd)}`;
      } else {
        metaLine = catMeta.shortTitle;
      }
    }

    let validityHtml = '';
    if (isMulti && mode !== 'paused' && !status.isBeforeStart) {
      const pct = Math.max(0, Math.min(100, status.progressPct));
      let fillClass = 'sub-validity-fill';
      let validityLeft = '';
      let validityRight = '';

      if (mode === 'expired' || status.isExpired) {
        fillClass += ' is-expired';
        validityLeft = `Vigencia finalizada (${formatCycleRange(status.cycleStart, status.cycleEnd)})`;
        validityRight = 'Sin renovar';
      } else {
        if (status.isLastMonth) fillClass += ' is-ending';
        validityLeft = `Mes ${status.monthInCycle} de ${status.totalMonths}`;
        if (status.isLastMonth) {
          validityRight = status.autoRenew && status.nextPaymentMonth
            ? `Próximo cobro: ${formatYearMonthShort(status.nextPaymentMonth)}`
            : `Último mes (${formatYearMonthShort(status.cycleEnd)})`;
        } else {
          validityRight = `Hasta ${formatYearMonthShort(status.cycleEnd)}`;
        }
      }

      validityHtml = `
        <div class="sub-validity-wrap">
          <div class="sub-validity-labels tabular">
            <span>${utils.escapeHtml(validityLeft)}</span>
            <span>${utils.escapeHtml(validityRight)}</span>
          </div>
          <div class="sub-validity-track" aria-hidden="true">
            <div class="${fillClass}" style="width: ${pct}%"></div>
          </div>
        </div>
      `;
    }

    let actionPillHtml = '';
    if (mode === 'expired' || (!status.autoRenew && status.isLastMonth && mode !== 'paused')) {
      actionPillHtml = `<button type="button" class="sub-inline-action-btn" data-sub-renew="${utils.escapeHtml(sub.id)}">Renovar</button>`;
    } else if (mode === 'paused') {
      actionPillHtml = `<button type="button" class="sub-inline-action-btn" data-sub-resume="${utils.escapeHtml(sub.id)}">Reactivar</button>`;
    }

    const notesHtml = sub.notes
      ? `<div class="sub-row-note">${utils.escapeHtml(sub.notes)}</div>`
      : '';

    card.innerHTML = `
      <div class="row-main">
        <div class="row-left">
          <span class="row-icon-slot"></span>
          <div class="row-info">
            <div class="sub-title-line">
              <span class="row-name">${utils.escapeHtml(sub.name)}</span>
              ${!status.autoRenew && isMulti ? '<span class="sub-kind-pill">Bono</span>' : ''}
            </div>
            <div class="row-sub">${utils.escapeHtml(metaLine)}</div>
            ${notesHtml}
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

    const countEl = $('sub-hero-count');
    if (countEl) {
      const parts = [`${summary.activeCount} ${summary.activeCount === 1 ? 'activa' : 'activas'}`];
      if (summary.expiredCount > 0) {
        parts.push(`${summary.expiredCount} ${summary.expiredCount === 1 ? 'vencida' : 'vencidas'}`);
      }
      if (summary.pausedCount > 0) {
        parts.push(`${summary.pausedCount} ${summary.pausedCount === 1 ? 'pausada' : 'pausadas'}`);
      }
      countEl.textContent = parts.join(' · ');
    }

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

    const todayBtn = $('btn-sub-today');
    if (todayBtn) {
      todayBtn.classList.toggle('hidden', selectedMonth === nowYm && selectedYear === parseYearMonth(nowYm).year);
    }

    const calendarData = buildYearCalendarData(subs, selectedYear);
    const coveredSpanSet = computeCoveredSpanSet(subs, selectedMonth);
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
        if (cell.yearMonth === nowYm) btn.classList.add('is-current');
        if (coveredSpanSet.has(cell.yearMonth) && cell.yearMonth !== selectedMonth) {
          btn.classList.add('is-covered-span');
        }
        if (cell.totalDueC === 0) btn.classList.add('is-zero');

        const dotsHtml = cell.multiMonthPayments.slice(0, 3).map(({ sub }) => {
          const c = getCategoryMeta(sub.category).color;
          return `<span class="sub-month-dot" style="background:${c}" title="${utils.escapeHtml(sub.name)}"></span>`;
        }).join('') + (cell.multiMonthPayments.length > 3 ? `<span class="sub-month-more">+${cell.multiMonthPayments.length - 3}</span>` : '');

        const amountText = cell.totalDueC > 0
          ? utils.formatCurrency(cell.totalDue, discreet)
          : (discreet ? '••••' : '0 €');

        btn.innerHTML = `
          <div class="sub-month-top">
            <span class="sub-month-name">${cell.shortLabel}</span>
            <span class="sub-month-dots">${dotsHtml}</span>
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

    // 5. Sincronizar pestaña activa (Mes seleccionado vs Todas)
    document.querySelectorAll('[data-sub-tab]').forEach((btn) => {
      const isAct = btn.dataset.subTab === activeSubTab;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
    });
    $('sub-month-view')?.classList.toggle('hidden', activeSubTab !== 'month');
    $('sub-all-view')?.classList.toggle('hidden', activeSubTab !== 'all');
    $('sub-sort-wrap')?.classList.toggle('hidden', activeSubTab !== 'all');

    if (activeSubTab === 'month') {
      renderMonthBreakdownView(subs, selectedMonth, discreet, autoLogos);
    } else {
      renderAllSubscriptionsView(subs, nowYm, discreet, autoLogos);
    }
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

  function renderAllSubscriptionsView(subs, nowYm, discreet, autoLogos) {
    const activeEntries = [];
    const expiredEntries = [];
    const pausedEntries = [];

    subs.forEach((sub) => {
      if (!sub) return;
      const status = getSubscriptionStatusInMonth(sub, nowYm);
      if (sub.paused) pausedEntries.push({ sub, status });
      else if (status.isExpired) expiredEntries.push({ sub, status });
      else activeEntries.push({ sub, status });
    });

    activeEntries.sort((a, b) => {
      if (activeAllSort === 'amount-desc') return b.status.amountCents - a.status.amountCents;
      if (activeAllSort === 'name-asc') return String(a.sub.name).localeCompare(String(b.sub.name), 'es');
      if (activeAllSort === 'interval-desc') {
        if (b.status.intervalMonths !== a.status.intervalMonths) return b.status.intervalMonths - a.status.intervalMonths;
        return b.status.amountCents - a.status.amountCents;
      }
      // monthly-desc
      if (b.status.monthlyCents !== a.status.monthlyCents) return b.status.monthlyCents - a.status.monthlyCents;
      return String(a.sub.name).localeCompare(String(b.sub.name), 'es');
    });

    const sortLabels = {
      'monthly-desc': '⇅ Mayor €/mes',
      'amount-desc': '⇅ Mayor importe',
      'name-asc': '⇅ Nombre A–Z',
      'interval-desc': '⇅ Mayor plazo'
    };
    const sortLabelEl = $('sub-sort-label');
    if (sortLabelEl) sortLabelEl.textContent = sortLabels[activeAllSort] || '⇅ Mayor €/mes';

    const activeListEl = $('sub-all-active-list');
    const activeBlockEl = $('sub-all-active-block');
    if (activeListEl) {
      activeListEl.innerHTML = '';
      if (activeEntries.length > 0) {
        if (activeBlockEl) activeBlockEl.classList.remove('hidden');
        const frag = document.createDocumentFragment();
        activeEntries.forEach(({ sub, status }) => {
          frag.appendChild(createSubscriptionCardElement(sub, status, { mode: 'all', discreet, autoLogos }));
        });
        activeListEl.appendChild(frag);
      } else if (activeBlockEl) {
        activeBlockEl.classList.add('hidden');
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
  function populateYearOptions(targetYear) {
    const sel = $('sub-start-year-select');
    if (!sel) return;
    const nowYear = new Date().getFullYear();
    const minY = Math.min(nowYear - 4, targetYear - 1);
    const maxY = Math.max(nowYear + 4, targetYear + 1);
    sel.innerHTML = '';
    for (let y = minY; y <= maxY; y++) {
      const opt = document.createElement('option');
      opt.value = String(y);
      opt.textContent = String(y);
      sel.appendChild(opt);
    }
    sel.value = String(targetYear);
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
      ? 'Se proyectará automáticamente cada vez que toque renovar en el calendario'
      : 'Bono / pago manual: mostrará la barra de vigencia y te avisará al vencer sin renovar solo';
  }

  function updateModalLiveMetrics() {
    const amountRaw = parseFloat($('sub-amount')?.value);
    const intervalRaw = Math.round(Number($('sub-interval')?.value));
    const interval = Number.isFinite(intervalRaw) ? Math.max(1, Math.min(24, intervalRaw)) : 1;
    const monthVal = $('sub-start-month-select')?.value || '01';
    const yearVal = $('sub-start-year-select')?.value || String(new Date().getFullYear());
    const startYm = `${yearVal}-${monthVal}`;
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

  function populateSubscriptionModalFields(sub, { title, saveLabel, showQuickCatalog, showPaused, showDelete, showRenew, showDraftActions, fieldId }) {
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
    const { year, month } = parseYearMonth(initYm);
    $('sub-start-month-select').value = String(month).padStart(2, '0');
    populateYearOptions(year);

    $('sub-category').value = sub?.category || 'streaming';
    $('sub-auto-renew').checked = sub ? sub.autoRenew !== false : true;
    $('sub-paused').checked = Boolean(sub?.paused);
    $('sub-notes').value = sub?.notes || '';

    $('sub-quick-catalog-wrap')?.classList.toggle('hidden', !showQuickCatalog);
    if (showQuickCatalog) renderQuickCatalogChips();

    $('sub-paused-wrap')?.classList.toggle('hidden', !showPaused);
    $('sub-delete-wrap')?.classList.toggle('hidden', !showDelete);
    $('sub-renew-wrap')?.classList.toggle('hidden', !showRenew);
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
      showRenew = stNow.isExpired || stNow.isLastMonth;
    }

    populateSubscriptionModalFields(existing, {
      title: isEdit ? 'Editar suscripción' : 'Nueva suscripción',
      saveLabel: isEdit ? 'Guardar' : 'Añadir',
      showQuickCatalog: !isEdit,
      showPaused: isEdit,
      showDelete: isEdit,
      showRenew,
      showDraftActions: false,
      fieldId: isEdit ? existing.id : ''
    });

    host.openModal('modal-subscription');
    if (!isEdit) {
      setTimeout(() => $('sub-name')?.focus(), 140);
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
      showDraftActions: Boolean(draftSaveCallback && draftSaveAndApplyCallback),
      fieldId: draftSub.id || ''
    });

    host.openModal('modal-subscription');
  }

  async function submitSubscriptionForm({ applyImmediately = false } = {}) {
    if (!host || savingSub) return;
    const id = $('sub-id').value.trim();
    const name = $('sub-name').value.trim().slice(0, 80);
    const rawAmount = parseFloat($('sub-amount').value);
    const rawInterval = Math.round(Number($('sub-interval').value));
    const monthVal = $('sub-start-month-select').value;
    const yearVal = $('sub-start-year-select').value;
    const startMonth = `${yearVal}-${monthVal}`;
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
    if (saveBtn) saveBtn.disabled = true;

    try {
      const targetState = host.getState();
      if (!Array.isArray(targetState.subscriptions)) targetState.subscriptions = [];
      const prevSubs = targetState.subscriptions;
      const existing = id ? prevSubs.find((s) => s.id === id) : null;

      const nextSub = storage.normalizeSubscription({
        id: existing ? existing.id : utils.generateId('sub'),
        name,
        amount: utils.roundMoney(rawAmount),
        intervalMonths: rawInterval,
        startMonth,
        autoRenew,
        category,
        paused: existing ? paused : false,
        notes: notes || undefined,
        createdAt: existing?.createdAt || Date.now()
      });

      targetState.subscriptions = existing
        ? prevSubs.map((s) => (s.id === existing.id ? nextSub : s))
        : [...prevSubs, nextSub];

      if (!(await host.persistState())) {
        if (host.getState() === targetState) targetState.subscriptions = prevSubs;
        return;
      }
      if (host.getState() !== targetState) return;

      // Si el usuario creó un pago en otro mes/año, situamos la vista en ese mes para que lo vea al instante
      if (!existing && startMonth !== selectedMonth) {
        selectedMonth = startMonth;
        selectedYear = parseYearMonth(startMonth).year;
      }

      host.closeModal('modal-subscription');
      host.renderAll();
      host.showToast(existing ? 'Suscripción actualizada.' : 'Suscripción añadida.', 'success');
    } finally {
      savingSub = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  function requestDeleteSubscription(subId) {
    if (!host) return;
    const state = host.getState();
    const sub = (state.subscriptions || []).find((s) => s.id === subId);
    if (!sub) return;

    host.openConfirm({
      title: 'Eliminar suscripción',
      message: `¿Seguro que quieres eliminar «${sub.name}»?`,
      confirmText: 'Eliminar',
      danger: true,
      onConfirm: async () => {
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
      const status = getSubscriptionStatusInMonth(existing, nowYm);
      // Si aún está en el último mes cubierto, renueva desde el mes siguiente; si ya venció, desde el mes actual
      const nextStartYm = (!status.isExpired && status.isLastMonth)
        ? fromMonthIndex(toMonthIndex(status.cycleEnd) + 1)
        : nowYm;

      const updated = storage.normalizeSubscription({
        ...existing,
        startMonth: nextStartYm,
        paused: false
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
      selectedYear -= 1;
      const { month } = parseYearMonth(selectedMonth);
      selectedMonth = `${selectedYear}-${String(month).padStart(2, '0')}`;
      renderView();
    });

    $('btn-sub-year-next')?.addEventListener('click', () => {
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
      activeSubTab = 'month';
      renderView();
    });

    document.querySelectorAll('[data-sub-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSubTab = btn.dataset.subTab === 'all' ? 'all' : 'month';
        renderView();
      });
    });

    $('sub-sort-select')?.addEventListener('change', (e) => {
      activeAllSort = e.target.value || 'monthly-desc';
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
      if (id) renewSubscription(id);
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
