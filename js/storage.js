(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});
  const STORAGE_KEY = 'mipatrimonio_v2_state';
  const V1_ASSETS_KEY = 'net_worth_assets_v1';
  const V1_SNAPSHOTS_KEY = 'net_worth_snapshots_v1';

  function createEmptyCustomTags() {
    return {
      cuentas: [],
      inversiones: [],
      otros: [],
      vivienda: [],
      pasivos: []
    };
  }

  const VALID_SORTS = new Set(['value-desc', 'value-asc', 'name-asc', 'date-desc', 'created-asc', 'roi-desc']);
  const VALID_DEBT_FREQUENCIES = new Set(['semanal', 'quincenal', 'mensual', 'trimestral', 'semestral', 'anual', 'unico']);

  function createDefaultCategorySorts() {
    return {
      cuentas: 'value-desc',
      inversiones: 'value-desc',
      otros: 'value-desc',
      vivienda: 'value-desc',
      pasivos: 'value-desc'
    };
  }

  function normalizeCategorySorts(raw) {
    const out = createDefaultCategorySorts();
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(out).forEach((cat) => {
      if (VALID_SORTS.has(raw[cat])) {
        out[cat] = raw[cat];
      }
    });
    return out;
  }

  function normalizeGroupOverrides(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach((key) => {
      const entry = raw[key];
      if (!entry || typeof entry !== 'object') return;
      const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, 40) : '';
      const logoQuery = typeof entry.logoQuery === 'string' ? entry.logoQuery.trim().slice(0, 40) : '';
      if (name || logoQuery) {
        out[key] = {};
        if (name) out[key].name = name;
        if (logoQuery) out[key].logoQuery = logoQuery;
      }
    });
    return out;
  }

  function createDefaultState() {
    return {
      version: '2.0',
      items: [],
      snapshots: [],
      customTags: createEmptyCustomTags(),
      groupOverrides: {},
      goal: {
        title: 'Objetivo de Patrimonio',
        target: 60000
      },
      settings: {
        theme: 'dark',
        discreetMode: false,
        autoLogos: true,
        userName: '',
        categorySorts: createDefaultCategorySorts()
      }
    };
  }

  function normalizeCustomTags(rawCustomTags, items = []) {
    const out = createEmptyCustomTags();
    const cats = ['cuentas', 'inversiones', 'otros', 'vivienda', 'pasivos'];
    const norm = MP.utils.normalizeText;

    cats.forEach((cat) => {
      const builtInNorm = new Set((MP.utils.TAG_PRESETS[cat] || []).map((t) => norm(t).trim()));
      const seen = new Set();

      const addIfValid = (candidate) => {
        const clean = String(candidate || '').trim().slice(0, 30);
        if (!clean) return;
        const key = norm(clean);
        if (builtInNorm.has(key) || seen.has(key)) return;
        seen.add(key);
        out[cat].push(clean);
      };

      const rawList = Array.isArray(rawCustomTags?.[cat]) ? rawCustomTags[cat] : [];
      rawList.forEach(addIfValid);

      // Si algún item importado trae una etiqueta manual propia, la registramos automáticamente
      if (Array.isArray(items)) {
        items.forEach((it) => {
          if (it.category === cat && it.tag) addIfValid(it.tag);
        });
      }
    });

    return out;
  }

  function isPortfolioCategory(category) {
    return category === 'inversiones' || category === 'otros' || category === 'vivienda';
  }

  function normalizeItem(raw, fallbackIdx = 0) {
    const validCategories = ['cuentas', 'inversiones', 'otros', 'vivienda', 'pasivos'];
    const category = validCategories.includes(raw?.category) ? raw.category : 'otros';
    const value = Math.abs(Number(raw?.value) || 0);
    const originalCost = raw?.originalCost !== undefined && raw?.originalCost !== null && Number(raw.originalCost) > 0
      ? Number(raw.originalCost)
      : undefined;

    const item = {
      id: String(raw?.id || `${Date.now()}_${fallbackIdx}`),
      name: String(raw?.name || 'Sin nombre').trim(),
      category,
      value,
      date: raw?.date || MP.utils.getTodayISO()
    };

    const manualTag = typeof raw?.tag === 'string' ? raw.tag.trim() : '';
    if (manualTag) {
      item.tag = manualTag;
    }

    const cleanNotes = typeof raw?.notes === 'string' ? raw.notes.trim().slice(0, 300) : '';
    if (cleanNotes) {
      item.notes = cleanNotes;
    }

    item.groupByTag = raw?.groupByTag !== false;

    const createdAtNum = Number(raw?.createdAt);
    if (Number.isFinite(createdAtNum) && createdAtNum > 0) {
      item.createdAt = createdAtNum;
    }

    if (category === 'pasivos') {
      item.direction = raw?.direction === 'cobrar' ? 'cobrar' : 'pagar';
      if (typeof raw?.paymentFrequency === 'string' && VALID_DEBT_FREQUENCIES.has(raw.paymentFrequency)) {
        item.paymentFrequency = raw.paymentFrequency;
      }
      const instAmount = Number(raw?.installmentAmount);
      if (Number.isFinite(instAmount) && instAmount > 0) {
        item.installmentAmount = instAmount;
      }
      if (raw?.interestRate !== undefined && raw?.interestRate !== null && raw?.interestRate !== '') {
        const rate = Number(raw.interestRate);
        if (Number.isFinite(rate) && rate >= 0 && rate <= 100) {
          item.interestRate = rate;
        }
      }
      const origDebt = Number(raw?.originalDebt);
      if (Number.isFinite(origDebt) && origDebt > 0) {
        item.originalDebt = origDebt;
      }
      if (typeof raw?.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dueDate.trim())) {
        item.dueDate = raw.dueDate.trim();
      }
    }

    if (originalCost !== undefined && category !== 'cuentas' && category !== 'pasivos') {
      item.originalCost = originalCost;
    }

    if (isPortfolioCategory(category)) {
      item.includeInPortfolio = raw?.includeInPortfolio !== false;
    }

    if (category === 'vivienda') {
      const loc = typeof raw?.location === 'string' ? raw.location.trim().slice(0, 120) : '';
      if (loc) item.location = loc;

      const cad = typeof raw?.cadastralRef === 'string'
        ? raw.cadastralRef.trim().replace(/\s+/g, '').toUpperCase().slice(0, 24)
        : '';
      if (cad) item.cadastralRef = cad;

      const sqm = Number(raw?.areaSqm);
      if (Number.isFinite(sqm) && sqm > 0) item.areaSqm = sqm;

      const own = Number(raw?.ownershipPct);
      if (Number.isFinite(own) && own > 0 && own <= 100) item.ownershipPct = own;

      const rent = Number(raw?.monthlyRent);
      if (Number.isFinite(rent) && rent > 0) item.monthlyRent = rent;

      if (raw?.annualExpenses !== undefined && raw?.annualExpenses !== null && raw?.annualExpenses !== '') {
        const exp = Number(raw.annualExpenses);
        if (Number.isFinite(exp) && exp >= 0) item.annualExpenses = exp;
      }

      const yr = Math.round(Number(raw?.purchaseYear));
      if (Number.isFinite(yr) && yr >= 1900 && yr <= 2100) item.purchaseYear = yr;
    }

    if (category === 'inversiones') {
      const cleanTicker = MP.utils.normalizeTicker(raw?.ticker);
      if (cleanTicker) {
        item.ticker = cleanTicker;
      }
      const shares = Number(raw?.shares);
      const unitPrice = Number(raw?.unitPrice);
      if (Number.isFinite(shares) && shares > 0 && Number.isFinite(unitPrice) && unitPrice > 0) {
        item.shares = shares;
        item.unitPrice = unitPrice;
      }
    }

    return item;
  }

  function computeTotalsFromItems(items) {
    let cuentas = 0;
    let inversiones = 0;
    let otros = 0;
    let vivienda = 0;
    let pasivosPagar = 0;
    let pasivosCobrar = 0;
    let portfolioTotal = 0;

    items.forEach((item) => {
      const val = Number(item.value) || 0;
      if (item.category === 'cuentas') cuentas += val;
      else if (item.category === 'inversiones') inversiones += val;
      else if (item.category === 'otros') otros += val;
      else if (item.category === 'vivienda') vivienda += val;
      else if (item.category === 'pasivos') {
        if (item.direction === 'cobrar') pasivosCobrar += val;
        else pasivosPagar += val;
      }
      if (isPortfolioCategory(item.category) && item.includeInPortfolio !== false) {
        portfolioTotal += val;
      }
    });

    const coreAssets = cuentas + inversiones + otros + vivienda;
    const totalAssets = coreAssets + pasivosCobrar;
    const totalLiabilities = pasivosPagar;
    const pasivosNeto = pasivosCobrar - pasivosPagar;
    const totalNet = totalAssets - totalLiabilities;

    return {
      cuentas,
      inversiones,
      otros,
      vivienda,
      pasivos: pasivosPagar,
      pasivosPagar,
      pasivosCobrar,
      pasivosNeto,
      portfolioTotal,
      coreAssets,
      totalAssets,
      totalLiabilities,
      totalNet
    };
  }

  function normalizeSnapshot(raw, fallbackIdx = 0) {
    const rawItems = Array.isArray(raw?.items)
      ? raw.items
      : (Array.isArray(raw?.assets) ? raw.assets : []);
    const items = rawItems.map((it, i) => normalizeItem(it, i));
    const totals = computeTotalsFromItems(items);

    const hasItems = items.length > 0;
    const rawPagar = raw?.details?.pasivosPagar !== undefined
      ? Number(raw.details.pasivosPagar)
      : (Number(raw?.details?.pasivos) || 0);
    const rawCobrar = Number(raw?.details?.pasivosCobrar) || 0;

    const details = {
      cuentas: hasItems ? totals.cuentas : (Number(raw?.details?.cuentas) || 0),
      inversiones: hasItems ? totals.inversiones : (Number(raw?.details?.inversiones) || 0),
      otros: hasItems ? totals.otros : (Number(raw?.details?.otros) || 0),
      vivienda: hasItems ? totals.vivienda : (Number(raw?.details?.vivienda) || 0),
      pasivos: hasItems ? totals.pasivosPagar : rawPagar,
      pasivosPagar: hasItems ? totals.pasivosPagar : rawPagar,
      pasivosCobrar: hasItems ? totals.pasivosCobrar : rawCobrar
    };

    const totalAssets = details.cuentas + details.inversiones + details.otros + details.vivienda + details.pasivosCobrar;
    const totalLiabilities = details.pasivosPagar;
    const totalNet = hasItems
      ? totals.totalNet
      : (raw?.totalNet !== undefined ? Number(raw.totalNet) : (Number(raw?.total) || (totalAssets - totalLiabilities)));

    const outSnap = {
      id: String(raw?.id || `snap_${Date.now()}_${fallbackIdx}`),
      date: raw?.date || MP.utils.getTodayISO(),
      totalNet,
      totalAssets,
      totalLiabilities,
      details,
      items
    };

    if (raw?.groupOverrides && typeof raw.groupOverrides === 'object') {
      const overrides = normalizeGroupOverrides(raw.groupOverrides);
      if (Object.keys(overrides).length > 0) {
        outSnap.groupOverrides = overrides;
      }
    }

    return outSnap;
  }

  function sortSnapshotsDesc(snapshots) {
    return [...snapshots].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  function tryMigrateFromV1LocalStorage() {
    const rawV1Assets = localStorage.getItem(V1_ASSETS_KEY);
    const rawV1Snapshots = localStorage.getItem(V1_SNAPSHOTS_KEY);
    if (!rawV1Assets && !rawV1Snapshots) return null;

    const state = createDefaultState();
    try {
      if (rawV1Assets) {
        const parsed = JSON.parse(rawV1Assets);
        if (Array.isArray(parsed)) {
          state.items = parsed.map((it, idx) => normalizeItem(it, idx));
        }
      }
      if (rawV1Snapshots) {
        const parsedSnaps = JSON.parse(rawV1Snapshots);
        if (Array.isArray(parsedSnaps)) {
          state.snapshots = sortSnapshotsDesc(parsedSnaps.map((s, idx) => normalizeSnapshot(s, idx)));
        }
      }
      const savedDark = localStorage.getItem('dark_mode_enabled');
      if (savedDark === 'false') state.settings.theme = 'light';
      if (localStorage.getItem('discreet_mode_enabled') === 'true') {
        state.settings.discreetMode = true;
      }
      return state;
    } catch {
      return null;
    }
  }

  function cleanupLegacySecurityKeys() {
    [
      'app_pin',
      'mipatrimonio_v2_pin_hash',
      'biometric_enabled',
      'mipatrimonio_v2_bio_enabled',
      'mipatrimonio_v2_bio_cred_id'
    ].forEach((k) => localStorage.removeItem(k));
  }

  function loadState() {
    cleanupLegacySecurityKeys();
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        const state = createDefaultState();
        state.items = Array.isArray(parsed.items) ? parsed.items.map((it, i) => normalizeItem(it, i)) : [];
        state.snapshots = Array.isArray(parsed.snapshots)
          ? sortSnapshotsDesc(parsed.snapshots.map((s, i) => normalizeSnapshot(s, i)))
          : [];
        state.customTags = normalizeCustomTags(parsed.customTags, state.items);
        state.groupOverrides = normalizeGroupOverrides(parsed.groupOverrides);
        if (parsed.goal && Number(parsed.goal.target) > 0) {
          state.goal = {
            title: String(parsed.goal.title || 'Objetivo de Patrimonio').trim(),
            target: Number(parsed.goal.target)
          };
        }
        if (parsed.settings) {
          state.settings.theme = parsed.settings.theme === 'light' ? 'light' : 'dark';
          state.settings.discreetMode = Boolean(parsed.settings.discreetMode);
          state.settings.autoLogos = parsed.settings.autoLogos !== false;
          state.settings.userName = typeof parsed.settings.userName === 'string'
            ? parsed.settings.userName.trim().slice(0, 24)
            : '';
          state.settings.categorySorts = normalizeCategorySorts(parsed.settings.categorySorts);
        }
        return { state, migratedFromV1: false };
      } catch {
        return { state: createDefaultState(), migratedFromV1: false };
      }
    }

    const migrated = tryMigrateFromV1LocalStorage();
    if (migrated) {
      saveState(migrated);
      return { state: migrated, migratedFromV1: true };
    }

    return { state: createDefaultState(), migratedFromV1: false };
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  function computeSummary(state) {
    const totals = computeTotalsFromItems(state.items);
    const pctBase = totals.coreAssets;
    const pctCuentas = pctBase > 0 ? (totals.cuentas / pctBase) * 100 : 0;
    const pctInversiones = pctBase > 0 ? (totals.inversiones / pctBase) * 100 : 0;
    const pctOtros = pctBase > 0 ? (totals.otros / pctBase) * 100 : 0;
    const pctVivienda = pctBase > 0 ? (totals.vivienda / pctBase) * 100 : 0;

    // Variación: compara contra el snapshot anterior (si el último es de hoy, usa el previo)
    let variation = null;
    if (state.snapshots.length > 0) {
      const sortedAsc = [...state.snapshots].sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const latest = sortedAsc[sortedAsc.length - 1];
      const todayIso = MP.utils.getTodayISO();
      const refSnap = (sortedAsc.length >= 2 && latest.date === todayIso)
        ? sortedAsc[sortedAsc.length - 2]
        : latest;
      const diff = totals.totalNet - refSnap.totalNet;
      const pct = refSnap.totalNet !== 0 ? (diff / Math.abs(refSnap.totalNet)) * 100 : 0;
      variation = {
        diff,
        pct,
        label: `vs ${MP.utils.formatDateShort(refSnap.date)}`
      };
    } else {
      const tracked = state.items.filter((i) => i.originalCost > 0 && i.category !== 'pasivos');
      if (tracked.length > 0) {
        const totalCost = tracked.reduce((s, i) => s + i.originalCost, 0);
        const totalVal = tracked.reduce((s, i) => s + i.value, 0);
        const diff = totalVal - totalCost;
        const pct = totalCost > 0 ? (diff / totalCost) * 100 : 0;
        variation = {
          diff,
          pct,
          label: 'rentabilidad'
        };
      }
    }

    const goalTarget = Number(state.goal?.target) || 0;
    const goalPct = goalTarget > 0 ? Math.max(0, Math.min(100, (totals.totalNet / goalTarget) * 100)) : 0;
    const goalRemaining = Math.max(0, goalTarget - totals.totalNet);

    return {
      ...totals,
      pctCuentas,
      pctInversiones,
      pctOtros,
      pctVivienda,
      variation,
      goalTarget,
      goalPct,
      goalRemaining
    };
  }

  function exportBackupJson(state) {
    const payload = {
      version: '2.0',
      exportedAt: new Date().toISOString(),
      items: state.items,
      snapshots: state.snapshots,
      customTags: state.customTags || createEmptyCustomTags(),
      groupOverrides: state.groupOverrides || {},
      goal: state.goal,
      userName: state.settings?.userName || ''
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mipatrimonio_v2_backup_${MP.utils.getTodayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function parseBackupJson(text, currentSettings) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, error: 'El archivo no es un JSON válido.' };
    }

    // Acepta formato V2 (items + snapshots) o V1 (assets + snapshots)
    const isV2 = Array.isArray(parsed?.items);
    const isV1 = !isV2 && Array.isArray(parsed?.assets);

    if (!isV2 && !isV1) {
      return { ok: false, error: 'Formato de copia de seguridad no reconocido.' };
    }

    const rawItems = isV2 ? parsed.items : parsed.assets;
    const rawSnapshots = Array.isArray(parsed.snapshots) ? parsed.snapshots : [];

    const nextState = createDefaultState();
    nextState.items = rawItems.map((it, idx) => normalizeItem(it, idx));
    nextState.snapshots = sortSnapshotsDesc(rawSnapshots.map((s, idx) => normalizeSnapshot(s, idx)));
    nextState.customTags = normalizeCustomTags(parsed.customTags, nextState.items);
    nextState.groupOverrides = normalizeGroupOverrides(parsed.groupOverrides);
    if (parsed.goal && Number(parsed.goal.target) > 0) {
      nextState.goal = {
        title: String(parsed.goal.title || 'Objetivo de Patrimonio').trim(),
        target: Number(parsed.goal.target)
      };
    }
    if (currentSettings) {
      nextState.settings = { ...nextState.settings, ...currentSettings };
    }
    if (!nextState.settings.userName && typeof parsed.userName === 'string') {
      nextState.settings.userName = parsed.userName.trim().slice(0, 24);
    }

    return {
      ok: true,
      sourceVersion: isV1 ? 'V1' : 'V2',
      itemsCount: nextState.items.length,
      snapshotsCount: nextState.snapshots.length,
      state: nextState
    };
  }

  MP.storage = {
    isPortfolioCategory,
    createDefaultState,
    createDefaultCategorySorts,
    normalizeCategorySorts,
    createEmptyCustomTags,
    normalizeCustomTags,
    normalizeItem,
    normalizeSnapshot,
    computeTotalsFromItems,
    computeSummary,
    sortSnapshotsDesc,
    loadState,
    saveState,
    exportBackupJson,
    parseBackupJson
  };
})();
