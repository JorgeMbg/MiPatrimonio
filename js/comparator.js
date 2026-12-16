(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});
  const { utils, storage } = MP;

  const $ = (id) => document.getElementById(id);

  let compareFromId = '';
  let compareToId = '__TODAY__';

  const CATEGORY_DEFS = [
    { key: 'cuentas', label: 'Cuentas Bancarias', dot: 'cuentas', isLiability: false },
    { key: 'inversiones', label: 'Inversiones y Bolsa', dot: 'inversiones', isLiability: false },
    { key: 'otros', label: 'Otros Activos', dot: 'otros', isLiability: false },
    { key: 'vivienda', label: 'Vivienda', dot: 'vivienda', isLiability: false },
    { key: 'pasivosCobrar', label: 'Deudas a cobrar', dot: 'cobrar', isLiability: false },
    { key: 'pasivosPagar', label: 'Deudas a pagar', dot: 'pasivos', isLiability: true }
  ];

  function reset() {
    compareFromId = '';
    compareToId = '__TODAY__';
  }

  function setFromId(id) {
    compareFromId = String(id || '');
  }

  function setToId(id) {
    compareToId = String(id || '__TODAY__');
  }

  function itemSignedNetValue(it) {
    const val = Number(it.value) || 0;
    if (it.category === 'pasivos' && it.direction !== 'cobrar') return -val;
    return val;
  }

  function buildLiveComparableSnapshot(items) {
    const totals = storage.computeTotalsFromItems(items);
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
      items
    };
  }

  function getComparableSnapshotById(state, id, liveSnap = null) {
    if (id === '__TODAY__') return liveSnap || buildLiveComparableSnapshot(state.items);
    return state.snapshots.find((s) => s.id === id) || null;
  }

  function computeCategoryDiffs(fromSnap, toSnap) {
    const getDetail = (snap, key) => Number(snap.details?.[key]) || 0;
    const rows = [];

    CATEGORY_DEFS.forEach((def) => {
      const vFrom = getDetail(fromSnap, def.key);
      const vTo = getDetail(toSnap, def.key);
      if (vFrom === 0 && vTo === 0) return;

      // En A pagar, bajar deuda es impacto positivo en el patrimonio neto
      const impact = def.isLiability
        ? utils.fromCents(utils.toCents(vFrom) - utils.toCents(vTo))
        : utils.fromCents(utils.toCents(vTo) - utils.toCents(vFrom));
      const pct = vFrom > 0 ? ((vTo - vFrom) / vFrom) * 100 : null;

      rows.push({ ...def, vFrom, vTo, impact, pct });
    });

    return rows;
  }

  function computeTopMovers(fromItems, toItems, limit = 3) {
    const safeFrom = Array.isArray(fromItems) ? fromItems : [];
    const safeTo = Array.isArray(toItems) ? toItems : [];
    if (safeFrom.length === 0 && safeTo.length === 0) return [];

    const fromMap = new Map();
    const fromByName = new Map();
    safeFrom.forEach((it) => {
      fromMap.set(it.id, it);
      const nameKey = `${it.category}::${utils.normalizeText(it.name)}`;
      if (!fromByName.has(nameKey)) fromByName.set(nameKey, []);
      fromByName.get(nameKey).push(it);
    });

    const matchedFromIds = new Set();
    const matchedPairs = new Map();
    const diffs = [];

    // Pasada 1: emparejar todos los IDs exactos primero
    safeTo.forEach((itTo, idx) => {
      const exact = fromMap.get(itTo.id);
      if (exact && !matchedFromIds.has(exact.id)) {
        matchedFromIds.add(exact.id);
        matchedPairs.set(idx, exact);
      }
    });

    // Pasada 2: emparejar los sobrantes por categoría y nombre normalizado
    safeTo.forEach((itTo, idx) => {
      if (matchedPairs.has(idx)) return;
      const candidates = fromByName.get(`${itTo.category}::${utils.normalizeText(itTo.name)}`) || [];
      const fallback = candidates.find((cand) => !matchedFromIds.has(cand.id));
      if (fallback) {
        matchedFromIds.add(fallback.id);
        matchedPairs.set(idx, fallback);
      }
    });

    safeTo.forEach((itTo, idx) => {
      const itFrom = matchedPairs.get(idx) || null;
      const prevNet = itFrom ? itemSignedNetValue(itFrom) : 0;
      const currNet = itemSignedNetValue(itTo);
      const diff = utils.fromCents(utils.toCents(currNet) - utils.toCents(prevNet));
      if (Math.abs(diff) >= 0.01) {
        diffs.push({ name: itTo.name, diff });
      }
    });

    safeFrom.forEach((itFrom) => {
      if (matchedFromIds.has(itFrom.id)) return;
      const diff = utils.fromCents(0 - utils.toCents(itemSignedNetValue(itFrom)));
      if (Math.abs(diff) >= 0.01) {
        diffs.push({ name: `${itFrom.name} (cerrado)`, diff });
      }
    });

    diffs.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    return diffs.slice(0, limit);
  }

  // Detecta snapshots antiguos sin desglose de activos para no inventar variaciones del 100%
  function isUnitemizedSnapshot(snap) {
    if (!snap || (Array.isArray(snap.items) && snap.items.length > 0)) return false;
    if (Number(snap.totalNet) !== 0) return true;
    const d = snap.details;
    if (!d) return false;
    return CATEGORY_DEFS.some((def) => (Number(d[def.key]) || 0) > 0);
  }

  function renderSnapshotComparator(state, discreet) {
    const card = $('snapshot-comparator-card');
    if (!card) return;

    if (state.snapshots.length === 0) {
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');
    const fromSel = $('compare-from-select');
    const toSel = $('compare-to-select');
    const liveSnap = buildLiveComparableSnapshot(state.items);
    const snaps = state.snapshots; // orden descendente (más reciente primero)

    const snapOptionsHtml = snaps
      .map((s) => `<option value="${utils.escapeHtml(s.id)}">${utils.escapeHtml(utils.formatDateES(s.date))}</option>`)
      .join('');

    fromSel.innerHTML = snapOptionsHtml;
    toSel.innerHTML = `<option value="__TODAY__">Actual (Hoy)</option>${snapOptionsHtml}`;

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

    const fromSnap = getComparableSnapshotById(state, compareFromId, liveSnap);
    const toSnap = getComparableSnapshotById(state, compareToId, liveSnap);
    if (!fromSnap || !toSnap) return;

    // Días transcurridos
    const days = utils.diffDaysISO(fromSnap.date, toSnap.date);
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
    const catDiffs = computeCategoryDiffs(fromSnap, toSnap);
    const rowsHtml = catDiffs
      .map((row) => {
        const cls = row.impact > 0 ? 'is-positive' : (row.impact < 0 ? 'is-negative' : 'is-neutral');
        const rangeStr = row.isLiability
          ? `-${utils.formatCurrency(row.vFrom, discreet)} → -${utils.formatCurrency(row.vTo, discreet)}`
          : `${utils.formatCurrency(row.vFrom, discreet)} → ${utils.formatCurrency(row.vTo, discreet)}`;
        const pctLine = row.pct !== null
          ? (row.isLiability ? `${utils.formatSignedPercent(row.pct)} deuda` : utils.formatSignedPercent(row.pct))
          : (row.vTo > 0 ? 'Nuevo' : '');

        return `
          <div class="comparator-row">
            <div class="comparator-cat-left">
              <span class="comparator-cat-title">
                <span class="legend-dot ${row.dot}"></span>
                ${utils.escapeHtml(row.label)}
              </span>
              <span class="comparator-cat-sub tabular">${rangeStr}</span>
            </div>
            <div class="comparator-cat-delta tabular ${cls}">
              <strong>${utils.formatSignedCurrency(row.impact, discreet)}</strong>
              ${pctLine ? `<span>${utils.escapeHtml(pctLine)}</span>` : ''}
            </div>
          </div>
        `;
      })
      .join('');

    $('compare-categories').innerHTML = rowsHtml || `<div class="form-helper">Sin diferencias por categoría entre estas dos fechas.</div>`;

    // Mayores cambios por activo (Top 3)
    const moversWrap = $('compare-movers');
    const canCompareItems = !isUnitemizedSnapshot(fromSnap) && !isUnitemizedSnapshot(toSnap);
    const top = canCompareItems ? computeTopMovers(fromSnap.items, toSnap.items, 3) : [];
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
  }

  MP.comparator = {
    reset,
    setFromId,
    setToId,
    itemSignedNetValue,
    isUnitemizedSnapshot,
    buildLiveComparableSnapshot,
    computeCategoryDiffs,
    computeTopMovers,
    renderSnapshotComparator
  };
})();
