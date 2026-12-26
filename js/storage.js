(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});
  const STORAGE_KEY = 'mipatrimonio_v2_state';
  const THEME_KEY = 'mp_v2_theme';
  const CORRUPT_BACKUP_KEY = 'mipatrimonio_v2_corrupt_raw';
  const V1_ASSETS_KEY = 'net_worth_assets_v1';
  const V1_SNAPSHOTS_KEY = 'net_worth_snapshots_v1';
  const ENCRYPTED_BACKUP_FORMAT = 'mipatrimonio-encrypted-v1';
  const VAULT_FORMAT = 'mipatrimonio-vault-v1';
  const VAULT_AAD = 'mipatrimonio-vault-v1';
  const ENCRYPTED_KDF_ITERATIONS = 310000;
  const MAX_SAFE_STORAGE_BYTES = Math.round(4.5 * 1024 * 1024);
  const PRETTY_EXPORT_MAX_BYTES = 300 * 1024;
  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const VALID_CATEGORIES = new Set(MP.utils.CATEGORY_KEYS);
  const SUBSCRIPTION_CATEGORY_KEYS = ['streaming', 'software', 'salud', 'hogar', 'seguros', 'otros'];
  const VALID_SUBSCRIPTION_CATEGORIES = new Set(SUBSCRIPTION_CATEGORY_KEYS);
  let lastSaveError = null;
  let saveQueue = Promise.resolve();

  function getLastSaveError() {
    return lastSaveError;
  }

  function isPlainObject(val) {
    return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
  }

  function createEmptyCustomTags() {
    const out = {};
    MP.utils.CATEGORY_KEYS.forEach((cat) => {
      out[cat] = [];
    });
    return out;
  }

  const VALID_SORTS = new Set(['value-desc', 'value-asc', 'name-asc', 'date-desc', 'created-asc', 'roi-desc']);
  const VALID_DEBT_FREQUENCIES = new Set(['semanal', 'quincenal', 'mensual', 'trimestral', 'semestral', 'anual', 'unico']);

  function createDefaultCategorySorts() {
    const out = {};
    MP.utils.CATEGORY_KEYS.forEach((cat) => {
      out[cat] = 'value-desc';
    });
    return out;
  }

  function normalizeCategorySorts(raw) {
    const out = createDefaultCategorySorts();
    if (!isPlainObject(raw)) return out;
    Object.keys(out).forEach((cat) => {
      if (VALID_SORTS.has(raw[cat])) {
        out[cat] = raw[cat];
      }
    });
    return out;
  }

  function normalizeGroupOverrides(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    Object.keys(raw).forEach((key) => {
      if (FORBIDDEN_KEYS.has(key) || typeof key !== 'string') return;
      const cleanKey = key.slice(0, 80);
      if (!cleanKey || FORBIDDEN_KEYS.has(cleanKey)) return;
      const entry = raw[key];
      if (!isPlainObject(entry)) return;
      const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, 40) : '';
      const logoQuery = typeof entry.logoQuery === 'string' ? entry.logoQuery.trim().slice(0, 40) : '';
      if (name || logoQuery) {
        const cleanEntry = {};
        if (name) cleanEntry.name = name;
        if (logoQuery) cleanEntry.logoQuery = logoQuery;
        out[cleanKey] = cleanEntry;
      }
    });
    return out;
  }

  const VALID_AI_PROVIDERS = new Set(['gemini', 'anthropic', 'openai', 'openrouter', 'deepseek', 'xai']);
  const DEFAULT_AI_PRIORITY_ORDER = ['k1_primary', 'k1_fallback', 'k2_primary', 'k2_fallback'];
  const VALID_AI_PRIORITY_SLOTS = new Set(DEFAULT_AI_PRIORITY_ORDER);

  function normalizeAiPriorityOrder(rawOrder) {
    const out = [];
    if (Array.isArray(rawOrder)) {
      rawOrder.forEach((slot) => {
        if (typeof slot === 'string' && VALID_AI_PRIORITY_SLOTS.has(slot) && !out.includes(slot)) {
          out.push(slot);
        }
      });
    }
    DEFAULT_AI_PRIORITY_ORDER.forEach((slot) => {
      if (!out.includes(slot)) out.push(slot);
    });
    return out;
  }

  function createDefaultAiSettings() {
    return {
      enabled: false,
      provider: 'gemini',
      apiKey: '',
      model: '',
      fallbackModel: '',
      dualKeysEnabled: false,
      provider2: 'gemini',
      apiKey2: '',
      model2: '',
      fallbackModel2: '',
      priorityOrder: [...DEFAULT_AI_PRIORITY_ORDER],
      autoFallback: true,
      allowReadPortfolio: true,
      allowActions: true,
      anonymizeNames: false
    };
  }

  function normalizeAiSettings(raw) {
    const out = createDefaultAiSettings();
    if (!isPlainObject(raw)) return out;
    out.enabled = Boolean(raw.enabled);
    const prov = typeof raw.provider === 'string' ? raw.provider.trim().toLowerCase() : 'gemini';
    out.provider = VALID_AI_PROVIDERS.has(prov) ? prov : 'gemini';
    out.apiKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim().slice(0, 200) : '';
    out.model = typeof raw.model === 'string' ? raw.model.trim().slice(0, 120) : '';
    out.fallbackModel = typeof raw.fallbackModel === 'string' ? raw.fallbackModel.trim().slice(0, 120) : '';
    out.dualKeysEnabled = Boolean(raw.dualKeysEnabled);
    const prov2 = typeof raw.provider2 === 'string' ? raw.provider2.trim().toLowerCase() : 'gemini';
    out.provider2 = VALID_AI_PROVIDERS.has(prov2) ? prov2 : 'gemini';
    out.apiKey2 = typeof raw.apiKey2 === 'string' ? raw.apiKey2.trim().slice(0, 200) : '';
    out.model2 = typeof raw.model2 === 'string' ? raw.model2.trim().slice(0, 120) : '';
    out.fallbackModel2 = typeof raw.fallbackModel2 === 'string' ? raw.fallbackModel2.trim().slice(0, 120) : '';
    out.priorityOrder = normalizeAiPriorityOrder(raw.priorityOrder);
    out.autoFallback = raw.autoFallback !== false;
    out.allowReadPortfolio = raw.allowReadPortfolio !== false;
    out.allowActions = raw.allowActions !== false;
    out.anonymizeNames = Boolean(raw.anonymizeNames);
    return out;
  }

  function createDefaultState() {
    return {
      version: '2.0',
      items: [],
      snapshots: [],
      subscriptions: [],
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
        hideOnBackground: true,
        userName: '',
        categorySorts: createDefaultCategorySorts(),
        ai: createDefaultAiSettings()
      }
    };
  }

  function normalizeCustomTags(rawCustomTags, items = []) {
    const out = createEmptyCustomTags();
    const norm = MP.utils.normalizeText;

    MP.utils.CATEGORY_KEYS.forEach((cat) => {
      const builtInNorm = new Set((MP.utils.TAG_PRESETS[cat] || []).map((t) => norm(t).trim()));
      const seen = new Set();

      const addIfValid = (candidate) => {
        if (typeof candidate !== 'string') return;
        const clean = candidate.trim().slice(0, 30);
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

  function dedupeEntriesById(entries, prefix) {
    const seen = new Set();
    const nextSuffix = new Map();
    return entries.map((entry, idx) => {
      let baseId = typeof entry.id === 'string' ? entry.id.trim().slice(0, 80) : '';
      if (!baseId) {
        baseId = MP.utils.generateId(prefix);
      }
      let id = baseId;
      if (seen.has(id)) {
        let suffix = nextSuffix.get(baseId) || 1;
        while (seen.has(`${baseId}_${suffix}`)) suffix += 1;
        id = `${baseId}_${suffix}`;
        nextSuffix.set(baseId, suffix + 1);
      }
      seen.add(id);
      return id === entry.id ? entry : { ...entry, id };
    });
  }

  function getCurrentYearMonth() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  function isValidYearMonth(ym) {
    if (typeof ym !== 'string') return false;
    const clean = ym.trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(clean)) return false;
    const year = Number(clean.slice(0, 4));
    return year >= 1970 && year <= 2150;
  }

  function normalizeSubscription(raw, fallbackIdx = 0) {
    const cleanName = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 80) : '';
    const rawAmount = Number(raw?.amount);
    const amount = Number.isFinite(rawAmount) && rawAmount >= 0
      ? MP.utils.roundMoney(Math.min(rawAmount, 1e9))
      : 0;
    const rawInterval = Math.round(Number(raw?.intervalMonths));
    const intervalMonths = Number.isFinite(rawInterval)
      ? Math.max(1, Math.min(24, rawInterval))
      : 1;
    const rawStart = typeof raw?.startMonth === 'string' ? raw.startMonth.trim() : '';
    const startMonth = isValidYearMonth(rawStart) ? rawStart : getCurrentYearMonth();
    const category = VALID_SUBSCRIPTION_CATEGORIES.has(raw?.category) ? raw.category : 'otros';

    const sub = {
      id: String(raw?.id || `sub_${Date.now()}_${fallbackIdx}`).trim().slice(0, 80) || `sub_${Date.now()}_${fallbackIdx}`,
      name: cleanName || 'Suscripción',
      amount,
      intervalMonths,
      startMonth,
      autoRenew: raw?.autoRenew !== false,
      category,
      paused: Boolean(raw?.paused)
    };

    const cleanNotes = typeof raw?.notes === 'string' ? raw.notes.trim().slice(0, 200) : '';
    if (cleanNotes) sub.notes = cleanNotes;

    const createdAtNum = Number(raw?.createdAt);
    if (Number.isFinite(createdAtNum) && createdAtNum > 0) {
      sub.createdAt = createdAtNum;
    }

    if (Array.isArray(raw?.pastCycles) && raw.pastCycles.length > 0) {
      const toYmIdx = (ym) => Number(ym.slice(0, 4)) * 12 + (Number(ym.slice(5, 7)) - 1);
      const subStartIdx = toYmIdx(startMonth);
      const seenStarts = new Set();
      const cleanCycles = [];
      raw.pastCycles.forEach((entry) => {
        if (!isPlainObject(entry)) return;
        const cStart = typeof entry.startMonth === 'string' ? entry.startMonth.trim() : '';
        if (!isValidYearMonth(cStart) || seenStarts.has(cStart)) return;
        const cIntRaw = Math.round(Number(entry.intervalMonths));
        const cInterval = Number.isFinite(cIntRaw) ? Math.max(1, Math.min(24, cIntRaw)) : intervalMonths;
        if (toYmIdx(cStart) + cInterval > subStartIdx) return;
        const cAmtRaw = Number(entry.amount);
        const cAmount = Number.isFinite(cAmtRaw) && cAmtRaw >= 0
          ? MP.utils.roundMoney(Math.min(cAmtRaw, 1e9))
          : amount;
        seenStarts.add(cStart);
        cleanCycles.push({ startMonth: cStart, intervalMonths: cInterval, amount: cAmount });
      });
      if (cleanCycles.length > 0) {
        cleanCycles.sort((a, b) => a.startMonth.localeCompare(b.startMonth));
        sub.pastCycles = cleanCycles.slice(-24);
      }
    }

    return sub;
  }

  function normalizeItem(raw, fallbackIdx = 0) {
    const category = VALID_CATEGORIES.has(raw?.category) ? raw.category : 'otros';
    const value = MP.utils.roundMoney(MP.utils.toFiniteNonNegative(raw?.value, 0));

    const parsedCost = Number(raw?.originalCost);
    const roundedCost = raw?.originalCost !== undefined && raw?.originalCost !== null && raw?.originalCost !== '' &&
      Number.isFinite(parsedCost) && parsedCost > 0
      ? MP.utils.roundMoney(Math.min(parsedCost, 1e12))
      : 0;
    const originalCost = roundedCost > 0 ? roundedCost : undefined;

    const cleanName = typeof raw?.name === 'string'
      ? raw.name.trim().slice(0, 100)
      : '';

    const item = {
      id: String(raw?.id || `${Date.now()}_${fallbackIdx}`).trim().slice(0, 80) || `${Date.now()}_${fallbackIdx}`,
      name: cleanName || 'Sin nombre',
      category,
      value,
      date: MP.utils.normalizeISODate(typeof raw?.date === 'string' ? raw.date : '', MP.utils.getTodayISO())
    };

    const manualTag = typeof raw?.tag === 'string' ? raw.tag.trim().slice(0, 30) : '';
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
      if (Number.isFinite(instAmount) && instAmount > 0 && instAmount <= 1e12) {
        const roundedInst = MP.utils.roundMoney(instAmount);
        if (roundedInst > 0) item.installmentAmount = roundedInst;
      }
      if (raw?.interestRate !== undefined && raw?.interestRate !== null && raw?.interestRate !== '') {
        const rate = Number(raw.interestRate);
        if (Number.isFinite(rate) && rate >= 0 && rate <= 100) {
          item.interestRate = Math.round(rate * 100) / 100;
        }
      }
      const origDebt = Number(raw?.originalDebt);
      if (Number.isFinite(origDebt) && origDebt > 0 && origDebt <= 1e12) {
        const roundedOrigDebt = MP.utils.roundMoney(origDebt);
        if (roundedOrigDebt > 0) item.originalDebt = roundedOrigDebt;
      }
      if (typeof raw?.dueDate === 'string' && MP.utils.isValidISODate(raw.dueDate)) {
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
      if (Number.isFinite(sqm) && sqm > 0 && sqm <= 1e7) item.areaSqm = sqm;

      const own = Number(raw?.ownershipPct);
      if (Number.isFinite(own) && own > 0 && own <= 100) item.ownershipPct = own;

      const rent = Number(raw?.monthlyRent);
      if (Number.isFinite(rent) && rent > 0 && rent <= 1e9) {
        const roundedRent = MP.utils.roundMoney(rent);
        if (roundedRent > 0) item.monthlyRent = roundedRent;
      }

      if (raw?.annualExpenses !== undefined && raw?.annualExpenses !== null && raw?.annualExpenses !== '') {
        const exp = Number(raw.annualExpenses);
        if (Number.isFinite(exp) && exp >= 0 && exp <= 1e9) item.annualExpenses = MP.utils.roundMoney(exp);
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
      if (Number.isFinite(shares) && shares > 0 && shares <= 1e12) {
        item.shares = shares;
        if (Number.isFinite(unitPrice) && unitPrice > 0 && unitPrice <= 1e9) {
          item.unitPrice = unitPrice;
        }
      }
    }

    return item;
  }

  function computeTotalsFromItems(items) {
    const { toCents, fromCents } = MP.utils;
    let cuentasC = 0;
    let inversionesC = 0;
    let otrosC = 0;
    let viviendaC = 0;
    let pasivosPagarC = 0;
    let pasivosCobrarC = 0;
    let portfolioTotalC = 0;

    (Array.isArray(items) ? items : []).forEach((item) => {
      if (!item) return;
      const valC = toCents(MP.utils.toFiniteNonNegative(item.value, 0));
      if (item.category === 'cuentas') cuentasC += valC;
      else if (item.category === 'inversiones') inversionesC += valC;
      else if (item.category === 'otros') otrosC += valC;
      else if (item.category === 'vivienda') viviendaC += valC;
      else if (item.category === 'pasivos') {
        if (item.direction === 'cobrar') pasivosCobrarC += valC;
        else pasivosPagarC += valC;
      }
      if (isPortfolioCategory(item.category) && item.includeInPortfolio !== false) {
        portfolioTotalC += valC;
      }
    });

    const coreAssetsC = cuentasC + inversionesC + otrosC + viviendaC;
    const totalAssetsC = coreAssetsC + pasivosCobrarC;
    const totalLiabilitiesC = pasivosPagarC;
    const pasivosNetoC = pasivosCobrarC - pasivosPagarC;
    const totalNetC = totalAssetsC - totalLiabilitiesC;

    return {
      cuentas: fromCents(cuentasC),
      inversiones: fromCents(inversionesC),
      otros: fromCents(otrosC),
      vivienda: fromCents(viviendaC),
      pasivos: fromCents(pasivosPagarC),
      pasivosPagar: fromCents(pasivosPagarC),
      pasivosCobrar: fromCents(pasivosCobrarC),
      pasivosNeto: fromCents(pasivosNetoC),
      portfolioTotal: fromCents(portfolioTotalC),
      coreAssets: fromCents(coreAssetsC),
      totalAssets: fromCents(totalAssetsC),
      totalLiabilities: fromCents(totalLiabilitiesC),
      totalNet: fromCents(totalNetC)
    };
  }

  function normalizeSnapshot(raw, fallbackIdx = 0) {
    const { toCents, fromCents, roundMoney, toFiniteNonNegative, toFiniteNumber } = MP.utils;
    const rawItemsSource = Array.isArray(raw?.items)
      ? raw.items
      : (Array.isArray(raw?.assets) ? raw.assets : []);
    const items = dedupeEntriesById(
      rawItemsSource.filter(isPlainObject).map((it, i) => normalizeItem(it, i)),
      'item'
    );
    const totals = computeTotalsFromItems(items);

    const hasItems = items.length > 0;
    const rawPagarSource = raw?.details?.pasivosPagar !== undefined
      ? raw.details.pasivosPagar
      : raw?.details?.pasivos;
    const rawPagar = roundMoney(toFiniteNonNegative(rawPagarSource, 0));
    const rawCobrar = roundMoney(toFiniteNonNegative(raw?.details?.pasivosCobrar, 0));

    const details = {
      cuentas: hasItems ? totals.cuentas : roundMoney(toFiniteNonNegative(raw?.details?.cuentas, 0)),
      inversiones: hasItems ? totals.inversiones : roundMoney(toFiniteNonNegative(raw?.details?.inversiones, 0)),
      otros: hasItems ? totals.otros : roundMoney(toFiniteNonNegative(raw?.details?.otros, 0)),
      vivienda: hasItems ? totals.vivienda : roundMoney(toFiniteNonNegative(raw?.details?.vivienda, 0)),
      pasivos: hasItems ? totals.pasivosPagar : rawPagar,
      pasivosPagar: hasItems ? totals.pasivosPagar : rawPagar,
      pasivosCobrar: hasItems ? totals.pasivosCobrar : rawCobrar
    };

    const totalAssetsC =
      toCents(details.cuentas) +
      toCents(details.inversiones) +
      toCents(details.otros) +
      toCents(details.vivienda) +
      toCents(details.pasivosCobrar);
    const totalLiabilitiesC = toCents(details.pasivosPagar);
    const totalAssets = fromCents(totalAssetsC);
    const totalLiabilities = fromCents(totalLiabilitiesC);
    const computedNet = fromCents(totalAssetsC - totalLiabilitiesC);
    const hasNonZeroDetails = totalAssetsC > 0 || totalLiabilitiesC > 0;

    let totalNet = computedNet;
    if (hasItems) {
      totalNet = totals.totalNet;
    } else if (hasNonZeroDetails) {
      totalNet = computedNet;
    } else if (raw?.totalNet !== undefined && raw?.totalNet !== null && raw?.totalNet !== '' && Number.isFinite(Number(raw.totalNet))) {
      totalNet = roundMoney(toFiniteNumber(raw.totalNet, computedNet));
    } else if (raw?.total !== undefined && raw?.total !== null && raw?.total !== '' && Number.isFinite(Number(raw.total))) {
      totalNet = roundMoney(toFiniteNumber(raw.total, computedNet));
    }

    const outSnap = {
      id: String(raw?.id || MP.utils.generateId('snap')).trim().slice(0, 80) || MP.utils.generateId('snap'),
      date: MP.utils.normalizeISODate(typeof raw?.date === 'string' ? raw.date : '', MP.utils.getTodayISO()),
      totalNet,
      totalAssets,
      totalLiabilities,
      details,
      items
    };

    if (isPlainObject(raw?.groupOverrides)) {
      outSnap.groupOverrides = normalizeGroupOverrides(raw.groupOverrides);
    }

    return outSnap;
  }

  function sortSnapshotsDesc(snapshots) {
    return [...snapshots].sort((a, b) => {
      const byDate = String(b.date).localeCompare(String(a.date));
      if (byDate !== 0) return byDate;
      return String(b.id).localeCompare(String(a.id));
    });
  }

  // =========================================================================
  // Compatibilidad V1 (migración automática de datos locales y limpieza)
  // =========================================================================
  function tryMigrateFromV1LocalStorage() {
    const rawV1Assets = localStorage.getItem(V1_ASSETS_KEY);
    const rawV1Snapshots = localStorage.getItem(V1_SNAPSHOTS_KEY);
    if (!rawV1Assets && !rawV1Snapshots) return null;

    const state = createDefaultState();
    try {
      if (rawV1Assets) {
        const parsed = JSON.parse(rawV1Assets);
        if (Array.isArray(parsed)) {
          state.items = dedupeEntriesById(
            parsed.filter(isPlainObject).map((it, idx) => normalizeItem(it, idx)),
            'item'
          );
          state.customTags = normalizeCustomTags(state.customTags, state.items);
        }
      }
      if (rawV1Snapshots) {
        const parsedSnaps = JSON.parse(rawV1Snapshots);
        if (Array.isArray(parsedSnaps)) {
          state.snapshots = sortSnapshotsDesc(
            dedupeEntriesById(
              parsedSnaps.filter(isPlainObject).map((s, idx) => normalizeSnapshot(s, idx)),
              'snap'
            )
          );
        }
      }
      const savedDark = localStorage.getItem('dark_mode_enabled');
      if (savedDark === 'false') state.settings.theme = 'light';
      if (localStorage.getItem('discreet_mode_enabled') === 'true') {
        state.settings.discreetMode = true;
      }
      return state;
    } catch (err) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[MiPatrimonio] No se pudo migrar almacenamiento V1:', err?.name || 'Error');
      }
      return null;
    }
  }

  function cleanupLegacySecurityKeys() {
    [
      'app_pin',
      'mipatrimonio_v2_pin_hash',
      'mp_v2_pin_hash',
      'biometric_enabled',
      'mipatrimonio_v2_bio_enabled',
      'mipatrimonio_v2_bio_cred_id'
    ].forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {}
    });
  }

  function clearLegacyV1Data() {
    [V1_ASSETS_KEY, V1_SNAPSHOTS_KEY, 'dark_mode_enabled', 'discreet_mode_enabled'].forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {}
    });
  }

  function quarantineCorruptRaw(raw) {
    try {
      localStorage.setItem(CORRUPT_BACKUP_KEY, String(raw || ''));
    } catch {}
  }

  function getCorruptBackupRaw() {
    try {
      return localStorage.getItem(CORRUPT_BACKUP_KEY);
    } catch {
      return null;
    }
  }

  function clearCorruptBackup() {
    try {
      localStorage.removeItem(CORRUPT_BACKUP_KEY);
    } catch {}
  }

  function normalizeGoal(rawGoal) {
    if (!isPlainObject(rawGoal)) return null;
    const targetNum = Number(rawGoal.target);
    if (!Number.isFinite(targetNum) || targetNum <= 0) return null;
    const target = MP.utils.roundMoney(Math.min(targetNum, 1e12));
    if (target <= 0) return null;
    const title = typeof rawGoal.title === 'string'
      ? rawGoal.title.trim().slice(0, 60)
      : '';
    return {
      title: title || 'Objetivo de Patrimonio',
      target
    };
  }

  function isEncryptedVaultObject(obj) {
    return Boolean(
      isPlainObject(obj) &&
      obj.format === VAULT_FORMAT &&
      obj.v === 1 &&
      typeof obj.iv === 'string' &&
      typeof obj.ciphertext === 'string'
    );
  }

  function isEncryptedVaultJson(raw) {
    if (typeof raw !== 'string' || !raw) return false;
    try {
      return isEncryptedVaultObject(JSON.parse(raw));
    } catch {
      return false;
    }
  }

  function parseNormalizedStateObject(parsed) {
    if (!isPlainObject(parsed)) {
      throw new Error('Root state is not an object');
    }
    const state = createDefaultState();
    state.items = Array.isArray(parsed.items)
      ? dedupeEntriesById(parsed.items.filter(isPlainObject).map((it, i) => normalizeItem(it, i)), 'item')
      : [];
    state.snapshots = Array.isArray(parsed.snapshots)
      ? sortSnapshotsDesc(dedupeEntriesById(parsed.snapshots.filter(isPlainObject).map((s, i) => normalizeSnapshot(s, i)), 'snap'))
      : [];
    state.subscriptions = Array.isArray(parsed.subscriptions)
      ? dedupeEntriesById(parsed.subscriptions.filter(isPlainObject).map((sub, i) => normalizeSubscription(sub, i)), 'sub')
      : [];
    state.customTags = normalizeCustomTags(parsed.customTags, state.items);
    state.groupOverrides = normalizeGroupOverrides(parsed.groupOverrides);
    const goal = normalizeGoal(parsed.goal);
    if (goal) state.goal = goal;
    if (isPlainObject(parsed.settings)) {
      state.settings.theme = parsed.settings.theme === 'light' ? 'light' : 'dark';
      state.settings.discreetMode = Boolean(parsed.settings.discreetMode);
      state.settings.autoLogos = parsed.settings.autoLogos !== false;
      state.settings.hideOnBackground = parsed.settings.hideOnBackground !== false;
      state.settings.userName = typeof parsed.settings.userName === 'string'
        ? parsed.settings.userName.trim().slice(0, 24)
        : '';
      state.settings.categorySorts = normalizeCategorySorts(parsed.settings.categorySorts);
      state.settings.ai = normalizeAiSettings(parsed.settings.ai);
    }
    try { localStorage.setItem(THEME_KEY, state.settings.theme); } catch {}
    cleanupLegacySecurityKeys();
    return state;
  }

  function classifyStorageError(err) {
    const name = err?.name || '';
    if (name === 'QuotaExceededError' || err?.code === 22 || err?.code === 1014) {
      lastSaveError = 'quota';
    } else if (name === 'SecurityError') {
      lastSaveError = 'security';
    } else {
      lastSaveError = 'unknown';
    }
  }

  async function encryptVaultStateJson(jsonStr, vaultKey) {
    if (!isBackupEncryptionSupported() || !vaultKey) {
      throw new Error('Clave de bóveda no disponible para cifrar.');
    }
    const iv = new Uint8Array(12);
    window.crypto.getRandomValues(iv);
    const plaintext = new TextEncoder().encode(jsonStr);
    const cipherBuf = await window.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: new TextEncoder().encode(VAULT_AAD)
      },
      vaultKey,
      plaintext
    );
    return JSON.stringify({
      format: VAULT_FORMAT,
      v: 1,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf))
    });
  }

  async function decryptVaultStateEnvelope(envelope, vaultKey) {
    if (!isBackupEncryptionSupported() || !vaultKey) {
      throw new Error('Clave de bóveda no disponible para descifrar.');
    }
    const iv = base64ToBytes(envelope.iv);
    const cipherBytes = base64ToBytes(envelope.ciphertext);
    if (iv.length !== 12 || cipherBytes.length < 16) {
      throw new Error('Bóveda cifrada incompleta.');
    }
    const plainBuf = await window.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: new TextEncoder().encode(VAULT_AAD)
      },
      vaultKey,
      cipherBytes
    );
    return new TextDecoder().decode(plainBuf);
  }

  function loadState() {
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch {
      return { state: createDefaultState(), migratedFromV1: false, corrupted: false };
    }

    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (isEncryptedVaultObject(parsed)) {
          return { state: createDefaultState(), migratedFromV1: false, corrupted: false, locked: true };
        }
        const state = parseNormalizedStateObject(parsed);
        return { state, migratedFromV1: false, corrupted: false };
      } catch {
        quarantineCorruptRaw(raw);
        return {
          state: createDefaultState(),
          migratedFromV1: false,
          corrupted: true,
          corruptRaw: raw
        };
      }
    }

    const migrated = tryMigrateFromV1LocalStorage();
    if (migrated) {
      const saved = saveState(migrated);
      if (saved) {
        cleanupLegacySecurityKeys();
        clearLegacyV1Data();
      }
      return {
        state: migrated,
        migratedFromV1: saved,
        migrationSaveFailed: !saved,
        corrupted: false
      };
    }

    cleanupLegacySecurityKeys();
    return { state: createDefaultState(), migratedFromV1: false, corrupted: false };
  }

  async function loadStateAsync(vaultKey = null) {
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch {
      return { state: createDefaultState(), migratedFromV1: false, corrupted: false };
    }

    if (raw) {
      let outer;
      try {
        outer = JSON.parse(raw);
      } catch {
        quarantineCorruptRaw(raw);
        return {
          state: createDefaultState(),
          migratedFromV1: false,
          corrupted: true,
          corruptRaw: raw
        };
      }

      if (isEncryptedVaultObject(outer)) {
        if (!vaultKey) {
          return { state: createDefaultState(), migratedFromV1: false, corrupted: false, locked: true };
        }
        try {
          const plaintext = await decryptVaultStateEnvelope(outer, vaultKey);
          const parsed = JSON.parse(plaintext);
          const state = parseNormalizedStateObject(parsed);
          return { state, migratedFromV1: false, corrupted: false, encrypted: true };
        } catch {
          quarantineCorruptRaw(raw);
          return {
            state: createDefaultState(),
            migratedFromV1: false,
            corrupted: true,
            corruptRaw: raw
          };
        }
      }

      try {
        const state = parseNormalizedStateObject(outer);
        return { state, migratedFromV1: false, corrupted: false, encrypted: false };
      } catch {
        quarantineCorruptRaw(raw);
        return {
          state: createDefaultState(),
          migratedFromV1: false,
          corrupted: true,
          corruptRaw: raw
        };
      }
    }

    const migrated = tryMigrateFromV1LocalStorage();
    if (migrated) {
      const saved = await saveStateAsync(migrated, vaultKey);
      if (saved) {
        cleanupLegacySecurityKeys();
        clearLegacyV1Data();
      }
      return {
        state: migrated,
        migratedFromV1: saved,
        migrationSaveFailed: !saved,
        corrupted: false
      };
    }

    cleanupLegacySecurityKeys();
    return { state: createDefaultState(), migratedFromV1: false, corrupted: false };
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      if (state?.settings?.theme) {
        localStorage.setItem(THEME_KEY, state.settings.theme === 'light' ? 'light' : 'dark');
      }
      lastSaveError = null;
      return true;
    } catch (err) {
      classifyStorageError(err);
      return false;
    }
  }

  function saveStateAsync(state, vaultKey = null, options = {}) {
    let jsonSnapshot;
    try {
      jsonSnapshot = JSON.stringify(state);
    } catch (err) {
      classifyStorageError(err);
      return Promise.resolve(false);
    }
    const themeSnapshot = state?.settings?.theme === 'light' ? 'light' : 'dark';

    const run = async () => {
      if (typeof options.shouldAbort === 'function' && options.shouldAbort()) {
        lastSaveError = 'aborted';
        return false;
      }
      try {
        const payloadToStore = vaultKey
          ? await encryptVaultStateJson(jsonSnapshot, vaultKey)
          : jsonSnapshot;
        if (typeof options.shouldAbort === 'function' && options.shouldAbort()) {
          lastSaveError = 'aborted';
          return false;
        }
        localStorage.setItem(STORAGE_KEY, payloadToStore);
        localStorage.setItem(THEME_KEY, themeSnapshot);
        lastSaveError = null;
        return true;
      } catch (err) {
        classifyStorageError(err);
        return false;
      }
    };

    const task = saveQueue.then(run, run);
    saveQueue = task.then(() => {}, () => {});
    return task;
  }

  function waitForPendingSaves() {
    return saveQueue;
  }

  function getStorageUsage() {
    let totalBytes = 0;
    let appBytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        const val = localStorage.getItem(key) || '';
        const entryBytes = (key.length + val.length) * 2;
        totalBytes += entryBytes;
        if (key === STORAGE_KEY) appBytes = entryBytes;
      }
    } catch {
      return { totalBytes: 0, appBytes: 0, limitBytes: MAX_SAFE_STORAGE_BYTES, pct: 0 };
    }
    const pct = Math.min(100, (totalBytes / MAX_SAFE_STORAGE_BYTES) * 100);
    return {
      totalBytes,
      appBytes,
      limitBytes: MAX_SAFE_STORAGE_BYTES,
      pct
    };
  }

  function computeSummary(state) {
    const { toCents, fromCents, roundPercentagesTo100 } = MP.utils;
    const totals = computeTotalsFromItems(state.items);
    const pctBase = totals.coreAssets;
    const pctCuentas = pctBase > 0 ? (totals.cuentas / pctBase) * 100 : 0;
    const pctInversiones = pctBase > 0 ? (totals.inversiones / pctBase) * 100 : 0;
    const pctOtros = pctBase > 0 ? (totals.otros / pctBase) * 100 : 0;
    const pctVivienda = pctBase > 0 ? (totals.vivienda / pctBase) * 100 : 0;
    const [rCuentas, rInversiones, rOtros, rVivienda] = roundPercentagesTo100([
      totals.cuentas,
      totals.inversiones,
      totals.otros,
      totals.vivienda
    ]);

    // Variación: busca en una sola pasada O(N) el snapshot más reciente estrictamente anterior a hoy (o el más reciente global)
    let variation = null;
    if (state.snapshots.length > 0) {
      const todayIso = MP.utils.getTodayISO();
      const isNewerSnap = (candidate, currentBest) => {
        if (!currentBest) return true;
        const byDate = String(candidate.date).localeCompare(String(currentBest.date));
        if (byDate !== 0) return byDate > 0;
        return String(candidate.id).localeCompare(String(currentBest.id)) > 0;
      };

      let latestPrior = null;
      let latestOverall = null;
      for (let i = 0; i < state.snapshots.length; i++) {
        const snap = state.snapshots[i];
        if (!snap) continue;
        if (isNewerSnap(snap, latestOverall)) latestOverall = snap;
        if (snap.date < todayIso && isNewerSnap(snap, latestPrior)) {
          latestPrior = snap;
        }
      }

      const refSnap = latestPrior || latestOverall;
      if (refSnap) {
        const diff = fromCents(toCents(totals.totalNet) - toCents(refSnap.totalNet));
        const pct = refSnap.totalNet !== 0 ? (diff / Math.abs(refSnap.totalNet)) * 100 : null;
        variation = {
          diff,
          pct,
          label: `vs ${MP.utils.formatDateShort(refSnap.date)}`
        };
      }
    } else {
      const tracked = state.items.filter((i) => i.originalCost > 0 && i.category !== 'pasivos');
      if (tracked.length > 0) {
        const totalCostC = tracked.reduce((s, i) => s + toCents(i.originalCost), 0);
        const totalValC = tracked.reduce((s, i) => s + toCents(i.value), 0);
        const diff = fromCents(totalValC - totalCostC);
        const totalCost = fromCents(totalCostC);
        const pct = totalCost > 0 ? (diff / totalCost) * 100 : null;
        variation = {
          diff,
          pct,
          label: 'rentabilidad'
        };
      }
    }

    const goalTarget = MP.utils.roundMoney(MP.utils.toFiniteNonNegative(state.goal?.target, 0));
    const goalPct = goalTarget > 0 ? Math.max(0, Math.min(100, (totals.totalNet / goalTarget) * 100)) : 0;
    const goalRemaining = Math.max(0, fromCents(toCents(goalTarget) - toCents(totals.totalNet)));

    return {
      ...totals,
      pctCuentas,
      pctInversiones,
      pctOtros,
      pctVivienda,
      pctRounded: {
        cuentas: rCuentas,
        inversiones: rInversiones,
        otros: rOtros,
        vivienda: rVivienda
      },
      variation,
      goalTarget,
      goalPct,
      goalRemaining
    };
  }

  function bytesToBase64(bytes) {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const chunk = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, chunk);
    }
    return btoa(binary);
  }

  function base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function isBackupEncryptionSupported() {
    return Boolean(window.crypto && window.crypto.subtle && window.TextEncoder && window.TextDecoder);
  }

  async function deriveBackupAesKey(password, saltBytes, iterations) {
    const enc = new TextEncoder();
    const baseKey = await window.crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    return window.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptBackupPayload(payloadObj, password) {
    if (!isBackupEncryptionSupported()) {
      throw new Error('El cifrado de copias requiere HTTPS o localhost.');
    }
    const salt = new Uint8Array(16);
    const iv = new Uint8Array(12);
    window.crypto.getRandomValues(salt);
    window.crypto.getRandomValues(iv);

    const key = await deriveBackupAesKey(password, salt, ENCRYPTED_KDF_ITERATIONS);
    const plaintext = new TextEncoder().encode(JSON.stringify(payloadObj));
    const cipherBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      plaintext
    );

    return {
      format: ENCRYPTED_BACKUP_FORMAT,
      version: '2.0',
      exportedAt: payloadObj.exportedAt || new Date().toISOString(),
      kdf: 'PBKDF2-SHA256',
      iterations: ENCRYPTED_KDF_ITERATIONS,
      cipher: 'AES-GCM',
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf))
    };
  }

  function isEncryptedBackupJson(text) {
    try {
      const parsed = JSON.parse(text);
      return Boolean(
        isPlainObject(parsed) &&
        parsed.format === ENCRYPTED_BACKUP_FORMAT &&
        typeof parsed.ciphertext === 'string' &&
        typeof parsed.salt === 'string' &&
        typeof parsed.iv === 'string'
      );
    } catch {
      return false;
    }
  }

  async function decryptBackupPayload(text, password) {
    if (!isBackupEncryptionSupported()) {
      return { ok: false, error: 'El descifrado requiere abrir la app por HTTPS o localhost.' };
    }
    let envelope;
    try {
      envelope = JSON.parse(text);
    } catch {
      return { ok: false, error: 'El archivo no es un JSON válido.' };
    }
    if (!isPlainObject(envelope) || envelope.format !== ENCRYPTED_BACKUP_FORMAT) {
      return { ok: false, error: 'Formato cifrado no reconocido.' };
    }

    const iterations = Number(envelope.iterations);
    if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) {
      return { ok: false, error: 'Parámetros de cifrado inválidos en la copia.' };
    }

    try {
      const salt = base64ToBytes(envelope.salt);
      const iv = base64ToBytes(envelope.iv);
      const cipherBytes = base64ToBytes(envelope.ciphertext);
      if (salt.length < 8 || iv.length !== 12 || cipherBytes.length < 16) {
        return { ok: false, error: 'La copia cifrada está incompleta o dañada.' };
      }

      const key = await deriveBackupAesKey(String(password || ''), salt, iterations);
      const plainBuf = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        key,
        cipherBytes
      );
      const plaintext = new TextDecoder().decode(plainBuf);
      return { ok: true, plaintext };
    } catch {
      return { ok: false, error: 'Contraseña incorrecta o archivo dañado.' };
    }
  }

  function downloadTextFile(filename, content, mimeType = 'application/json') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Margen amplio para el diálogo de confirmación de descarga en iOS Safari standalone
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function buildBackupPayload(state) {
    return {
      version: '2.0',
      exportedAt: new Date().toISOString(),
      items: state.items,
      snapshots: state.snapshots,
      subscriptions: Array.isArray(state.subscriptions) ? state.subscriptions : [],
      customTags: state.customTags || createEmptyCustomTags(),
      groupOverrides: state.groupOverrides || {},
      goal: state.goal,
      userName: state.settings?.userName || ''
    };
  }

  async function exportBackupJson(state, options = {}) {
    const payload = buildBackupPayload(state);
    const password = typeof options.password === 'string' ? options.password : '';
    const today = MP.utils.getTodayISO();

    if (password) {
      const encryptedEnvelope = await encryptBackupPayload(payload, password);
      if (typeof options.shouldAbort === 'function' && options.shouldAbort()) {
        return { encrypted: true, aborted: true };
      }
      downloadTextFile(
        `mipatrimonio_v2_backup_cifrado_${today}.json`,
        JSON.stringify(encryptedEnvelope)
      );
      return { encrypted: true, aborted: false };
    }

    const compactJson = JSON.stringify(payload);
    const exportContent = compactJson.length <= PRETTY_EXPORT_MAX_BYTES
      ? JSON.stringify(payload, null, 2)
      : compactJson;
    downloadTextFile(
      `mipatrimonio_v2_backup_${today}.json`,
      exportContent
    );
    return { encrypted: false };
  }

  function parseBackupJson(text, currentSettings) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, error: 'El archivo no es un JSON válido.' };
    }

    if (!isPlainObject(parsed)) {
      return { ok: false, error: 'Formato de copia de seguridad no reconocido.' };
    }

    // Acepta formato V2 (items + snapshots) o V1 (assets + snapshots)
    const isV2 = Array.isArray(parsed.items);
    const isV1 = !isV2 && Array.isArray(parsed.assets);

    if (!isV2 && !isV1) {
      return { ok: false, error: 'Formato de copia de seguridad no reconocido.' };
    }

    const rawItemsAll = isV2 ? parsed.items : parsed.assets;
    const rawSnapshotsAll = Array.isArray(parsed.snapshots) ? parsed.snapshots : [];
    const rawSubsAll = Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [];

    const validRawItems = rawItemsAll.filter(isPlainObject);
    const validRawSnapshots = rawSnapshotsAll.filter(isPlainObject);
    const validRawSubs = rawSubsAll.filter(isPlainObject);
    const skippedItems = rawItemsAll.length - validRawItems.length;
    const skippedSnapshots = rawSnapshotsAll.length - validRawSnapshots.length;
    const skippedSubs = rawSubsAll.length - validRawSubs.length;

    if (rawItemsAll.length > 0 && validRawItems.length === 0) {
      return { ok: false, error: 'La copia no contiene elementos válidos.' };
    }

    let negativeValuesFixed = 0;
    let invalidValuesFixed = 0;
    let invalidDatesFixed = 0;
    let unknownCategoriesFixed = 0;

    validRawItems.forEach((it) => {
      const num = Number(it.value);
      if (!Number.isFinite(num) || num > 1e12) invalidValuesFixed += 1;
      else if (num < 0) negativeValuesFixed += 1;

      if (it.date !== undefined && it.date !== null && it.date !== '' && !MP.utils.isValidISODate(String(it.date))) {
        invalidDatesFixed += 1;
      }
      if (it.category !== undefined && !VALID_CATEGORIES.has(it.category)) {
        unknownCategoriesFixed += 1;
      }
    });

    const nextState = createDefaultState();
    nextState.items = dedupeEntriesById(
      validRawItems.map((it, idx) => normalizeItem(it, idx)),
      'item'
    );
    nextState.snapshots = sortSnapshotsDesc(
      dedupeEntriesById(
        validRawSnapshots.map((s, idx) => normalizeSnapshot(s, idx)),
        'snap'
      )
    );
    nextState.subscriptions = dedupeEntriesById(
      validRawSubs.map((sub, idx) => normalizeSubscription(sub, idx)),
      'sub'
    );
    nextState.customTags = normalizeCustomTags(parsed.customTags, nextState.items);
    nextState.groupOverrides = normalizeGroupOverrides(parsed.groupOverrides);

    const goal = normalizeGoal(parsed.goal);
    if (goal) nextState.goal = goal;

    if (isPlainObject(currentSettings)) {
      nextState.settings = { ...nextState.settings, ...currentSettings };
    }
    if (!nextState.settings.userName && typeof parsed.userName === 'string') {
      nextState.settings.userName = parsed.userName.trim().slice(0, 24);
    }

    const warnings = [];
    if (skippedItems > 0) warnings.push(`${skippedItems} elementos corruptos ignorados`);
    if (skippedSnapshots > 0) warnings.push(`${skippedSnapshots} snapshots corruptos ignorados`);
    if (skippedSubs > 0) warnings.push(`${skippedSubs} suscripciones corruptas ignoradas`);
    if (negativeValuesFixed > 0) warnings.push(`${negativeValuesFixed} importes negativos ajustados a 0 €`);
    if (invalidValuesFixed > 0) warnings.push(`${invalidValuesFixed} importes inválidos o fuera de rango ajustados`);
    if (invalidDatesFixed > 0) warnings.push(`${invalidDatesFixed} fechas inválidas ajustadas a hoy`);
    if (unknownCategoriesFixed > 0) warnings.push(`${unknownCategoriesFixed} categorías desconocidas movidas a Otros`);

    return {
      ok: true,
      sourceVersion: isV1 ? 'V1' : 'V2',
      itemsCount: nextState.items.length,
      snapshotsCount: nextState.snapshots.length,
      subscriptionsCount: nextState.subscriptions.length,
      warnings,
      state: nextState
    };
  }

  MP.storage = {
    STORAGE_KEY,
    THEME_KEY,
    CORRUPT_BACKUP_KEY,
    ENCRYPTED_BACKUP_FORMAT,
    VAULT_FORMAT,
    MAX_SAFE_STORAGE_BYTES,
    SUBSCRIPTION_CATEGORY_KEYS,
    isValidYearMonth,
    isEncryptedVaultJson,
    isPortfolioCategory,
    createDefaultState,
    createDefaultCategorySorts,
    DEFAULT_AI_PRIORITY_ORDER,
    normalizeAiPriorityOrder,
    createDefaultAiSettings,
    normalizeAiSettings,
    normalizeCategorySorts,
    normalizeGroupOverrides,
    createEmptyCustomTags,
    normalizeCustomTags,
    normalizeSubscription,
    normalizeItem,
    normalizeSnapshot,
    computeTotalsFromItems,
    computeSummary,
    sortSnapshotsDesc,
    loadState,
    loadStateAsync,
    saveState,
    saveStateAsync,
    waitForPendingSaves,
    getLastSaveError,
    getStorageUsage,
    getCorruptBackupRaw,
    clearCorruptBackup,
    clearLegacyV1Data,
    downloadTextFile,
    isBackupEncryptionSupported,
    encryptBackupPayload,
    isEncryptedBackupJson,
    decryptBackupPayload,
    buildBackupPayload,
    exportBackupJson,
    parseBackupJson
  };
})();
