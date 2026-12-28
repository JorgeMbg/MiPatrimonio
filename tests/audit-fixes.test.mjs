import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function createMockLocalStorage() {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    key(i) {
      return Array.from(store.keys())[i] ?? null;
    },
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(String(k), String(v));
    },
    removeItem(k) {
      store.delete(String(k));
    },
    clear() {
      store.clear();
    }
  };
}

function loadAppModules({ locked = false, withCryptoSubtle = true, credentials = null, origin = 'https://example.test', fetchImpl = null } = {}) {
  const localStorage = createMockLocalStorage();
  const classSet = new Set(locked ? ['is-app-locked'] : []);
  const attrs = new Map();
  const imageProbes = [];

  class MockElement {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.className = '';
      this.style = {};
      this.children = [];
      this.attributes = {};
      this._innerHTML = '';
      this.textContent = '';
      this.classList = {
        add: (...cls) => { this.className = [this.className, ...cls].filter(Boolean).join(' '); },
        contains: (cls) => this.className.split(/\s+/).includes(cls)
      };
    }
    set innerHTML(val) {
      this._innerHTML = String(val);
    }
    get innerHTML() {
      return this._innerHTML;
    }
    appendChild(child) {
      this.children.push(child);
      return child;
    }
    querySelector(sel) {
      if (sel === '.row-icon-slot') {
        return { replaceWith: (node) => { this._iconNode = node; } };
      }
      return null;
    }
    querySelectorAll() {
      return [];
    }
  }

  class MockImage {
    constructor() {
      this._src = '';
    }
    set src(val) {
      this._src = val;
      imageProbes.push(val);
    }
    get src() {
      return this._src;
    }
  }

  const sandbox = {
    window: null,
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    Date,
    JSON,
    RegExp,
    Uint8Array,
    TextEncoder,
    TextDecoder,
    Intl,
    btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    crypto: withCryptoSubtle
      ? webcrypto
      : { getRandomValues: (arr) => webcrypto.getRandomValues(arr) },
    localStorage,
    location: { origin },
    PublicKeyCredential: credentials ? function PublicKeyCredential() {} : undefined,
    navigator: { onLine: true, credentials },
    Image: MockImage,
    document: {
      documentElement: {
        classList: {
          contains: (c) => classSet.has(c),
          add: (c) => classSet.add(c),
          remove: (c) => classSet.delete(c)
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => attrs.get(k) ?? null
      },
      createElement: (tag) => new MockElement(tag)
    },
    setTimeout,
    clearTimeout,
    AbortController,
    fetch: fetchImpl || undefined
  };
  sandbox.window = sandbox;
  sandbox.isSecureContext = withCryptoSubtle;

  const ctx = vm.createContext(sandbox);
  for (const rel of ['js/utils.js', 'js/logos.js', 'js/storage.js', 'js/auth.js', 'js/charts.js', 'js/lists.js', 'js/comparator.js', 'js/subscriptions.js', 'js/demo.js', 'js/ai-store.js', 'js/ai-tools.js', 'js/ai-chat.js']) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }

  return {
    MP: sandbox.MiPatrimonio,
    localStorage,
    imageProbes,
    MockElement,
    classSet,
    attrs,
    ctx
  };
}

test('Sintaxis válida en todos los scripts del proyecto', () => {
  const files = [
    'js/boot.js',
    'js/utils.js',
    'js/logos.js',
    'js/storage.js',
    'js/auth.js',
    'js/charts.js',
    'js/lists.js',
    'js/comparator.js',
    'js/item-modal.js',
    'js/subscriptions.js',
    'js/lock-ui.js',
    'js/demo.js',
    'js/ai-store.js',
    'js/ai-tools.js',
    'js/ai-chat.js',
    'js/app.js',
    'sw.js'
  ];
  for (const rel of files) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.doesNotThrow(() => new vm.Script(code, { filename: rel }), `Error de sintaxis en ${rel}`);
  }
});

test('Aritmética en céntimos y porcentajes al 100% en utils.js', () => {
  const { MP } = loadAppModules();
  const { toCents, fromCents, roundMoney, roundPercentagesTo100, formatCurrency } = MP.utils;

  assert.equal(fromCents(toCents(0.1) + toCents(0.2) - toCents(0.3)), 0);
  assert.equal(fromCents(toCents(100.1) + toCents(200.2) - toCents(300.3)), 0);
  assert.equal(Object.is(roundMoney(-0.0001), -0), false);
  assert.equal(formatCurrency(-0.0001), formatCurrency(0));

  const pcts = roundPercentagesTo100([33.4, 33.4, 33.2]);
  assert.equal(pcts.reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(roundPercentagesTo100([0, 0, 0]), [0, 0, 0]);
});

test('Validación de fechas reales y diffDaysISO inmune a DST', () => {
  const { MP } = loadAppModules();
  const { isValidISODate, diffDaysISO, formatDateShort, formatMonthYearShort } = MP.utils;

  assert.equal(isValidISODate('2026-02-28'), true);
  assert.equal(isValidISODate('2024-02-29'), true);
  assert.equal(isValidISODate('2026-02-29'), false);
  assert.equal(isValidISODate('2026-02-31'), false);
  assert.equal(isValidISODate('2026-xx-01'), false);

  // Fechas que cruzan cambio de horario de verano/invierno en Europa
  assert.equal(diffDaysISO('2026-03-28', '2026-03-30'), 2);
  assert.equal(diffDaysISO('2026-10-24', '2026-10-26'), 2);

  assert.equal(formatDateShort('2026-xx-01').includes('undefined'), false);
  assert.equal(formatMonthYearShort('2026-xx-01').includes('undefined'), false);
});

test('storage.js: céntimos exactos en totales, resumen y referencia de variación', () => {
  const { MP } = loadAppModules();
  const today = MP.utils.getTodayISO();

  const state = MP.storage.createDefaultState();
  state.items = [
    MP.storage.normalizeItem({ id: '1', name: 'A', category: 'pasivos', direction: 'cobrar', value: 100.10 }),
    MP.storage.normalizeItem({ id: '2', name: 'B', category: 'pasivos', direction: 'cobrar', value: 200.20 }),
    MP.storage.normalizeItem({ id: '3', name: 'C', category: 'pasivos', direction: 'pagar', value: 300.30 }),
    MP.storage.normalizeItem({ id: '4', name: 'D', category: 'cuentas', value: 59999.90 }),
    MP.storage.normalizeItem({ id: '5', name: 'E', category: 'cuentas', value: 0.10 })
  ];
  state.goal = { title: 'Meta', target: 60000 };
  state.snapshots = [
    MP.storage.normalizeSnapshot({ id: 's1', date: '2025-01-01', totalNet: 0, items: [] }),
    MP.storage.normalizeSnapshot({ id: 's2', date: today, totalNet: 60000, items: [] }),
    MP.storage.normalizeSnapshot({ id: 's3', date: today, totalNet: 60000, items: [] })
  ];

  const summary = MP.storage.computeSummary(state);
  assert.equal(summary.pasivosNeto, 0);
  assert.equal(summary.totalNet, 60000);
  assert.equal(summary.goalRemaining, 0);
  // Debe comparar contra 2025-01-01 (< hoy) y devolver pct === null porque la base era 0
  assert.equal(summary.variation.label, 'vs 01 Ene');
  assert.equal(summary.variation.pct, null);
  assert.equal(summary.variation.diff, 60000);
});

test('storage.js: sanitización estricta, sin prototype pollution y deduplicación de IDs', () => {
  const { MP } = loadAppModules();

  const rawBackup = JSON.stringify({
    version: '2.0',
    items: [
      null,
      123,
      { id: 'dup', name: 'Cuenta 1', category: 'cuentas', value: -500, date: '2026-02-31' },
      { id: 'dup', name: 'Cuenta 2', category: 'cuentas', value: 'Infinity', date: '2026-01-15' }
    ],
    snapshots: [
      'invalido',
      { id: 's1', date: '2026-01-01', totalNet: 'NaN', details: { cuentas: 'Infinity' }, items: [] }
    ],
    groupOverrides: JSON.parse('{"__proto__": {"name": "hacked"}, "constructor": {"name": "bad"}, "cuentas::etf": {"name": "OK"}}')
  });

  const parsed = MP.storage.parseBackupJson(rawBackup, null);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.itemsCount, 2);
  assert.equal(parsed.snapshotsCount, 1);
  assert.equal(parsed.warnings.length >= 2, true);
  assert.equal(parsed.state.items[0].value, 0);
  assert.equal(parsed.state.items[1].value, 0);
  assert.notEqual(parsed.state.items[0].id, parsed.state.items[1].id);
  assert.equal(MP.utils.isValidISODate(parsed.state.items[0].date), true);
  assert.equal(Number.isFinite(parsed.state.snapshots[0].totalNet), true);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.state.groupOverrides, '__proto__'), false);
  assert.equal(parsed.state.groupOverrides['cuentas::etf'].name, 'OK');
});

test('storage.js: cuarentena ante JSON corrupto sin perder datos originales', () => {
  const { MP, localStorage } = loadAppModules();
  const broken = '{"items": [CORRUPTO';
  localStorage.setItem(MP.storage.STORAGE_KEY, broken);

  const loaded = MP.storage.loadState();
  assert.equal(loaded.corrupted, true);
  assert.equal(loaded.corruptRaw, broken);
  assert.equal(MP.storage.getCorruptBackupRaw(), broken);
});

test('storage.js: cifrado y descifrado AES-GCM de copias de seguridad con contraseña', async () => {
  const { MP } = loadAppModules();
  const payload = {
    version: '2.0',
    exportedAt: '2026-12-15T20:00:00.000Z',
    items: [{ id: 'a1', name: 'BBVA', category: 'cuentas', value: 1234.56, date: '2026-12-15' }],
    snapshots: []
  };

  const envelope = await MP.storage.encryptBackupPayload(payload, 'miClaveSegura123');
  const serialized = JSON.stringify(envelope);

  assert.equal(MP.storage.isEncryptedBackupJson(serialized), true);
  assert.equal(serialized.includes('BBVA'), false);
  assert.equal(serialized.includes('1234.56'), false);

  const okDec = await MP.storage.decryptBackupPayload(serialized, 'miClaveSegura123');
  assert.equal(okDec.ok, true);
  assert.deepEqual(JSON.parse(okDec.plaintext), payload);

  const badDec = await MP.storage.decryptBackupPayload(serialized, 'otraClaveIncorrecta');
  assert.equal(badDec.ok, false);
});

test('auth.js: fail-closed, bóveda DEK envuelta con PBKDF2-SHA256, cambio de PIN reutilizando DEK y backoff', async () => {
  const { MP, localStorage } = loadAppModules();

  // Fail-closed si no hay sobre DEK guardado
  assert.equal(await MP.auth.verifyPin('1234'), false);
  assert.equal(MP.auth.hasVaultKey(), false);

  // Setup PIN guarda sobre DEK cifrado con sal distinta cada vez y respeta longitud 4..8
  assert.equal(MP.auth.getPinLength(), 4);
  await MP.auth.setupPin('2580');
  assert.equal(MP.auth.getPinLength(), 4);
  assert.equal(MP.auth.hasVaultKey(), true);
  const env1 = JSON.parse(localStorage.getItem(MP.auth.DEK_PIN_KEY));
  assert.equal(env1.v, 1);
  assert.equal(env1.kdf, 'PBKDF2-SHA256');
  assert.equal(env1.iterations, 310000);

  MP.auth.clearVaultKey();
  assert.equal(MP.auth.hasVaultKey(), false);
  assert.equal(await MP.auth.verifyPin('0000'), false);
  assert.equal(MP.auth.hasVaultKey(), false);
  assert.equal(await MP.auth.verifyPin('2580'), true);
  assert.equal(MP.auth.hasVaultKey(), true);

  // Cambiar PIN reutilizando la misma DEK
  await MP.auth.setupPin('12345678', { reuseSessionDek: true });
  assert.equal(MP.auth.getPinLength(), 8);
  const env2 = JSON.parse(localStorage.getItem(MP.auth.DEK_PIN_KEY));
  assert.notEqual(env1.salt, env2.salt);
  assert.equal(await MP.auth.verifyPin('12345678'), true);
  assert.equal(await MP.auth.verifyPin('12345679'), false);

  await assert.rejects(() => MP.auth.setupPin('123'));
  await assert.rejects(() => MP.auth.setupPin('123456789'));

  // Backoff tras 5 intentos fallidos
  MP.auth.resetFailedAttempts();
  for (let i = 0; i < 4; i++) {
    const r = MP.auth.recordFailedAttempt();
    assert.equal(r.lockoutMs, 0);
  }
  const fifth = MP.auth.recordFailedAttempt();
  assert.equal(fifth.lockoutMs, 30000);
  assert.equal(MP.auth.getLockoutRemainingMs() > 0, true);
});

test('logos.js: kill-switch maestro, sin peticiones bloqueada y >= 3 letras en modo adivino', () => {
  const { MP: lockedMP, imageProbes: lockedProbes } = loadAppModules({ locked: true });
  lockedMP.logos.setExternalEnabled(true);
  lockedMP.logos.renderIconElement(
    { name: 'BBVA', category: 'cuentas' },
    lockedMP.utils.CATEGORIES.cuentas,
    'cuentas',
    { autoLogos: true }
  );
  assert.equal(lockedProbes.length, 0);

  const { MP: disabledMP, imageProbes: disabledProbes } = loadAppModules({ locked: false });
  // Por defecto externalLogosAllowed es false (kill-switch maestro)
  assert.equal(disabledMP.logos.resolveLogoSpec({ name: 'BBVA', category: 'cuentas' }, { autoLogos: true }).imgUrl, null);
  assert.equal(disabledMP.logos.resolveLogoSpec({ name: 'Ferrari', category: 'inversiones' }, { autoLogos: true }).imgUrl, null);
  assert.equal(disabledMP.logos.resolveGroupLogoSpec('CS2', [], 'otros', { autoLogos: true }).imgUrl, null);
  disabledMP.logos.renderIconElement(
    { name: 'Bitcoin', category: 'inversiones' },
    disabledMP.utils.CATEGORIES.inversiones,
    'inversiones',
    { autoLogos: true }
  );
  assert.equal(disabledProbes.length, 0);

  // Al activar explícitamente, exige >= 3 letras en modo adivino
  disabledMP.logos.setExternalEnabled(true);
  const shortSpec = disabledMP.logos.resolveLogoSpec({ name: 'ab', category: 'cuentas' }, { autoLogos: true });
  assert.equal(shortSpec.imgUrl, null);
  const validSpec = disabledMP.logos.resolveLogoSpec({ name: 'Ferrari', category: 'inversiones' }, { autoLogos: true });
  assert.equal(validSpec.imgUrl.includes('ferrari.com'), true);
});

test('charts.js: filtra puntos NaN/Infinity sin corromper el SVG', () => {
  const { MP, MockElement } = loadAppModules();
  const container = new MockElement('div');
  MP.charts.renderEvolutionChart(container, [
    { label: '01 Ene', fullLabel: '01/01/2026', value: 1000 },
    { label: '02 Ene', fullLabel: '02/01/2026', value: Number.NaN },
    { label: '03 Ene', fullLabel: '03/01/2026', value: Number.POSITIVE_INFINITY },
    { label: '04 Ene', fullLabel: '04/01/2026', value: 1500 }
  ]);
  assert.equal(container.innerHTML.includes('<svg'), true);
  assert.equal(container.innerHTML.includes('NaN'), false);
});

test('boot.js: aplica is-app-locked aunque el estado JSON esté corrupto y lee mp_v2_theme', () => {
  const { localStorage, classSet, attrs, ctx } = loadAppModules();
  localStorage.setItem('mipatrimonio_v2_state', '{JSON_CORRUPTO');
  localStorage.setItem('mp_v2_lock_enabled', '1');
  localStorage.setItem('mp_v2_dek_pin', '{"v":1}');
  localStorage.setItem('mp_v2_theme', 'light');

  const bootCode = fs.readFileSync(path.join(ROOT, 'js/boot.js'), 'utf8');
  vm.runInContext(bootCode, ctx, { filename: 'js/boot.js' });

  assert.equal(classSet.has('is-app-locked'), true);
  assert.equal(attrs.get('data-theme'), 'light');
});

test('storage.js v40: limpieza V1 tras migrar, shares sin unitPrice, snapshot consistente, deduplicación O(n) y warnings ampliados', () => {
  const { MP, localStorage } = loadAppModules();

  // Migración V1 -> V2 limpia las claves antiguas y sincroniza mp_v2_theme
  localStorage.setItem('net_worth_assets_v1', JSON.stringify([{ id: 'a1', name: 'BBVA', category: 'cuentas', value: 500 }]));
  localStorage.setItem('dark_mode_enabled', 'false');
  const migrated = MP.storage.loadState();
  assert.equal(migrated.migratedFromV1, true);
  assert.equal(localStorage.getItem('net_worth_assets_v1'), null);
  assert.equal(localStorage.getItem('dark_mode_enabled'), null);
  assert.equal(localStorage.getItem(MP.storage.THEME_KEY), 'light');
  assert.equal(migrated.state.settings.hideOnBackground, true);

  // normalizeItem conserva shares incluso sin unitPrice
  const cryptoItem = MP.storage.normalizeItem({
    id: 'c1',
    name: 'SHIB',
    category: 'inversiones',
    value: 10,
    shares: 1000000
  });
  assert.equal(cryptoItem.shares, 1000000);
  assert.equal(cryptoItem.unitPrice, undefined);

  // normalizeSnapshot reconcilia totalNet con details cuando hay details sin items y conserva groupOverrides vacíos
  const snap = MP.storage.normalizeSnapshot({
    id: 's_legacy',
    date: '2026-01-01',
    totalNet: 999999,
    details: { cuentas: 1000, inversiones: 500, pasivosPagar: 200 },
    groupOverrides: {},
    items: []
  });
  assert.equal(snap.totalNet, 1300);
  assert.deepEqual({ ...snap.groupOverrides }, {});

  // parseBackupJson advierte sobre fechas, categorías y valores no finitos + deduplicación rápida
  const manyDupes = Array.from({ length: 1500 }, () => ({
    id: 'dup',
    name: 'Activo',
    category: 'desconocida',
    value: 'NaN',
    date: '2026-02-31'
  }));
  const parsed = MP.storage.parseBackupJson(JSON.stringify({ version: '2.0', items: manyDupes, snapshots: [] }), null);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.itemsCount, 1500);
  assert.equal(new Set(parsed.state.items.map((i) => i.id)).size, 1500);
  assert.equal(parsed.warnings.some((w) => w.includes('fechas inválidas')), true);
  assert.equal(parsed.warnings.some((w) => w.includes('categorías desconocidas')), true);
  assert.equal(parsed.warnings.some((w) => w.includes('importes inválidos')), true);
});

test('auth.js v48: rechaza crear PIN sin crypto.subtle y WebAuthn PRF valida fail-closed + clientDataJSON + DEK', async () => {
  const { MP: insecureMP } = loadAppModules({ withCryptoSubtle: false });
  await assert.rejects(() => insecureMP.auth.setupPin('123456'), /HTTPS/);

  const credRaw = new Uint8Array([1, 2, 3, 4]).buffer;
  const prfSecretBytes = new Uint8Array(32).fill(42);
  const toB64Url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const encodeClientData = (obj) => new TextEncoder().encode(JSON.stringify(obj)).buffer;
  const makeAuthData = (flags) => {
    const arr = new Uint8Array(37);
    arr[32] = flags;
    return arr.buffer;
  };

  let mockCreateImpl = async () => null;
  let mockGetImpl = async () => null;
  const { MP } = loadAppModules({
    origin: 'https://jorgembg.github.io',
    credentials: {
      create: (opts) => mockCreateImpl(opts),
      get: (opts) => mockGetImpl(opts)
    }
  });
  await MP.auth.setupPin('258064');

  // Sin soporte PRF -> degrada limpiamente sin romper PIN
  mockCreateImpl = async () => ({
    rawId: credRaw,
    getClientExtensionResults: () => ({ prf: { enabled: false } })
  });
  const noPrf = await MP.auth.registerBiometric();
  assert.equal(noPrf.ok, false);
  assert.equal(noPrf.unsupportedPrf, true);
  assert.equal(MP.auth.hasBiometric(), false);

  // Registro PRF en 2 pasos (Safari/Chrome: create devuelve enabled:true sin results.first)
  mockCreateImpl = async () => ({
    rawId: credRaw,
    getClientExtensionResults: () => ({ prf: { enabled: true } })
  });
  const step1 = await MP.auth.registerBiometric();
  assert.equal(step1.ok, false);
  assert.equal(step1.needsSecondStep, true);

  mockGetImpl = async ({ publicKey }) => ({
    rawId: credRaw,
    response: {
      authenticatorData: makeAuthData(0x05),
      clientDataJSON: encodeClientData({ type: 'webauthn.get', origin: 'https://jorgembg.github.io', challenge: toB64Url(publicKey.challenge) })
    },
    getClientExtensionResults: () => ({ prf: { results: { first: prfSecretBytes.buffer } } })
  });
  const step2 = await MP.auth.completeBiometricPrfRegistration(step1.pendingBio);
  assert.equal(step2.ok, true);
  assert.equal(MP.auth.hasBiometric(), true);

  // Limpiar DEK de RAM y verificar checks fail-closed en authenticateBiometric
  MP.auth.clearVaultKey();
  assert.equal(MP.auth.hasVaultKey(), false);

  // Fail-closed: authenticatorData corto
  mockGetImpl = async ({ publicKey }) => ({
    rawId: credRaw,
    response: {
      authenticatorData: new ArrayBuffer(10),
      clientDataJSON: encodeClientData({ type: 'webauthn.get', origin: 'https://jorgembg.github.io', challenge: toB64Url(publicKey.challenge) })
    },
    getClientExtensionResults: () => ({ prf: { results: { first: prfSecretBytes.buffer } } })
  });
  assert.equal(await MP.auth.authenticateBiometric(), false);

  // Fail-closed: falta UP (0x01)
  mockGetImpl = async ({ publicKey }) => ({
    rawId: credRaw,
    response: {
      authenticatorData: makeAuthData(0x04),
      clientDataJSON: encodeClientData({ type: 'webauthn.get', origin: 'https://jorgembg.github.io', challenge: toB64Url(publicKey.challenge) })
    },
    getClientExtensionResults: () => ({ prf: { results: { first: prfSecretBytes.buffer } } })
  });
  assert.equal(await MP.auth.authenticateBiometric(), false);

  // Fail-closed: challenge incorrecto
  mockGetImpl = async () => ({
    rawId: credRaw,
    response: {
      authenticatorData: makeAuthData(0x05),
      clientDataJSON: encodeClientData({ type: 'webauthn.get', origin: 'https://jorgembg.github.io', challenge: 'challenge-falso' })
    },
    getClientExtensionResults: () => ({ prf: { results: { first: prfSecretBytes.buffer } } })
  });
  assert.equal(await MP.auth.authenticateBiometric(), false);

  // Fail-closed: origin incorrecto
  mockGetImpl = async ({ publicKey }) => ({
    rawId: credRaw,
    response: {
      authenticatorData: makeAuthData(0x05),
      clientDataJSON: encodeClientData({ type: 'webauthn.get', origin: 'https://otro-sitio.test', challenge: toB64Url(publicKey.challenge) })
    },
    getClientExtensionResults: () => ({ prf: { results: { first: prfSecretBytes.buffer } } })
  });
  assert.equal(await MP.auth.authenticateBiometric(), false);

  // Fail-closed: secreto PRF equivocado no descifra DEK
  const wrongSecret = new Uint8Array(32).fill(99);
  mockGetImpl = async ({ publicKey }) => ({
    rawId: credRaw,
    response: {
      authenticatorData: makeAuthData(0x05),
      clientDataJSON: encodeClientData({ type: 'webauthn.get', origin: 'https://jorgembg.github.io', challenge: toB64Url(publicKey.challenge) })
    },
    getClientExtensionResults: () => ({ prf: { results: { first: wrongSecret.buffer } } })
  });
  assert.equal(await MP.auth.authenticateBiometric(), false);
  assert.equal(MP.auth.hasVaultKey(), false);

  // Válido: UP+UV + clientDataJSON exacto + secreto PRF real -> recupera DEK en RAM
  mockGetImpl = async ({ publicKey }) => ({
    rawId: credRaw,
    response: {
      authenticatorData: makeAuthData(0x05),
      clientDataJSON: encodeClientData({ type: 'webauthn.get', origin: 'https://jorgembg.github.io', challenge: toB64Url(publicKey.challenge) })
    },
    getClientExtensionResults: () => ({ prf: { results: { first: prfSecretBytes.buffer } } })
  });
  assert.equal(await MP.auth.authenticateBiometric(), true);
  assert.equal(MP.auth.hasVaultKey(), true);
});

test('utils.js v40: generateId único y formatUnitPrice con precisión para cripto', () => {
  const { MP } = loadAppModules();
  const id1 = MP.utils.generateId('item');
  const id2 = MP.utils.generateId('item');
  assert.equal(id1.startsWith('item_'), true);
  assert.notEqual(id1, id2);
  assert.equal(MP.utils.formatUnitPrice(0.000012).includes('0,000012'), true);
});

test('logos.js v41: deduplica sondas Image concurrentes para la misma URL', () => {
  const { MP, imageProbes } = loadAppModules();
  MP.logos.setExternalEnabled(true);

  MP.logos.renderIconElement({ name: 'BBVA Nómina', category: 'cuentas' }, MP.utils.CATEGORIES.cuentas, 'cuentas', { autoLogos: true });
  MP.logos.renderIconElement({ name: 'BBVA Ahorro', category: 'cuentas' }, MP.utils.CATEGORIES.cuentas, 'cuentas', { autoLogos: true });

  assert.equal(imageProbes.length, 1);
});

test('lists.js v41: agrupación en carpetas, cuotas mensuales y ordenación roi-desc', () => {
  const { MP } = loadAppModules();
  const debtItems = [
    { item: MP.storage.normalizeItem({ id: 'd1', name: 'Préstamo 1', category: 'pasivos', direction: 'pagar', tag: 'Préstamo', value: 1000, paymentFrequency: 'mensual', installmentAmount: 100 }), origIndex: 0 },
    { item: MP.storage.normalizeItem({ id: 'd2', name: 'Préstamo 2', category: 'pasivos', direction: 'pagar', tag: 'Préstamo', value: 2000, paymentFrequency: 'anual', installmentAmount: 1200 }), origIndex: 1 }
  ];
  const debtEntries = MP.lists.buildCategoryEntries(debtItems, 'pasivos', [], {});
  assert.equal(debtEntries.length, 1);
  assert.equal(debtEntries[0].type, 'group');
  assert.equal(debtEntries[0].totalValue, 3000);
  assert.equal(debtEntries[0].commonInstallmentFreq, null);
  assert.equal(debtEntries[0].totalMonthlyInstallment, 200);

  const invEntries = [
    MP.lists.makeSortEntry(MP.storage.normalizeItem({ id: 'i1', name: 'Sin coste', category: 'inversiones', value: 5000 }), 0),
    MP.lists.makeSortEntry(MP.storage.normalizeItem({ id: 'i2', name: 'Bajo ROI', category: 'inversiones', value: 1100, originalCost: 1000 }), 1),
    MP.lists.makeSortEntry(MP.storage.normalizeItem({ id: 'i3', name: 'Alto ROI', category: 'inversiones', value: 1500, originalCost: 1000 }), 2)
  ].sort((a, b) => MP.lists.compareEntries(a, b, 'roi-desc'));
  assert.deepEqual(invEntries.map((e) => e.item.id), ['i3', 'i2', 'i1']);
});

test('comparator.js v41: emparejamiento en 2 pasadas (ID + nombre/categoría) y cerrados', () => {
  const { MP } = loadAppModules();
  const fromItems = [
    { id: 'a1', name: 'Cuenta BBVA', category: 'cuentas', value: 1000 },
    { id: 'a2', name: 'MSCI World', category: 'inversiones', value: 2000 },
    { id: 'a3', name: 'Fondo Antiguo', category: 'inversiones', value: 500 }
  ];
  const toItems = [
    { id: 'a1', name: 'Cuenta BBVA Renombrada', category: 'cuentas', value: 1500 },
    { id: 'new_id', name: 'msci world', category: 'inversiones', value: 2800 }
  ];
  const movers = MP.comparator.computeTopMovers(fromItems, toItems, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(movers)), [
    { name: 'msci world', diff: 800 },
    { name: 'Cuenta BBVA Renombrada', diff: 500 },
    { name: 'Fondo Antiguo (cerrado)', diff: -500 }
  ]);
});

test('storage.js v41: diagnóstico getLastSaveError, importación copia V1 y computeSummary O(N) desordenado', () => {
  const { MP, localStorage } = loadAppModules();
  const origSetItem = localStorage.setItem;

  // QuotaExceededError -> 'quota'
  localStorage.setItem = () => {
    const err = new Error('Quota exceeded');
    err.name = 'QuotaExceededError';
    throw err;
  };
  assert.equal(MP.storage.saveState(MP.storage.createDefaultState()), false);
  assert.equal(MP.storage.getLastSaveError(), 'quota');

  // SecurityError -> 'security'
  localStorage.setItem = () => {
    const err = new Error('Storage disabled');
    err.name = 'SecurityError';
    throw err;
  };
  assert.equal(MP.storage.saveState(MP.storage.createDefaultState()), false);
  assert.equal(MP.storage.getLastSaveError(), 'security');

  // Guardado correcto limpia lastSaveError
  localStorage.setItem = origSetItem;
  assert.equal(MP.storage.saveState(MP.storage.createDefaultState()), true);
  assert.equal(MP.storage.getLastSaveError(), null);

  // Importación de copia V1 (assets + snapshots legacy)
  const v1Json = JSON.stringify({
    assets: [
      { id: 'v1_a', name: 'BBVA', category: 'cuentas', value: 1200 },
      { id: 'v1_d', name: 'Hipoteca', category: 'pasivos', value: 200 }
    ],
    snapshots: [
      { id: 'v1_s1', date: '2025-05-01', total: 900, details: { cuentas: 1100, pasivos: 200 }, assets: [] }
    ]
  });
  const parsedV1 = MP.storage.parseBackupJson(v1Json, null);
  assert.equal(parsedV1.ok, true);
  assert.equal(parsedV1.sourceVersion, 'V1');
  assert.equal(parsedV1.itemsCount, 2);
  assert.equal(parsedV1.snapshotsCount, 1);
  assert.equal(parsedV1.state.snapshots[0].totalNet, 900);
  assert.equal(parsedV1.state.snapshots[0].details.pasivosPagar, 200);

  // computeSummary O(N) con snapshots desordenados y empates de fecha
  const unsortedState = MP.storage.createDefaultState();
  unsortedState.items = [MP.storage.normalizeItem({ id: 'x1', name: 'Cuenta', category: 'cuentas', value: 1500 })];
  unsortedState.snapshots = [
    MP.storage.normalizeSnapshot({ id: 'snap_b', date: '2025-06-10', totalNet: 1200, items: [] }),
    MP.storage.normalizeSnapshot({ id: 'snap_a', date: '2025-06-10', totalNet: 1000, items: [] }),
    MP.storage.normalizeSnapshot({ id: 'snap_old', date: '2025-01-01', totalNet: 500, items: [] })
  ];
  const summary = MP.storage.computeSummary(unsortedState);
  assert.equal(summary.variation.diff, 300);
  assert.equal(summary.variation.label, 'vs 10 Jun');
});

test('auth.js y utils.js v41: mensajes de error WebAuthn y formato de meses', async () => {
  let createError = null;
  const { MP } = loadAppModules({
    credentials: {
      create: async () => { throw createError; }
    }
  });
  await MP.auth.setupPin('258064');

  createError = Object.assign(new Error('Insecure'), { name: 'SecurityError' });
  const secRes = await MP.auth.registerBiometric();
  assert.equal(secRes.ok, false);
  assert.equal(secRes.reason.includes('HTTPS'), true);

  createError = Object.assign(new Error('Cancelled'), { name: 'NotAllowedError' });
  const cancelRes = await MP.auth.registerBiometric();
  assert.equal(cancelRes.ok, false);
  assert.equal(cancelRes.reason.includes('cancelado'), true);

  assert.equal(MP.utils.formatDateShort('2026-01-05'), '05 Ene');
  assert.equal(MP.utils.formatMonthYearShort('2026-12-16'), 'Dic 2026');
});

test('auth.js v43: resiliente ante SecurityError y QuotaExceededError con rollback en setupPin', async () => {
  const { MP, localStorage } = loadAppModules();
  const origGet = localStorage.getItem;
  const origSet = localStorage.setItem;

  // SecurityError al leer no debe lanzar excepción en arranque ni abrir acceso (fail-closed)
  localStorage.getItem = () => {
    const err = new Error('Blocked');
    err.name = 'SecurityError';
    throw err;
  };
  assert.equal(MP.auth.isLockEnabled(), false);
  assert.equal(MP.auth.getPinLength(), 4);
  assert.equal(await MP.auth.verifyPin('1234'), false);
  localStorage.getItem = origGet;

  // QuotaExceededError en recordFailedAttempt no rompe la pantalla de desbloqueo
  await MP.auth.setupPin('2580');
  const prevDekPin = localStorage.getItem(MP.auth.DEK_PIN_KEY);
  localStorage.setItem = () => {
    const err = new Error('Quota exceeded');
    err.name = 'QuotaExceededError';
    throw err;
  };
  const attemptRes = MP.auth.recordFailedAttempt();
  assert.equal(attemptRes.attempts, 1);

  // Rollback en setupPin si falla una escritura intermedia (ej. al guardar PIN_LENGTH_KEY)
  let writes = 0;
  localStorage.setItem = (k, v) => {
    writes += 1;
    if (writes === 2) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    origSet.call(localStorage, k, v);
  };
  await assert.rejects(() => MP.auth.setupPin('123456'), /almacenamiento/);
  localStorage.setItem = origSet;
  assert.equal(localStorage.getItem(MP.auth.DEK_PIN_KEY), prevDekPin);
  assert.equal(localStorage.getItem(MP.auth.PIN_LENGTH_KEY), '4');
});

test('storage.js y comparator.js v43: redondeo sub-céntimo a >0 y snapshots legacy sin desglose', () => {
  const { MP } = loadAppModules();

  // Objetivo < 0,005 € no debe persistirse con target 0
  const parsedSubCentGoal = MP.storage.parseBackupJson(JSON.stringify({
    version: '2.0',
    items: [
      {
        id: 'i1',
        name: 'ETF',
        category: 'inversiones',
        value: 100,
        originalCost: 0.004
      },
      {
        id: 'd1',
        name: 'Préstamo',
        category: 'pasivos',
        value: 500,
        installmentAmount: 0.001,
        originalDebt: 0.004
      },
      {
        id: 'v1',
        name: 'Piso',
        category: 'vivienda',
        value: 100000,
        monthlyRent: 0.002
      }
    ],
    snapshots: [],
    goal: { title: 'Meta rota', target: 0.004 }
  }), null);

  assert.equal(parsedSubCentGoal.ok, true);
  assert.equal(parsedSubCentGoal.state.goal.target, 60000);
  assert.equal(parsedSubCentGoal.state.items[0].originalCost, undefined);
  assert.equal(parsedSubCentGoal.state.items[1].installmentAmount, undefined);
  assert.equal(parsedSubCentGoal.state.items[1].originalDebt, undefined);
  assert.equal(parsedSubCentGoal.state.items[2].monthlyRent, undefined);

  // Detección de snapshots sin desglose de activos en comparator.js
  assert.equal(MP.comparator.isUnitemizedSnapshot({ totalNet: 900, details: { cuentas: 1100, pasivosPagar: 200 }, items: [] }), true);
  assert.equal(MP.comparator.isUnitemizedSnapshot({ totalNet: 0, details: { cuentas: 500, pasivosPagar: 500 }, items: [] }), true);
  assert.equal(MP.comparator.isUnitemizedSnapshot({ totalNet: 0, details: { cuentas: 0 }, items: [] }), false);
  assert.equal(MP.comparator.isUnitemizedSnapshot({ totalNet: 900, details: { cuentas: 900 }, items: [{ id: 'a1' }] }), false);
});

test('lists.js v43: deuda con originalDebt < value sin otros extras no renderiza pie vacío', () => {
  const { MP } = loadAppModules();
  const debtItem = MP.storage.normalizeItem({
    id: 'd_grow',
    name: 'Tarjeta',
    category: 'pasivos',
    direction: 'pagar',
    value: 1200,
    originalDebt: 1000,
    date: '2026-12-16'
  });
  const card = MP.lists.createItemCardElement(
    debtItem,
    'pasivos',
    MP.utils.CATEGORIES.pasivos,
    MP.storage.computeTotalsFromItems([debtItem]),
    false,
    { readOnly: true, autoLogos: false }
  );
  assert.equal(card.classList.contains('has-footer'), false);
  assert.equal(card.innerHTML.includes('16/12/2026'), true);
});

test('demo.js y storage.js v46: Modo Demo sin tocar localStorage y sin sobrescritura de etiquetas Auto al recargar', () => {
  const { MP, localStorage } = loadAppModules();

  const demoState = MP.demo.createDemoState({ theme: 'light', autoLogos: false });
  assert.equal(demoState.items.length > 15, true);
  assert.equal(demoState.snapshots.length, 5);
  assert.equal(demoState.settings.theme, 'light');
  assert.equal(demoState.settings.autoLogos, false);
  assert.equal(demoState.settings.hideOnBackground, false);
  assert.equal(localStorage.length, 0);

  // Etiquetas manuales heredadas (ej. CS2) se conservan y registran en customTags sin romper nada
  // y elementos nuevos en Auto (ej. Coinbase o iShares Bitcoin ETF) NO se convierten a Criptomoneda al recargar
  const state = MP.storage.createDefaultState();
  state.items = [
    MP.storage.normalizeItem({ id: 'old_cs2', name: 'AWP Asiimov', category: 'otros', tag: 'CS2', value: 450 }),
    MP.storage.normalizeItem({ id: 'inv_coin', name: 'Coinbase', category: 'inversiones', value: 1200 }),
    MP.storage.normalizeItem({ id: 'inv_btc_etf', name: 'iShares Bitcoin ETF', category: 'inversiones', value: 3000 })
  ];
  MP.storage.saveState(state);

  const reloaded = MP.storage.loadState();
  assert.equal(reloaded.corrupted, false);
  assert.equal(reloaded.state.items[0].tag, 'CS2');
  assert.equal(reloaded.state.customTags.otros.includes('CS2'), true);
  assert.equal(reloaded.state.items[1].tag, undefined);
  assert.equal(MP.utils.getItemTagLabel(reloaded.state.items[1], reloaded.state.customTags.inversiones), 'Acciones');
  assert.equal(reloaded.state.items[2].tag, undefined);
  assert.equal(MP.utils.getItemTagLabel(reloaded.state.items[2], reloaded.state.customTags.inversiones), 'ETF');
});

test('utils.js y logos.js v47: precisión en nuevas etiquetas, customTags cortos y sin dominios inventados', () => {
  const { MP } = loadAppModules();
  const { detectItemTag } = MP.utils;

  // Sin falsos positivos en pasivos ni cuentas
  assert.equal(detectItemTag('Préstamo coche 48 cuotas', 'pasivos'), 'Préstamo coche');
  assert.equal(detectItemTag('Préstamo personal 24 cuotas', 'pasivos'), 'Préstamo');
  assert.equal(detectItemTag('Compra Klarna 3 cuotas', 'pasivos'), 'Compra a plazos');
  assert.equal(detectItemTag('Cuenta Comunidad', 'cuentas'), 'Cuenta corriente');
  assert.equal(detectItemTag('Cuenta común casa', 'cuentas'), 'Cuenta conjunta');

  // Etiquetas personalizadas cortas (<= 3 letras) solo coinciden por palabra completa
  assert.equal(detectItemTag('Nvidia', 'inversiones', ['IA']), 'Acciones');
  assert.equal(detectItemTag('Fondo IA', 'inversiones', ['IA']), 'IA');
  assert.equal(detectItemTag('AWP CS2', 'otros', ['CS2']), 'CS2');

  // logos.js no inventa dominios .com para presets nuevos y mantiene CS2 como personalizada
  MP.logos.setExternalEnabled(true);
  assert.equal(MP.logos.resolveLogoSpec({ name: 'Cuenta conjunta', category: 'cuentas' }, { autoLogos: true }).imgUrl, null);
  assert.equal(MP.logos.resolveLogoSpec({ name: 'Fondo monetario', category: 'inversiones' }, { autoLogos: true }).imgUrl, null);
  assert.equal(MP.logos.resolveLogoSpec({ name: 'Relojes de colección', category: 'otros' }, { autoLogos: true }).imgUrl, null);
  const cs2Spec = MP.logos.resolveLogoSpec({ name: 'AWP Asiimov', category: 'otros', tag: 'CS2' }, { autoLogos: true });
  assert.equal(cs2Spec.source, 'tag');
  assert.equal(cs2Spec.fallbackBadge.label, 'CS2');
});

test('storage.js + auth.js v48: bóveda AES-256-GCM en localStorage, fail-closed, cola FIFO y descifrado al desactivar', async () => {
  const { MP, localStorage } = loadAppModules();

  await MP.auth.setupPin('135790');
  const state = MP.storage.createDefaultState();
  state.items = [
    MP.storage.normalizeItem({ id: 'b1', name: 'BBVA Secreto', category: 'cuentas', value: 42500.75 })
  ];
  state.settings.theme = 'light';

  const saved = await MP.storage.saveStateAsync(state, MP.auth.getVaultKey());
  assert.equal(saved, true);

  // localStorage contiene el sobre cifrado sin rastro de datos en claro
  const rawStored = localStorage.getItem(MP.storage.STORAGE_KEY);
  assert.equal(MP.storage.isEncryptedVaultJson(rawStored), true);
  assert.equal(rawStored.includes('BBVA Secreto'), false);
  assert.equal(rawStored.includes('42500'), false);
  assert.equal(localStorage.getItem(MP.storage.THEME_KEY), 'light');

  // Fail-closed sin llave: devuelve locked:true y NO corrompe ni pone en cuarentena
  const lockedLoad = await MP.storage.loadStateAsync(null);
  assert.equal(lockedLoad.locked, true);
  assert.equal(lockedLoad.corrupted, false);
  assert.equal(MP.storage.getCorruptBackupRaw(), null);

  // Desbloqueo con PIN recupera la DEK y descifra los datos intactos
  MP.auth.clearVaultKey();
  assert.equal(await MP.auth.verifyPin('135790'), true);
  const unlocked = await MP.storage.loadStateAsync(MP.auth.getVaultKey());
  assert.equal(unlocked.corrupted, false);
  assert.equal(unlocked.encrypted, true);
  assert.equal(unlocked.state.items.length, 1);
  assert.equal(unlocked.state.items[0].name, 'BBVA Secreto');
  assert.equal(unlocked.state.items[0].value, 42500.75);

  // Cola FIFO: dos guardados concurrentes terminan con el último valor
  const state2 = { ...unlocked.state, goal: { title: 'Meta 1', target: 100000 } };
  const state3 = { ...unlocked.state, goal: { title: 'Meta 2', target: 250000 } };
  const [r1, r2] = await Promise.all([
    MP.storage.saveStateAsync(state2, MP.auth.getVaultKey()),
    MP.storage.saveStateAsync(state3, MP.auth.getVaultKey())
  ]);
  assert.equal(r1, true);
  assert.equal(r2, true);
  const afterQueue = await MP.storage.loadStateAsync(MP.auth.getVaultKey());
  assert.equal(afterQueue.state.goal.target, 250000);

  // Desactivar bloqueo vuelve a texto plano y limpia las claves
  const plainSaved = await MP.storage.saveStateAsync(afterQueue.state, null);
  assert.equal(plainSaved, true);
  MP.auth.disableLock();
  assert.equal(MP.auth.isLockEnabled(), false);
  assert.equal(MP.auth.hasVaultKey(), false);
  assert.equal(MP.storage.isEncryptedVaultJson(localStorage.getItem(MP.storage.STORAGE_KEY)), false);
  const plainLoaded = await MP.storage.loadStateAsync(null);
  assert.equal(plainLoaded.state.items[0].name, 'BBVA Secreto');
});

test('demo.js y logos.js v49: Trade Republic 100k, logos de carpetas, relojes separados + Omega y logo vectorial de Oro', () => {
  const { MP } = loadAppModules();
  MP.logos.setExternalEnabled(true);

  const demoState = MP.demo.createDemoState({ theme: 'dark', autoLogos: true });
  const byId = new Map(demoState.items.map((it) => [it.id, it]));

  // Trade Republic Efectivo en 100.000 €
  assert.equal(byId.get('demo_cta_tr').value, 100000);

  // Logos de carpetas ETFs Indexados (Trade Republic) y Fondos Indexados (MyInvestor)
  assert.equal(demoState.groupOverrides['inversiones::etf'].name, 'ETFs Indexados');
  assert.equal(demoState.groupOverrides['inversiones::etf'].logoQuery, 'Trade Republic');
  assert.equal(demoState.groupOverrides['inversiones::fondo indexado'].name, 'Fondos Indexados');
  assert.equal(demoState.groupOverrides['inversiones::fondo indexado'].logoQuery, 'MyInvestor');

  const etfGroupSpec = MP.logos.resolveGroupLogoSpec(
    'ETF',
    demoState.items.filter((it) => it.tag === 'ETF'),
    'inversiones',
    { autoLogos: true, logoOverride: demoState.groupOverrides['inversiones::etf'].logoQuery }
  );
  assert.equal(etfGroupSpec.imgUrl.includes('traderepublic.com'), true);

  const fundGroupSpec = MP.logos.resolveGroupLogoSpec(
    'Fondo indexado',
    demoState.items.filter((it) => it.tag === 'Fondo indexado'),
    'inversiones',
    { autoLogos: true, logoOverride: demoState.groupOverrides['inversiones::fondo indexado'].logoQuery }
  );
  assert.equal(fundGroupSpec.imgUrl.includes('myinvestor.es'), true);

  // Relojes separados (sin agrupar pese al mismo tag) y detección de Omega + catálogo de relojes
  const rolex = byId.get('demo_oth_rolex');
  const omega = byId.get('demo_oth_omega');
  assert.equal(rolex.tag, 'Relojes y joyas');
  assert.equal(omega.tag, 'Relojes y joyas');
  assert.equal(rolex.groupByTag, false);
  assert.equal(omega.groupByTag, false);

  const otrosIndexed = demoState.items
    .map((item, origIndex) => ({ item, origIndex }))
    .filter(({ item }) => item.category === 'otros');
  const otrosEntries = MP.lists.buildCategoryEntries(otrosIndexed, 'otros', [], demoState.groupOverrides);
  assert.equal(otrosEntries.some((e) => e.type === 'item' && e.item.id === 'demo_oth_rolex'), true);
  assert.equal(otrosEntries.some((e) => e.type === 'item' && e.item.id === 'demo_oth_omega'), true);
  assert.equal(otrosEntries.some((e) => e.type === 'group' && e.label === 'Relojes y joyas'), false);

  const omegaSpec = MP.logos.resolveLogoSpec(omega, { autoLogos: true });
  assert.equal(omegaSpec.imgUrl.includes('omegawatches.com'), true);
  assert.equal(omegaSpec.fallbackBadge.label, 'Ω');

  const tudorSpec = MP.logos.resolveLogoSpec({ name: 'Tudor Black Bay 58', category: 'otros' }, { autoLogos: true });
  assert.equal(tudorSpec.imgUrl.includes('tudorwatch.com'), true);

  // Viviendas actualizadas
  assert.equal(byId.get('demo_viv_principal').name, 'Vivienda Habitual');
  assert.equal(byId.get('demo_viv_principal').location, 'Madrid');
  assert.equal(byId.get('demo_viv_segunda').name, 'Apartamento Costa Brava');
  assert.equal(byId.get('demo_viv_segunda').location, 'Begur, Cataluña');

  // Icono vectorial dedicado para carpeta Oro e ítem sin marca con tag Oro (sin falsos positivos en eToro/Ahorro)
  const goldItems = demoState.items.filter((it) => it.tag === 'Oro');
  const goldGroupSpec = MP.logos.resolveGroupLogoSpec('Oro', goldItems, 'inversiones', { autoLogos: true });
  assert.equal(goldGroupSpec.source, 'group-gold');
  assert.equal(goldGroupSpec.customIconClass, 'is-gold-tag');
  assert.equal(goldGroupSpec.customSvg.includes('#d69601'), true);

  const goldOverrideSpec = MP.logos.resolveGroupLogoSpec('Metales', [], 'inversiones', { autoLogos: true, logoOverride: 'Oro' });
  assert.equal(goldOverrideSpec.customIconClass, 'is-gold-tag');

  const goldBarEl = MP.logos.renderIconElement(byId.get('demo_inv_gold_bar'), MP.utils.CATEGORIES.inversiones, 'inversiones', { autoLogos: true });
  assert.equal(goldBarEl.className.includes('is-gold-tag'), true);

  // Invesco Physical Gold ETC mantiene su logo propio de Invesco
  const goldEtcSpec = MP.logos.resolveLogoSpec(byId.get('demo_inv_gold_etc'), { autoLogos: true });
  assert.equal(goldEtcSpec.imgUrl.includes('invesco.com'), true);

  // Sin falsos positivos con subcadena "oro" (eToro, Ahorro, Tesoro)
  const ahorroGroupSpec = MP.logos.resolveGroupLogoSpec('Ahorro', [], 'cuentas', { autoLogos: true });
  assert.equal(ahorroGroupSpec.customIconClass, undefined);
  const etoroGroupSpec = MP.logos.resolveGroupLogoSpec('eToro', [], 'inversiones', { autoLogos: true });
  assert.equal(etoroGroupSpec.imgUrl.includes('etoro.com'), true);
});

test('ai-tools.js, ai-store.js y ai-chat.js v50 (3.0): calculadora segura, privacidad bajo demanda, bóveda cifrada y cliente Gemini con fallback 429', async () => {
  const fetchCalls = [];
  let mockHandler = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const { MP, localStorage } = loadAppModules({
    fetchImpl: async (url, opts) => {
      fetchCalls.push({ url, opts });
      return mockHandler(url, opts);
    }
  });

  // 1. Calculadora segura sin eval (CAGR 3 años, rebalanceo 7% y rechazo de inyección)
  const cagr = MP.aiTools.evaluateMathExpression('(2^(1/3) - 1) * 100');
  assert.equal(cagr.ok, true);
  assert.equal(cagr.rounded2, 25.99);

  const rebal = MP.aiTools.evaluateMathExpression('(0.07 * 100000 - 2000) / (1 - 0.07)');
  assert.equal(rebal.ok, true);
  assert.equal(rebal.rounded2, 5376.34);

  const fnCalc = MP.aiTools.evaluateMathExpression('round(sqrt(144) + pow(2, 3), 2)');
  assert.equal(fnCalc.ok, true);
  assert.equal(fnCalc.result, 20);

  assert.equal(MP.aiTools.evaluateMathExpression('10 / 0').ok, false);
  assert.equal(MP.aiTools.evaluateMathExpression('process.exit(1)').ok, false);
  assert.equal(MP.aiTools.evaluateMathExpression('window.location').ok, false);

  // 2. Privacidad bajo demanda: sin notes ni cadastralRef + anonimización + permisos
  const demoState = MP.demo.createDemoState({ theme: 'dark', autoLogos: true });
  const goldSearch = MP.aiTools.searchPortfolioItems(demoState, { etiqueta: 'Oro' }, { anonymizeNames: false });
  assert.equal(goldSearch.matchedCount, 2);
  assert.equal(goldSearch.items.every((it) => it.notes === undefined && it.cadastralRef === undefined), true);

  const vivSearch = MP.aiTools.searchPortfolioItems(demoState, { categoria: 'vivienda' }, { anonymizeNames: true });
  assert.equal(vivSearch.items.every((it) => it.cadastralRef === undefined && it.notes === undefined && it.location === undefined), true);
  assert.equal(vivSearch.items.some((it) => it.name.includes('Begur') || it.name.includes('Costa Brava')), false);

  const noReadTools = MP.aiTools.getToolDeclarations({ allowReadPortfolio: false, allowActions: true });
  assert.equal(noReadTools.some((d) => d.name === 'consultar_resumen_totales'), false);
  assert.equal(noReadTools.some((d) => d.name === 'proponer_crear_activo'), true);

  const noActionTools = MP.aiTools.getToolDeclarations({ allowReadPortfolio: true, allowActions: false });
  assert.equal(noActionTools.some((d) => d.name === 'proponer_crear_activo'), false);
  assert.equal(noActionTools.some((d) => d.name === 'consultar_resumen_totales'), true);

  // 3. Propuestas y aplicación atómica (crear, actualizar, eliminar, snapshot)
  const createCall = MP.aiTools.executeToolCall('proponer_crear_activo', {
    name: 'Sabadell Cuenta',
    category: 'cuentas',
    value: 1200
  }, demoState, { allowReadPortfolio: true, allowActions: true });
  assert.equal(createCall.accessedScope, null);
  assert.equal(createCall.proposal.type, 'create');
  assert.equal(MP.aiTools.applyProposedAction(demoState, createCall.proposal).ok, true);
  const createdItem = demoState.items.find((it) => it.name === 'Sabadell Cuenta');
  assert.equal(createdItem.value, 1200);

  const updateCall = MP.aiTools.executeToolCall('proponer_actualizar_activo', {
    itemId: createdItem.id,
    updates: { value: 1500 }
  }, demoState, { allowReadPortfolio: true, allowActions: true });
  assert.equal(updateCall.proposal.diff.value.from, 1200);
  assert.equal(updateCall.proposal.diff.value.to, 1500);
  assert.equal(MP.aiTools.applyProposedAction(demoState, updateCall.proposal).ok, true);
  assert.equal(demoState.items.find((it) => it.id === createdItem.id).value, 1500);

  const delCall = MP.aiTools.executeToolCall('proponer_eliminar_activo', {
    itemId: createdItem.id
  }, demoState, { allowReadPortfolio: true, allowActions: true });
  assert.equal(MP.aiTools.applyProposedAction(demoState, delCall.proposal).ok, true);
  assert.equal(demoState.items.some((it) => it.id === createdItem.id), false);

  // 4. settings.ai viene OFF por defecto, se cifra en la bóveda y NO entra en backups JSON
  const st = MP.storage.createDefaultState();
  assert.equal(st.settings.ai.enabled, false);
  st.settings.ai.enabled = true;
  st.settings.ai.apiKey = 'AIzaSecretTestKey12345';
  const backupJson = JSON.stringify(MP.storage.buildBackupPayload(st));
  assert.equal(backupJson.includes('AIzaSecretTestKey12345'), false);

  await MP.auth.setupPin('246810');
  const vaultKey = MP.auth.getVaultKey();
  assert.equal(await MP.storage.saveStateAsync(st, vaultKey), true);
  assert.equal(localStorage.getItem(MP.storage.STORAGE_KEY).includes('AIzaSecretTestKey12345'), false);

  // 5. aiStore cifra conversaciones con AES-256-GCM sin tocar localStorage
  const lsBefore = localStorage.length;
  await MP.aiStore.saveConversation({
    id: 'chat_1',
    title: 'Plan de Oro secreto',
    messages: [{ role: 'user', text: 'Tengo 27.700 € en oro' }]
  }, vaultKey);
  assert.equal(localStorage.length, lsBefore);
  const encRec = await MP.aiStore.encryptRecordPayload({
    id: 'chat_2',
    title: 'Secreto',
    messages: [{ role: 'user', text: '100.000 € en Trade Republic' }]
  }, vaultKey);
  assert.equal(MP.aiStore.isEncryptedRecord(encRec), true);
  assert.equal(JSON.stringify(encRec).includes('Trade Republic'), false);
  assert.equal(await MP.aiStore.decryptRecordPayload(encRec, null), null);
  const decRec = await MP.aiStore.decryptRecordPayload(encRec, vaultKey);
  assert.equal(decRec.messages[0].text, '100.000 € en Trade Republic');

  // 6. Cliente Gemini: cabecera x-goog-api-key (nunca en URL), creación sin leer patrimonio y fallback 429
  let step = 0;
  mockHandler = async (url, opts) => {
    assert.equal(url.includes('AIzaSecretTestKey12345'), false);
    assert.equal(opts.headers['x-goog-api-key'], 'AIzaSecretTestKey12345');
    step += 1;
    if (step === 1) {
      // Simular 429 en modelo principal -> debe reintentar con fallbackModel
      return { ok: false, status: 429, json: async () => ({ error: { message: 'Quota exceeded' } }) };
    }
    if (step === 2) {
      assert.equal(url.includes('gemini-3.5-flash-lite'), true);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              role: 'model',
              parts: [{ functionCall: { name: 'proponer_crear_activo', args: { name: 'Sabadell', category: 'cuentas', value: 1200 } } }]
            }
          }]
        })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{
          content: {
            role: 'model',
            parts: [{ text: 'Listo, pulsa **Confirmar** para añadir tu cuenta del Sabadell.' }]
          }
        }]
      })
    };
  };

  const turnRes = await MP.aiChat.runGeminiTurn({
    userText: 'Añádeme cuenta de Sabadell con 1200 euros',
    historyMessages: [],
    state: demoState,
    settings: {
      apiKey: 'AIzaSecretTestKey12345',
      model: 'gemini-4-hydrogen',
      fallbackModel: 'gemini-3.5-flash-lite',
      autoFallback: true,
      allowReadPortfolio: true,
      allowActions: true,
      anonymizeNames: false
    }
  });
  assert.equal(turnRes.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(turnRes.privacyUsedData, false);
  assert.equal(turnRes.privacyLabel, 'Sin consultar tus datos');
  assert.equal(turnRes.actions.length, 1);
  assert.equal(turnRes.actions[0].payload.item.value, 1200);

  // Anti-XSS en formateador de respuestas
  const safeHtml = MP.aiChat.formatAiTextToHtml('<img src=x onerror=alert(1)> **ok**');
  assert.equal(safeHtml.includes('<img'), false);
  assert.equal(safeHtml.includes('<strong>ok</strong>'), true);
});

test('ai-chat.js y ai-tools.js v51: multi-proveedor (Gemini, Claude, OpenAI, OpenRouter, DeepSeek, xAI), auto-detección y modelos solo reales', async () => {
  let mockHandler = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const { MP } = loadAppModules({
    fetchImpl: async (url, opts) => mockHandler(url, opts)
  });

  // 1. Auto-detección de proveedor por prefijo de clave (y respeto a DeepSeek manual)
  assert.equal(MP.aiChat.detectProviderFromKey('AIzaSyTest123', 'openai'), 'gemini');
  assert.equal(MP.aiChat.detectProviderFromKey('sk-ant-api03-xyz', 'gemini'), 'anthropic');
  assert.equal(MP.aiChat.detectProviderFromKey('sk-or-v1-xyz', 'gemini'), 'openrouter');
  assert.equal(MP.aiChat.detectProviderFromKey('xai-abc123', 'gemini'), 'xai');
  assert.equal(MP.aiChat.detectProviderFromKey('sk-proj-abc123', 'gemini'), 'openai');
  assert.equal(MP.aiChat.detectProviderFromKey('sk-deepseek-123', 'deepseek'), 'deepseek');

  // Solo 6 proveedores válidos (sin Groq) y normalización segura en storage.js
  assert.equal(MP.storage.normalizeAiSettings({ provider: 'anthropic' }).provider, 'anthropic');
  assert.equal(MP.storage.normalizeAiSettings({ provider: 'groq' }).provider, 'gemini');

  // 2. Conversión de esquemas de herramientas a formato Anthropic y OpenAI
  const anthTools = MP.aiTools.getAnthropicTools({ allowReadPortfolio: true, allowActions: true });
  assert.equal(anthTools.some((t) => t.name === 'calcular_expresion' && t.input_schema.type === 'object'), true);
  const oaiTools = MP.aiTools.getOpenAiTools({ allowReadPortfolio: false, allowActions: true });
  assert.equal(oaiTools.some((t) => t.type === 'function' && t.function.name === 'proponer_crear_activo'), true);
  assert.equal(oaiTools.some((t) => t.function.name === 'consultar_resumen_totales'), false);

  // 3. Descubrimiento en vivo de modelos Anthropic y OpenAI (filtrando no-texto)
  mockHandler = async (url, opts) => {
    assert.equal(url.includes('api.anthropic.com/v1/models'), true);
    assert.equal(opts.headers['x-api-key'], 'sk-ant-test');
    assert.equal(opts.headers['anthropic-dangerous-direct-browser-access'], 'true');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          { id: 'claude-haiku-4-5', display_name: 'Claude Haiku 4.5' },
          { id: 'claude-sonnet-4-5', display_name: 'Claude Sonnet 4.5' }
        ]
      })
    };
  };
  const anthModels = await MP.aiChat.fetchAvailableModels('anthropic', 'sk-ant-test');
  assert.equal(anthModels.length, 2);
  assert.equal(anthModels[0].id, 'claude-sonnet-4-5');

  mockHandler = async (url, opts) => {
    assert.equal(url.includes('api.openai.com/v1/models'), true);
    assert.equal(opts.headers.Authorization, 'Bearer sk-proj-test');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          { id: 'whisper-1' },
          { id: 'dall-e-3' },
          { id: 'text-embedding-3-large' },
          { id: 'gpt-4o-mini' },
          { id: 'gpt-4.1' }
        ]
      })
    };
  };
  const oaiModels = await MP.aiChat.fetchAvailableModels('openai', 'sk-proj-test');
  assert.deepEqual(JSON.parse(JSON.stringify(oaiModels.map((m) => m.id))), ['gpt-4o-mini', 'gpt-4.1']);

  // 4. Flujo completo Anthropic Claude (tool_use -> tool_result sin leer patrimonio)
  const demoState = MP.demo.createDemoState({ theme: 'dark', autoLogos: true });
  let anthStep = 0;
  mockHandler = async (url, opts) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(opts.headers['anthropic-dangerous-direct-browser-access'], 'true');
    anthStep += 1;
    if (anthStep === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          content: [{ type: 'tool_use', id: 'tu_1', name: 'proponer_crear_activo', input: { name: 'Sabadell', category: 'cuentas', value: 1200 } }]
        })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        content: [{ type: 'text', text: 'Tarjeta lista para añadir **Sabadell** con 1.200,00 €.' }]
      })
    };
  };
  const anthRes = await MP.aiChat.runAiTurn({
    userText: 'Añádeme cuenta Sabadell con 1200 €',
    historyMessages: [],
    state: demoState,
    settings: {
      provider: 'anthropic',
      apiKey: 'sk-ant-test',
      model: 'claude-sonnet-4-5',
      fallbackModel: 'claude-haiku-4-5',
      autoFallback: true,
      allowReadPortfolio: true,
      allowActions: true,
      anonymizeNames: false
    }
  });
  assert.equal(anthRes.privacyUsedData, false);
  assert.equal(anthRes.actions.length, 1);
  assert.equal(anthRes.actions[0].payload.item.name, 'Sabadell');

  // 5. Flujo completo OpenAI-compatible (OpenRouter / DeepSeek / OpenAI) con calculadora + fallback 429
  let oaiStep = 0;
  mockHandler = async (url, opts) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(opts.headers.Authorization, 'Bearer sk-ds-test');
    const body = JSON.parse(opts.body);
    oaiStep += 1;
    if (oaiStep === 1) {
      return { ok: false, status: 429, json: async () => ({ error: { message: 'Rate limit' } }) };
    }
    if (oaiStep === 2) {
      assert.equal(body.model, 'deepseek-chat');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [{
                id: 'call_1',
                type: 'function',
                function: { name: 'calcular_expresion', arguments: JSON.stringify({ expresion: '(2^(1/3)-1)*100' }) }
              }]
            }
          }]
        })
      };
    }
    const toolMsg = body.messages.find((m) => m.role === 'tool');
    assert.equal(JSON.parse(toolMsg.content).rounded2, 25.99);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { role: 'assistant', content: 'Necesitas una rentabilidad anual del **25,99%**.' } }]
      })
    };
  };
  const dsRes = await MP.aiChat.runAiTurn({
    userText: '¿Rentabilidad para duplicar en 3 años?',
    historyMessages: [],
    state: demoState,
    settings: {
      provider: 'deepseek',
      apiKey: 'sk-ds-test',
      model: 'deepseek-reasoner',
      fallbackModel: 'deepseek-chat',
      autoFallback: true,
      allowReadPortfolio: true,
      allowActions: true,
      anonymizeNames: false
    }
  });
  assert.equal(dsRes.modelUsed, 'deepseek-chat');
  assert.equal(dsRes.privacyUsedData, false);
  assert.equal(dsRes.text.includes('25,99%'), true);
});

test('ai-chat.js v53: detección real de errores de acceso/cuota en chat con enlace oficial por proveedor (todos los proveedores)', () => {
  const { MP } = loadAppModules();

  // 1. Todos los 6 proveedores exponen enlace oficial HTTPS de planes/límites
  const providerIds = ['gemini', 'anthropic', 'openai', 'openrouter', 'deepseek', 'xai'];
  for (const id of providerIds) {
    const meta = MP.aiChat.getProviderMeta(id);
    assert.equal(typeof meta.limitsUrl === 'string' && meta.limitsUrl.startsWith('https://'), true);
    assert.equal(typeof meta.limitsLabel === 'string' && meta.limitsLabel.length > 5, true);
  }

  // 2. Google Gemini 429 con limit: 0 -> aviso de falta de acceso + enlace a Google AI Studio
  const gemZero = MP.aiChat.buildProviderErrorPayload(
    Object.assign(new Error('Quota exceeded for metric: generate_content_free_tier_requests, limit: 0'), { status: 429 }),
    'gemini'
  );
  assert.equal(gemZero.text.includes('No tienes acceso o cuota disponible'), true);
  assert.equal(gemZero.limitsUrl, 'https://aistudio.google.com/rate-limit');
  assert.equal(gemZero.showConfigBtn, true);

  // 3. Anthropic sin crédito (400/402 credit balance) -> enlace a Anthropic Console
  const anthCredit = MP.aiChat.buildProviderErrorPayload(
    Object.assign(new Error('Your credit balance is too low to access the Anthropic API'), { status: 400 }),
    'anthropic'
  );
  assert.equal(anthCredit.text.includes('Anthropic Claude'), true);
  assert.equal(anthCredit.limitsUrl, 'https://console.anthropic.com/settings/limits');
  assert.equal(anthCredit.showConfigBtn, true);

  // 4. OpenAI insufficient_quota -> enlace a OpenAI Platform
  const oaiQuota = MP.aiChat.buildProviderErrorPayload(
    Object.assign(new Error('You exceeded your current quota (insufficient_quota)'), { status: 429 }),
    'openai'
  );
  assert.equal(oaiQuota.text.includes('No tienes acceso o cuota disponible'), true);
  assert.equal(oaiQuota.limitsUrl, 'https://platform.openai.com/settings/organization/limits');
  assert.equal(oaiQuota.showConfigBtn, true);

  // 5. OpenRouter 402 y DeepSeek 402 -> enlaces respectivos
  const orErr = MP.aiChat.buildProviderErrorPayload(Object.assign(new Error('Payment Required'), { status: 402 }), 'openrouter');
  assert.equal(orErr.limitsUrl, 'https://openrouter.ai/settings/credits');
  const dsErr = MP.aiChat.buildProviderErrorPayload(Object.assign(new Error('Insufficient Balance'), { status: 402 }), 'deepseek');
  assert.equal(dsErr.limitsUrl, 'https://platform.deepseek.com/usage');
  const xaiErr = MP.aiChat.buildProviderErrorPayload(Object.assign(new Error('Forbidden'), { status: 403 }), 'xai');
  assert.equal(xaiErr.limitsUrl, 'https://console.x.ai/');

  // 6. Error de red / AbortError -> sin enlaces ni botón innecesario
  const abortErr = MP.aiChat.buildProviderErrorPayload(Object.assign(new Error('Aborted'), { name: 'AbortError' }), 'gemini');
  assert.equal(abortErr.limitsUrl, '');
  assert.equal(abortErr.showConfigBtn, false);
});

test('ai-tools.js y ai-chat.js v54: unión de texto sin cortes, negrita+cursiva, fallback 503 + Reintentar y herramientas de fechas/meta/lote/carpetas/etiquetas', async () => {
  let mockHandler = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const { MP } = loadAppModules({
    fetchImpl: async (url, opts) => mockHandler(url, opts)
  });

  const demoState = MP.demo.createDemoState({ theme: 'dark', autoLogos: true });
  const today = MP.utils.getTodayISO();

  // 1. Unión de fragments Gemini sin partir palabras (ej. "(cu" + "entas)") y fallback automático en 503
  let calls = 0;
  mockHandler = async (url) => {
    calls += 1;
    if (calls === 1) {
      return { ok: false, status: 503, json: async () => ({ error: { message: 'High demand, overloaded' } }) };
    }
    assert.equal(url.includes('gemini-3.5-flash-lite'), true);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{
          content: {
            role: 'model',
            parts: [
              { text: 'Como tienes decenas de activos (cu' },
              { text: 'entas y acciones), todo listo.' }
            ]
          }
        }]
      })
    };
  };
  const joinRes = await MP.aiChat.runAiTurn({
    userText: 'Hola',
    historyMessages: [],
    state: demoState,
    settings: {
      provider: 'gemini',
      apiKey: 'AIzaTest',
      model: 'gemini-4-hydrogen',
      fallbackModel: 'gemini-3.5-flash-lite',
      autoFallback: true,
      allowReadPortfolio: true,
      allowActions: true
    }
  });
  assert.equal(joinRes.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(joinRes.text, 'Como tienes decenas de activos (cuentas y acciones), todo listo.');

  // 2. Negrita con cursiva anidada + anti-XSS
  const formatted = MP.aiChat.formatAiTextToHtml('**guardar un nuevo *snapshot* (foto) general** <script>x</script>');
  assert.equal(formatted.includes('<strong>guardar un nuevo <em>snapshot</em> (foto) general</strong>'), true);
  assert.equal(formatted.includes('<script>'), false);

  // 3. Error 503 expone canRetry: true
  const err503 = MP.aiChat.buildProviderErrorPayload(Object.assign(new Error('High demand'), { status: 503 }), 'gemini');
  assert.equal(err503.canRetry, true);
  assert.equal(err503.showConfigBtn, true);

  // 4. buscar_activos incluye date y soporta filtro actualizadoAntesDe
  const outdated = MP.aiTools.searchPortfolioItems(demoState, { actualizadoAntesDe: today });
  assert.equal(outdated.matchedCount > 0, true);
  assert.equal(outdated.items.every((it) => typeof it.date === 'string' && it.date < today), true);

  // 5. proponer_actualizar_fechas actualiza en bloque todos los desactualizados a hoy
  const datesCall = MP.aiTools.executeToolCall('proponer_actualizar_fechas', { fecha: today }, demoState, { allowActions: true });
  assert.equal(datesCall.proposal.type, 'bulk-dates');
  assert.equal(datesCall.proposal.payload.count, outdated.matchedCount);
  assert.equal(MP.aiTools.applyProposedAction(demoState, datesCall.proposal).ok, true);
  assert.equal(demoState.items.every((it) => it.date === today), true);

  // 6. proponer_actualizar_objetivo cambia meta a 2.000.000 €
  const goalCall = MP.aiTools.executeToolCall('proponer_actualizar_objetivo', { target: 2000000 }, demoState, { allowActions: true });
  assert.equal(goalCall.proposal.type, 'goal');
  assert.equal(MP.aiTools.applyProposedAction(demoState, goalCall.proposal).ok, true);
  assert.equal(demoState.goal.target, 2000000);

  // 7. proponer_actualizar_lote despliega 2 tarjetas update individuales editables
  const batchUpd = MP.aiTools.executeToolCall('proponer_actualizar_lote', {
    cambios: [
      { itemId: 'demo_cta_bbva', updates: { value: 15500 } },
      { itemId: 'demo_cta_revolut', updates: { value: 16500 } }
    ]
  }, demoState, { allowActions: true });
  assert.equal(batchUpd.proposal, null);
  assert.equal(Array.isArray(batchUpd.proposals), true);
  assert.equal(batchUpd.proposals.length, 2);
  assert.equal(batchUpd.proposals.every((p) => p.type === 'update'), true);
  for (const p of batchUpd.proposals) {
    assert.equal(MP.aiTools.applyProposedAction(demoState, p).ok, true);
  }
  assert.equal(demoState.items.find((i) => i.id === 'demo_cta_bbva').value, 15500);
  assert.equal(demoState.items.find((i) => i.id === 'demo_cta_revolut').value, 16500);

  // 8. proponer_personalizar_carpeta y proponer_gestionar_etiqueta
  const folderCall = MP.aiTools.executeToolCall('proponer_personalizar_carpeta', {
    categoria: 'inversiones',
    etiqueta: 'Acciones',
    nombre: 'Bolsa Directa',
    logoQuery: 'IBKR'
  }, demoState, { allowActions: true });
  assert.equal(MP.aiTools.applyProposedAction(demoState, folderCall.proposal).ok, true);
  assert.equal(demoState.groupOverrides['inversiones::acciones'].name, 'Bolsa Directa');
  assert.equal(demoState.groupOverrides['inversiones::acciones'].logoQuery, 'IBKR');

  const tagCreate = MP.aiTools.executeToolCall('proponer_gestionar_etiqueta', {
    accion: 'crear',
    categoria: 'inversiones',
    etiqueta: 'Dividendos'
  }, demoState, { allowActions: true });
  assert.equal(MP.aiTools.applyProposedAction(demoState, tagCreate.proposal).ok, true);
  assert.equal(demoState.customTags.inversiones.includes('Dividendos'), true);

  const tagDelete = MP.aiTools.executeToolCall('proponer_gestionar_etiqueta', {
    accion: 'eliminar',
    categoria: 'inversiones',
    etiqueta: 'Dividendos'
  }, demoState, { allowActions: true });
  assert.equal(MP.aiTools.applyProposedAction(demoState, tagDelete.proposal).ok, true);
  assert.equal(demoState.customTags.inversiones.includes('Dividendos'), false);
});

test('ai-tools.js v55: 100% campos en crear/actualizar (notas, vivienda completa, pasivos, categoría) y rebuildActionFromEditedItem', () => {
  const { MP } = loadAppModules();
  const state = MP.demo.createDemoState({ theme: 'dark', autoLogos: true });

  // 1. Crear cuenta con nota ("Cuenta Ultra 5% interés") y fecha personalizada
  const accCall = MP.aiTools.executeToolCall('proponer_crear_activo', {
    name: 'Sabadell Ultra',
    category: 'cuentas',
    value: 1200,
    notes: 'Cuenta Ultra 5% interés',
    date: '2026-12-01'
  }, state, { allowActions: true });
  assert.equal(accCall.proposal.payload.item.notes, 'Cuenta Ultra 5% interés');
  assert.equal(accCall.proposal.payload.item.date, '2026-12-01');

  // 2. Edición previa de tarjeta create con rebuildActionFromEditedItem
  MP.aiTools.rebuildActionFromEditedItem(state, accCall.proposal, {
    ...accCall.proposal.payload.item,
    value: 1850,
    notes: 'Cuenta Ultra 5,5% TAE'
  });
  assert.equal(accCall.proposal.payload.item.value, 1850);
  assert.equal(accCall.proposal.payload.item.notes, 'Cuenta Ultra 5,5% TAE');
  assert.equal(accCall.proposal.summary.includes('1.850,00'), true);
  assert.equal(MP.aiTools.applyProposedAction(state, accCall.proposal).ok, true);

  // 3. Crear vivienda con TODOS los campos (ubicación, catastro, m², % propiedad, alquiler, gastos, año, nota)
  const vivCall = MP.aiTools.executeToolCall('proponer_crear_activo', {
    name: 'Piso Málaga Centro',
    category: 'vivienda',
    value: 280000,
    originalCost: 220000,
    location: 'Málaga',
    cadastralRef: '29900A012000450001XY',
    areaSqm: 95,
    ownershipPct: 50,
    monthlyRent: 1100,
    annualExpenses: 1400,
    purchaseYear: 2021,
    notes: 'Alquilado larga estancia'
  }, state, { allowActions: true });
  const vivItem = vivCall.proposal.payload.item;
  assert.equal(vivItem.cadastralRef, '29900A012000450001XY');
  assert.equal(vivItem.areaSqm, 95);
  assert.equal(vivItem.ownershipPct, 50);
  assert.equal(vivItem.annualExpenses, 1400);
  assert.equal(vivItem.purchaseYear, 2021);
  assert.equal(vivItem.notes, 'Alquilado larga estancia');
  assert.equal(MP.aiTools.applyProposedAction(state, vivCall.proposal).ok, true);

  // Privacidad intacta: buscar_activos sigue SIN exponer notes ni cadastralRef tras guardarlos
  const foundViv = MP.aiTools.searchPortfolioItems(state, { consulta: 'Málaga' });
  assert.equal(foundViv.matchedCount, 1);
  assert.equal(foundViv.items[0].areaSqm, 95);
  assert.equal(foundViv.items[0].ownershipPct, 50);
  assert.equal(foundViv.items[0].purchaseYear, 2021);
  assert.equal(foundViv.items[0].notes, undefined);
  assert.equal(foundViv.items[0].cadastralRef, undefined);

  // 4. Crear inversión calculando value automáticamente desde shares * unitPrice
  const invCall = MP.aiTools.executeToolCall('proponer_crear_activo', {
    name: 'Apple Inc.',
    category: 'inversiones',
    ticker: 'AAPL',
    shares: 10,
    unitPrice: 210
  }, state, { allowActions: true });
  assert.equal(invCall.proposal.payload.item.value, 2100);

  // 5. Actualizar pasivo con direction, paymentFrequency, originalDebt, dueDate y notes
  const debtUpd = MP.aiTools.executeToolCall('proponer_actualizar_activo', {
    itemId: 'demo_deu_viaje',
    updates: {
      paymentFrequency: 'trimestral',
      originalDebt: 4000,
      dueDate: '2028-01-15',
      notes: 'Renegociado a trimestral'
    }
  }, state, { allowActions: true });
  assert.equal(debtUpd.proposal.diff.paymentFrequency.to, 'trimestral');
  assert.equal(debtUpd.proposal.diff.originalDebt.to, 4000);
  assert.equal(debtUpd.proposal.diff.notes.to, 'Renegociado a trimestral');
  assert.equal(MP.aiTools.applyProposedAction(state, debtUpd.proposal).ok, true);
  const updatedDebt = state.items.find((i) => i.id === 'demo_deu_viaje');
  assert.equal(updatedDebt.paymentFrequency, 'trimestral');
  assert.equal(updatedDebt.notes, 'Renegociado a trimestral');

  // 6. Edición previa de tarjeta update y cambio de categoría
  const moveUpd = MP.aiTools.executeToolCall('proponer_actualizar_activo', {
    itemId: 'demo_oth_btc',
    updates: { category: 'inversiones', notes: 'Movido a bolsa/cripto' }
  }, state, { allowActions: true });
  assert.equal(moveUpd.proposal.diff.category.to, 'Inversiones y Bolsa');
  MP.aiTools.rebuildActionFromEditedItem(state, moveUpd.proposal, {
    ...moveUpd.proposal.payload.nextItem,
    value: 35000
  });
  assert.equal(moveUpd.proposal.diff.value.to, 35000);
  assert.equal(MP.aiTools.applyProposedAction(state, moveUpd.proposal).ok, true);
  assert.equal(state.items.find((i) => i.id === 'demo_oth_btc').category, 'inversiones');
  assert.equal(state.items.find((i) => i.id === 'demo_oth_btc').value, 35000);
});

test('ai-tools.js y ai-chat.js v56: lotes en tarjetas individuales editables, historial con estado de propuestas, desambiguación y búsqueda por marca', async () => {
  let step = 0;
  const { MP } = loadAppModules({
    fetchImpl: async () => {
      step += 1;
      if (step === 1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{
              content: {
                role: 'model',
                parts: [{
                  functionCall: {
                    name: 'proponer_actualizar_lote',
                    args: {
                      cambios: [
                        { itemId: 'demo_cta_bbva', updates: { value: 28000 } },
                        { itemId: 'demo_cta_revolut', updates: { value: 208 } }
                      ]
                    }
                  }
                }]
              }
            }]
          })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              role: 'model',
              parts: [{ text: 'He preparado las dos tarjetas individuales para revisar y aprobar.' }]
            }
          }]
        })
      };
    }
  });

  const state = MP.demo.createDemoState({ theme: 'dark', autoLogos: true });

  // 1. runAiTurn despliega proponer_actualizar_lote en 2 tarjetas update independientes (editables y aprobables juntas)
  const turnRes = await MP.aiChat.runAiTurn({
    userText: 'sube bbva a 28k y baja revolut a 208',
    historyMessages: [],
    state,
    settings: {
      provider: 'gemini',
      apiKey: 'AIzaTest',
      model: 'gemini-3.5-flash-lite',
      fallbackModel: 'gemini-3.5-flash-lite',
      autoFallback: false,
      allowReadPortfolio: true,
      allowActions: true
    }
  });
  assert.equal(turnRes.actions.length, 2);
  assert.equal(turnRes.actions[0].type, 'update');
  assert.equal(turnRes.actions[1].type, 'update');
  assert.equal(turnRes.actions[0].payload.nextItem.value, 28000);
  assert.equal(turnRes.actions[1].payload.nextItem.value, 208);

  // Editar una de las tarjetas del lote antes de aplicarla funciona intacto
  MP.aiTools.rebuildActionFromEditedItem(state, turnRes.actions[1], {
    ...turnRes.actions[1].payload.nextItem,
    value: 2080
  });
  assert.equal(turnRes.actions[1].payload.nextItem.value, 2080);
  for (const act of turnRes.actions) {
    assert.equal(MP.aiTools.applyProposedAction(state, act).ok, true);
  }
  assert.equal(state.items.find((i) => i.id === 'demo_cta_bbva').value, 28000);
  assert.equal(state.items.find((i) => i.id === 'demo_cta_revolut').value, 2080);

  // 2. Memoria de estado de propuestas en el historial sin mutar el texto mostrado en pantalla
  const originalAssistantMsg = {
    role: 'assistant',
    text: 'Aquí tienes las tarjetas solicitadas.',
    actions: [
      { id: 'a1', summary: 'Añadir Bankinter · 3.500,00 €', status: 'confirmed' },
      { id: 'a2', summary: 'Añadir CaixaBank · 900,00 €', status: 'discarded' },
      { id: 'a3', summary: 'Añadir Revolut Ultra · 2.000,00 €', status: 'pending' }
    ]
  };
  const cleanHist = MP.aiChat.getCleanHistoryMessages([
    { role: 'user', text: 'crea 3 cuentas' },
    originalAssistantMsg
  ]);
  assert.equal(cleanHist.length, 2);
  assert.equal(cleanHist[1].text.includes('[Estado de propuestas:'), true);
  assert.equal(cleanHist[1].text.includes('"Añadir Bankinter · 3.500,00 €" → Confirmada'), true);
  assert.equal(cleanHist[1].text.includes('"Añadir CaixaBank · 900,00 €" → Descartada'), true);
  assert.equal(cleanHist[1].text.includes('"Añadir Revolut Ultra · 2.000,00 €" → Pendiente'), true);
  // El mensaje original de la UI permanece intacto
  assert.equal(originalAssistantMsg.text, 'Aquí tienes las tarjetas solicitadas.');

  // 3. Reglas del system prompt: todo en 1 turno, desambiguación obligatoria, contexto financiero y borrado masivo
  const sysPrompt = MP.aiTools.buildSystemInstruction({ allowReadPortfolio: true, allowActions: true });
  assert.equal(sysPrompt.includes('MÚLTIPLES ELEMENTOS EN UN SOLO TURNO'), true);
  assert.equal(sysPrompt.includes('DESAMBIGUACIÓN OBLIGATORIA'), true);
  assert.equal(sysPrompt.includes('CONTEXTO FINANCIERO Y CIFRAS'), true);
  assert.equal(sysPrompt.includes('BORRADOS MASIVOS PROHIBIDOS'), true);

  // 4. buscar_activos solo con consulta "vanguard" devuelve ambos activos (ETF + Fondo indexado)
  const vgSearch = MP.aiTools.searchPortfolioItems(state, { consulta: 'vanguard' });
  assert.equal(vgSearch.matchedCount >= 2, true);
  const vgTags = new Set(vgSearch.items.map((it) => it.tag));
  assert.equal(vgTags.has('ETF'), true);
  assert.equal(vgTags.has('Fondo indexado'), true);
});

test('ai-chat.js y storage.js v57: pastilla de consultas compacta, 2 API keys con orden 1→4 y failover real entre proveedores', async () => {
  const fetchCalls = [];
  let mockHandler = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const { MP } = loadAppModules({
    fetchImpl: async (url, opts) => {
      fetchCalls.push({ url, opts });
      return mockHandler(url, opts);
    }
  });

  // 1. formatAccessedScopesLabel compacta múltiples "1 activo (...)" en un resumen limpio de 1 línea
  assert.equal(MP.aiChat.formatAccessedScopesLabel([]), 'Sin consultar tus datos');
  assert.equal(
    MP.aiChat.formatAccessedScopesLabel(['1 activo (BBVA Cuenta Nómina)']),
    'Consultó: 1 activo (BBVA Cuenta Nómina)'
  );
  assert.equal(
    MP.aiChat.formatAccessedScopesLabel(['1 activo (BBVA)', '1 activo (Revolut)']),
    'Consultó: 2 activos (BBVA, Revolut)'
  );
  assert.equal(
    MP.aiChat.formatAccessedScopesLabel([
      'Cuentas Bancarias',
      '1 activo (BBVA Cuenta Nómina)',
      '1 activo (Santander Cuenta Principal)',
      '1 activo (Sabadell)',
      '1 activo (Caixa)',
      '1 activo (Bankinter)',
      '1 activo (ING)',
      '1 activo (Revolut)'
    ]),
    'Consultó: Cuentas Bancarias · 7 activos'
  );

  // 2. normalizeAiSettings valida dualKeysEnabled, Clave 2 y priorityOrder sin fugar claves en backups
  const normAi = MP.storage.normalizeAiSettings({
    enabled: true,
    provider: 'gemini',
    apiKey: 'AIzaKeyOne',
    model: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.5-flash-lite',
    dualKeysEnabled: true,
    provider2: 'openai',
    apiKey2: 'sk-KeyTwo',
    model2: 'gpt-4.1',
    fallbackModel2: 'gpt-4o-mini',
    priorityOrder: ['k2_primary', 'k1_primary', 'invalid_slot', 'k2_primary']
  });
  assert.equal(normAi.dualKeysEnabled, true);
  assert.equal(normAi.provider2, 'openai');
  assert.equal(normAi.apiKey2, 'sk-KeyTwo');
  assert.deepEqual(
    JSON.parse(JSON.stringify(normAi.priorityOrder)),
    ['k2_primary', 'k1_primary', 'k1_fallback', 'k2_fallback']
  );

  const st = MP.storage.createDefaultState();
  st.settings.ai = normAi;
  const backupJson = JSON.stringify(MP.storage.buildBackupPayload(st));
  assert.equal(backupJson.includes('AIzaKeyOne'), false);
  assert.equal(backupJson.includes('sk-KeyTwo'), false);

  // 3. buildExecutionChain respeta el orden personalizado 1→4 y en modo 1 clave ignora Clave 2
  const customChain = MP.aiChat.buildExecutionChain({
    ...normAi,
    priorityOrder: ['k1_primary', 'k2_primary', 'k2_fallback', 'k1_fallback']
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(customChain.map((c) => `${c.slot}:${c.provider}:${c.model}`))),
    [
      'k1_primary:gemini:gemini-4-hydrogen',
      'k2_primary:openai:gpt-4.1',
      'k2_fallback:openai:gpt-4o-mini',
      'k1_fallback:gemini:gemini-3.5-flash-lite'
    ]
  );

  const singleModeChain = MP.aiChat.buildExecutionChain({
    ...normAi,
    dualKeysEnabled: false
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(singleModeChain.map((c) => c.slot))),
    ['k1_primary', 'k1_fallback']
  );

  // Deduplica ranuras con exactamente mismo proveedor+clave+modelo
  const dedupChain = MP.aiChat.buildExecutionChain({
    ...normAi,
    fallbackModel: 'gemini-4-hydrogen'
  });
  assert.equal(dedupChain.length, 3);

  // 4. Failover real multi-proveedor en runAiTurn: #1 Gemini (429) -> #2 OpenAI (OK)
  const demoState = MP.demo.createDemoState({ theme: 'dark', autoLogos: true });
  let callNum = 0;
  mockHandler = async (url, opts) => {
    callNum += 1;
    if (callNum === 1) {
      assert.equal(url.includes('generativelanguage.googleapis.com'), true);
      assert.equal(opts.headers['x-goog-api-key'], 'AIzaKeyOne');
      return { ok: false, status: 429, json: async () => ({ error: { message: 'Quota exceeded' } }) };
    }
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(opts.headers.Authorization, 'Bearer sk-KeyTwo');
    const body = JSON.parse(opts.body);
    assert.equal(body.model, 'gpt-4.1');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { role: 'assistant', content: 'Respondido por tu respaldo OpenAI.' } }]
      })
    };
  };

  const failoverRes = await MP.aiChat.runAiTurn({
    userText: 'Hola',
    historyMessages: [],
    state: demoState,
    settings: {
      ...normAi,
      priorityOrder: ['k1_primary', 'k2_primary', 'k2_fallback', 'k1_fallback'],
      autoFallback: true
    }
  });
  assert.equal(callNum, 2);
  assert.equal(failoverRes.providerUsed, 'openai');
  assert.equal(failoverRes.modelUsed, 'gpt-4.1');
  assert.equal(failoverRes.slotUsed, 'k2_primary');
  assert.equal(failoverRes.usedFallback, true);
  assert.equal(failoverRes.fallbackLabel, 'Respaldo: OpenAI · gpt-4.1');
  assert.equal(failoverRes.text, 'Respondido por tu respaldo OpenAI.');
});

test('ai-chat.js v58: detección sk-proj, failover ante HTTP 400 de clave Gemini inválida y errores 500/502/504', async () => {
  let mockHandler = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const { MP } = loadAppModules({
    fetchImpl: async (url, opts) => mockHandler(url, opts)
  });

  // 1. sk-proj- siempre detecta OpenAI incluso si el selector estaba en DeepSeek
  assert.equal(MP.aiChat.detectProviderFromKey('sk-proj-123456', 'deepseek'), 'openai');
  assert.equal(MP.aiChat.detectProviderFromKey('sk-deepseek-key', 'deepseek'), 'deepseek');

  const dualSettings = MP.storage.normalizeAiSettings({
    enabled: true,
    provider: 'gemini',
    apiKey: 'AIzaBadGeminiKey',
    model: 'gemini-2.5-flash',
    fallbackModel: 'gemini-2.5-flash-lite',
    dualKeysEnabled: true,
    provider2: 'openai',
    apiKey2: 'sk-proj-GoodOpenAIKey',
    model2: 'gpt-4.1-mini',
    fallbackModel2: 'gpt-4o-mini',
    priorityOrder: ['k1_primary', 'k1_fallback', 'k2_primary', 'k2_fallback'],
    autoFallback: true
  });

  // 2. HTTP 400 "API key not valid" en Clave 1 Gemini salta k1_fallback (misma clave rota) y va directo a Clave 2
  const demoState = MP.demo.createDemoState({ theme: 'dark', autoLogos: true });
  const urlsTried = [];
  mockHandler = async (url) => {
    urlsTried.push(url);
    if (url.includes('generativelanguage.googleapis.com')) {
      return {
        ok: false,
        status: 400,
        json: async () => ({ error: { message: 'API key not valid. Please pass a valid API key.' } })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { role: 'assistant', content: 'Rescate exitoso desde Clave 2.' } }]
      })
    };
  };

  const res400 = await MP.aiChat.runAiTurn({
    userText: 'Hola',
    historyMessages: [],
    state: demoState,
    settings: dualSettings
  });
  assert.equal(urlsTried.length, 2); // No desperdició llamada en k1_fallback
  assert.equal(urlsTried[0].includes('gemini-2.5-flash'), true);
  assert.equal(urlsTried[1], 'https://api.openai.com/v1/chat/completions');
  assert.equal(res400.providerUsed, 'openai');
  assert.equal(res400.slotUsed, 'k2_primary');
  assert.equal(res400.usedFallback, true);

  // 3. Error transitorio de servidor HTTP 502 en #1 salta a #2
  let attempt502 = 0;
  mockHandler = async () => {
    attempt502 += 1;
    if (attempt502 === 1) {
      return { ok: false, status: 502, json: async () => ({ error: { message: 'Bad Gateway' } }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Respondido por opción 2 tras 502.' }] } }]
      })
    };
  };
  const res502 = await MP.aiChat.runAiTurn({
    userText: 'Prueba 502',
    historyMessages: [],
    state: demoState,
    settings: dualSettings
  });
  assert.equal(attempt502, 2);
  assert.equal(res502.slotUsed, 'k1_fallback');
  assert.equal(res502.usedFallback, true);

  // 4. Con autoFallback desactivado, buildExecutionChain solo conserva prioridad #1
  const singleOnly = MP.aiChat.buildExecutionChain({ ...dualSettings, autoFallback: false });
  assert.equal(singleOnly.length, 1);
  assert.equal(singleOnly[0].slot, 'k1_primary');
});

test('utils.js, logos.js y charts.js v59: límites de palabra, logos por categoría, curvas Bezier acotadas y scroll táctil no bloqueante', () => {
  const { MP, MockElement } = loadAppModules();

  // 1. matchesCustomTag exige límites de palabra para cualquier longitud
  assert.equal(MP.utils.detectItemTag('Cartera Indexada', 'otros', ['Arte']), 'Colección');
  assert.equal(MP.utils.detectItemTag('Galería Arte Moderno', 'otros', ['Arte']), 'Arte');
  assert.equal(MP.utils.detectItemTag('Impago cliente', 'pasivos', ['Pago']), 'Deuda');
  assert.equal(MP.utils.detectItemTag('Pago alquiler', 'pasivos', ['Pago']), 'Pago');

  // 2. logos.js respeta categoría: sin falsos positivos cripto/tech en vivienda/pasivos/cuentas, manteniendo bancos en pasivos
  MP.logos.setExternalEnabled(true);
  const aptSol = MP.logos.resolveLogoSpec({ name: 'Apartamento Costa del Sol', category: 'vivienda' }, { autoLogos: true });
  assert.equal(aptSol.imgUrl, null);
  const loanAda = MP.logos.resolveLogoSpec({ name: 'Préstamo Ada', category: 'pasivos' }, { autoLogos: true });
  assert.equal(loanAda.imgUrl, null);
  const accMeta = MP.logos.resolveLogoSpec({ name: 'Cuenta Meta Ahorro', category: 'cuentas' }, { autoLogos: true });
  assert.equal(accMeta.imgUrl, null);
  const mortBbva = MP.logos.resolveLogoSpec({ name: 'Hipoteca BBVA', category: 'pasivos' }, { autoLogos: true });
  assert.equal(mortBbva.imgUrl.includes('bbva.es'), true);
  const invSol = MP.logos.resolveLogoSpec({ name: 'Solana', category: 'inversiones' }, { autoLogos: true });
  assert.equal(invSol.imgUrl.includes('sol@2x.png'), true);
  const invMeta = MP.logos.resolveLogoSpec({ name: 'Meta Platforms', category: 'inversiones' }, { autoLogos: true });
  assert.equal(invMeta.imgUrl.includes('meta.com'), true);

  // 3. charts.js acota los puntos de control Catmull-Rom dentro de [padTop, height - padBottom] ante saltos bruscos
  const container = new MockElement('div');
  const listenerEvents = [];
  container.querySelector = (sel) => {
    if (sel === '.chart-svg') {
      return { addEventListener: (ev, _fn, opts) => listenerEvents.push({ ev, opts }) };
    }
    if (sel === '.chart-tooltip') {
      return { classList: { add() {}, remove() {} }, textContent: '' };
    }
    return null;
  };
  MP.charts.renderEvolutionChart(container, [
    { label: '01 Ene', fullLabel: '01/01/2026', value: 100 },
    { label: '02 Ene', fullLabel: '02/01/2026', value: 100 },
    { label: '03 Ene', fullLabel: '03/01/2026', value: 100000 },
    { label: '04 Ene', fullLabel: '04/01/2026', value: 100 }
  ], { isLarge: false });

  const pathMatch = container.innerHTML.match(/<path d="([^"]+)" fill="none"/);
  assert.equal(Boolean(pathMatch), true);
  const nums = Array.from(pathMatch[1].matchAll(/-?\d+(?:\.\d+)?/g)).map((m) => Number(m[0]));
  const yCoords = nums.filter((_n, idx) => idx % 2 === 1);
  assert.equal(yCoords.length > 4, true);
  assert.equal(yCoords.every((y) => y >= 22 && y <= 116), true);
  assert.equal(listenerEvents.some((l) => l.ev === 'touchstart'), false);
  assert.equal(listenerEvents.some((l) => l.ev === 'pointerdown'), true);
});

test('storage.js v59: saveStateAsync abortado marca lastSaveError="aborted" y waitForPendingSaves espera la cola', async () => {
  const { MP } = loadAppModules();
  const st = MP.storage.createDefaultState();

  const aborted = await MP.storage.saveStateAsync(st, null, { shouldAbort: () => true });
  assert.equal(aborted, false);
  assert.equal(MP.storage.getLastSaveError(), 'aborted');

  const ok = await MP.storage.saveStateAsync(st, null);
  assert.equal(ok, true);
  assert.equal(MP.storage.getLastSaveError(), null);
  await MP.storage.waitForPendingSaves();
});

test('ai-tools.js y ai-store.js v59: fórmulas anidadas, carpetas pasivos, etiquetas en uso, sync inversiones, anonimización y ai-store', async () => {
  const { MP } = loadAppModules();
  const state = MP.demo.createDemoState({ theme: 'dark', autoLogos: true });

  // 1. evaluateMathExpression soporta fórmulas financieras anidadas (cuota hipoteca francesa)
  const mortgage = MP.aiTools.evaluateMathExpression('round(((1 + 0.035/12)^360 * (0.035/12)) / ((1 + 0.035/12)^360 - 1) * 168000, 2)');
  assert.equal(mortgage.ok, true);
  assert.equal(mortgage.result, 754.4);

  // 2. proponer_personalizar_carpeta en pasivos incluye ::pagar / ::cobrar y pide desambiguación si hay ambas
  const hipFolder = MP.aiTools.executeToolCall('proponer_personalizar_carpeta', {
    categoria: 'pasivos',
    etiqueta: 'Hipoteca',
    nombre: 'Hipotecas Casa'
  }, state, { allowActions: true });
  assert.equal(hipFolder.response.ok, true);
  assert.equal(hipFolder.proposal.payload.groupKey, 'pasivos::hipoteca::pagar');
  assert.equal(MP.aiTools.applyProposedAction(state, hipFolder.proposal).ok, true);
  assert.equal(state.groupOverrides['pasivos::hipoteca::pagar'].name, 'Hipotecas Casa');

  state.items.push(
    MP.storage.normalizeItem({ id: 'p_cobrar_1', name: 'Préstamo a Luis', category: 'pasivos', direction: 'cobrar', tag: 'Préstamo', value: 500 }),
    MP.storage.normalizeItem({ id: 'p_pagar_1', name: 'Préstamo Banco', category: 'pasivos', direction: 'pagar', tag: 'Préstamo', value: 1500 })
  );
  const ambigFolder = MP.aiTools.executeToolCall('proponer_personalizar_carpeta', {
    categoria: 'pasivos',
    etiqueta: 'Préstamo',
    nombre: 'Mis Préstamos'
  }, state, { allowActions: true });
  assert.equal(ambigFolder.response.ok, false);
  assert.equal(ambigFolder.response.error.includes('direccion'), true);

  const explicitFolder = MP.aiTools.executeToolCall('proponer_personalizar_carpeta', {
    categoria: 'pasivos',
    etiqueta: 'Préstamo',
    direccion: 'cobrar',
    nombre: 'Dinero Prestado'
  }, state, { allowActions: true });
  assert.equal(explicitFolder.response.ok, true);
  assert.equal(explicitFolder.proposal.payload.groupKey, 'pasivos::prestamo::cobrar');

  // 3. No permite eliminar etiquetas personalizadas que tienen ítems vinculados
  state.customTags.inversiones.push('Dividendos');
  state.items.push(MP.storage.normalizeItem({ id: 'div_1', name: 'Iberdrola', category: 'inversiones', tag: 'Dividendos', value: 2000 }));
  const delLinkedTag = MP.aiTools.executeToolCall('proponer_gestionar_etiqueta', {
    accion: 'eliminar',
    categoria: 'inversiones',
    etiqueta: 'Dividendos'
  }, state, { allowActions: true });
  assert.equal(delLinkedTag.response.ok, false);
  assert.equal(delLinkedTag.response.error.includes('vinculado'), true);
  const directDelRes = MP.aiTools.applyProposedAction(state, {
    type: 'tag',
    payload: { accion: 'eliminar', category: 'inversiones', tag: 'Dividendos' }
  });
  assert.equal(directDelRes.ok, false);

  // 4. Sincronización shares/unitPrice/value en inversiones, limpieza de "" en interestRate/annualExpenses y limpieza de tag al cambiar categoría
  state.items.push(MP.storage.normalizeItem({
    id: 'inv_sync',
    name: 'Microsoft',
    category: 'inversiones',
    tag: 'Acciones',
    value: 2000,
    shares: 5,
    unitPrice: 400
  }));
  const syncShares = MP.aiTools.executeToolCall('proponer_actualizar_activo', {
    itemId: 'inv_sync',
    updates: { shares: 10 }
  }, state, { allowActions: true });
  assert.equal(syncShares.proposal.payload.nextItem.value, 4000);

  const syncVal = MP.aiTools.executeToolCall('proponer_actualizar_activo', {
    itemId: 'inv_sync',
    updates: { value: 2500 }
  }, state, { allowActions: true });
  assert.equal(syncVal.proposal.payload.nextItem.unitPrice, 500);

  const syncZero = MP.aiTools.executeToolCall('proponer_actualizar_activo', {
    itemId: 'inv_sync',
    updates: { value: 0 }
  }, state, { allowActions: true });
  assert.equal(syncZero.proposal.payload.nextItem.unitPrice, undefined);

  const createEmptyOpt = MP.aiTools.executeToolCall('proponer_crear_activo', {
    name: 'Piso Prueba',
    category: 'vivienda',
    value: 150000,
    annualExpenses: ''
  }, state, { allowActions: true });
  assert.equal(createEmptyOpt.proposal.payload.item.annualExpenses, undefined);

  state.items.push(MP.storage.normalizeItem({
    id: 'deu_rate_test',
    name: 'Hipoteca Test',
    category: 'pasivos',
    direction: 'pagar',
    value: 100000,
    interestRate: 3.25
  }));
  const clearRate = MP.aiTools.executeToolCall('proponer_actualizar_activo', {
    itemId: 'deu_rate_test',
    updates: { interestRate: '' }
  }, state, { allowActions: true });
  assert.equal(clearRate.response.ok, true);
  assert.equal(clearRate.proposal.payload.nextItem.interestRate, undefined);

  const catMove = MP.aiTools.executeToolCall('proponer_actualizar_activo', {
    itemId: 'inv_sync',
    updates: { category: 'cuentas' }
  }, state, { allowActions: true });
  assert.equal(catMove.proposal.payload.nextItem.tag, undefined);

  // 5. anonymizeNames=true en readSummaryTotals y en respuestas de herramientas de propuesta
  state.goal.title = 'Retiro en Marbella 2035';
  const anonSummary = MP.aiTools.readSummaryTotals(state, { anonymizeNames: true });
  assert.equal(anonSummary.goal.title, 'Objetivo de Patrimonio');
  assert.equal(Object.keys(anonSummary.groupOverrides || {}).length, 0);
  assert.equal(Object.keys(anonSummary.customTags || {}).length, 0);

  const anonUpd = MP.aiTools.executeToolCall('proponer_actualizar_activo', {
    itemId: 'demo_cta_bbva',
    updates: { value: 19000 }
  }, state, { allowActions: true, anonymizeNames: true });
  assert.equal(anonUpd.response.ok, true);
  assert.equal(anonUpd.response.summary.includes('BBVA'), false);
  assert.equal(anonUpd.proposal.summary.includes('BBVA'), true);

  // 6. ai-store.js conserva hasta 25 acciones y descarta mensajes con isError: true
  const manyActions = Array.from({ length: 20 }, (_, i) => ({
    id: `act_${i}`,
    type: 'update',
    summary: `Cambio ${i}`,
    status: 'pending',
    payload: { itemId: `id_${i}`, nextItem: { id: `id_${i}`, name: `A${i}`, category: 'cuentas', value: i + 1 } }
  }));
  const encConv = await MP.aiStore.encryptRecordPayload({
    id: 'chat_v59',
    title: 'Lote grande',
    messages: [
      { role: 'user', text: 'Actualiza 20 activos' },
      { role: 'assistant', text: 'Error temporal', isError: true },
      { role: 'assistant', text: 'Listo', actions: manyActions }
    ]
  }, null).catch(() => null);
  assert.equal(encConv, null);
  await MP.auth.setupPin('246810');
  const vKey = MP.auth.getVaultKey();
  const encConvOk = await MP.aiStore.encryptRecordPayload({
    id: 'chat_v59',
    title: 'Lote grande',
    messages: [
      { role: 'user', text: 'Actualiza 20 activos' },
      { role: 'assistant', text: 'Error temporal', isError: true },
      { role: 'assistant', text: 'Listo', actions: manyActions }
    ]
  }, vKey);
  const decConvOk = await MP.aiStore.decryptRecordPayload(encConvOk, vKey);
  assert.equal(decConvOk.messages.length, 2);
  assert.equal(decConvOk.messages[1].actions.length, 20);
});

test('ai-chat.js v59: timeout failover, alternancia historial, pickDefaultModels Gemini, JSON malformado, OpenRouter reasoning y última ronda sin tools', async () => {
  let mockHandler = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const { MP } = loadAppModules({
    fetchImpl: async (url, opts) => mockHandler(url, opts)
  });

  // 1. pickDefaultModels de Gemini nunca devuelve primary === fallback cuando hay otros modelos
  const gemPick1 = MP.aiChat.pickDefaultModels('gemini', [
    { id: 'gemini-2.5-flash-lite' },
    { id: 'gemini-2.5-flash' },
    { id: 'gemini-2.5-pro' }
  ]);
  assert.equal(gemPick1.primary, 'gemini-2.5-flash-lite');
  assert.notEqual(gemPick1.fallback, gemPick1.primary);

  const gemPick0 = MP.aiChat.pickDefaultModels('gemini', [
    { id: 'gemini-2.5-flash' },
    { id: 'gemini-2.5-pro' }
  ]);
  assert.equal(gemPick0.primary, 'gemini-2.5-flash');
  assert.equal(gemPick0.fallback, 'gemini-2.5-pro');

  // 2. getCleanHistoryMessages: limpia isError, asegura primer mensaje user, fusiona consecutivos y anonimiza acciones
  const dirtyHistory = [];
  for (let i = 0; i < 10; i++) {
    dirtyHistory.push({ role: 'user', text: `Pregunta ${i}` });
    dirtyHistory.push({ role: 'assistant', text: `Respuesta ${i}` });
  }
  dirtyHistory.push({ role: 'user', text: 'Pregunta con fallo' });
  dirtyHistory.push({ role: 'assistant', text: 'Error 503', isError: true });
  dirtyHistory.push({ role: 'user', text: 'Reintento' });
  dirtyHistory.push({
    role: 'assistant',
    text: 'Hecho',
    actions: [{ id: 'a1', summary: 'Actualizar BBVA Nómina', status: 'confirmed' }]
  });

  const cleanAnon = MP.aiChat.getCleanHistoryMessages(dirtyHistory, { anonymizeNames: true });
  assert.equal(cleanAnon[0].role, 'user');
  for (let i = 1; i < cleanAnon.length; i++) {
    assert.notEqual(cleanAnon[i].role, cleanAnon[i - 1].role);
  }
  const lastAssistant = cleanAnon[cleanAnon.length - 1];
  assert.equal(lastAssistant.role, 'assistant');
  assert.equal(lastAssistant.text.includes('BBVA'), false);
  assert.equal(lastAssistant.text.includes('1 Confirmada'), true);

  // 3. OpenRouter reasoning (openai/o3) usa max_completion_tokens=4096 y JSON malformado en tool_calls no ejecuta {}
  const demoState = MP.demo.createDemoState({ theme: 'dark', autoLogos: true });
  const sentBodies = [];
  let oaiStep = 0;
  mockHandler = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    sentBodies.push(body);
    oaiStep += 1;
    if (oaiStep === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [{
                id: 'bad_json_call',
                type: 'function',
                function: { name: 'proponer_crear_activo', arguments: '{malformed_json' }
              }]
            }
          }]
        })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { role: 'assistant', content: 'Corregido tras JSON inválido.' } }]
      })
    };
  };

  const orRes = await MP.aiChat.runAiTurn({
    userText: 'Crea una cuenta',
    historyMessages: [],
    state: demoState,
    settings: {
      provider: 'openrouter',
      apiKey: 'sk-or-test',
      model: 'openai/o3',
      fallbackModel: 'openai/gpt-5-mini',
      autoFallback: false,
      allowReadPortfolio: true,
      allowActions: true
    }
  });
  assert.equal(sentBodies[0].max_completion_tokens, 4096);
  assert.equal(sentBodies[0].max_tokens, undefined);
  const badToolReply = sentBodies[1].messages.find((m) => m.role === 'tool' && m.tool_call_id === 'bad_json_call');
  assert.equal(JSON.parse(badToolReply.content).ok, false);
  assert.equal(JSON.parse(badToolReply.content).error.includes('JSON'), true);
  assert.equal(orRes.actions.length, 0);

  // 4. En la última ronda (MAX_TOOL_ROUNDS) se conservan tools y se deshabilita tool_choice='none' para evitar HTTP 400
  const roundsBodies = [];
  mockHandler = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    roundsBodies.push(body);
    if (body.tools && body.tool_choice !== 'none') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [{
                id: `tc_${roundsBodies.length}`,
                type: 'function',
                function: { name: 'calcular_expresion', arguments: JSON.stringify({ expresion: '1+1' }) }
              }]
            }
          }]
        })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { role: 'assistant', content: 'Respuesta final sintetizada sin tools.' } }]
      })
    };
  };
  const maxRoundRes = await MP.aiChat.runAiTurn({
    userText: 'Calcula varias cosas',
    historyMessages: [],
    state: demoState,
    settings: {
      provider: 'openai',
      apiKey: 'sk-proj-test',
      model: 'gpt-4.1',
      fallbackModel: 'gpt-4o-mini',
      autoFallback: false,
      allowReadPortfolio: true,
      allowActions: true
    }
  });
  assert.equal(roundsBodies.length, 6);
  assert.equal(Boolean(roundsBodies[4].tools), true);
  assert.equal(roundsBodies[4].tool_choice, 'auto');
  assert.equal(Boolean(roundsBodies[5].tools), true);
  assert.equal(roundsBodies[5].tool_choice, 'none');
  assert.equal(maxRoundRes.text, 'Respuesta final sintetizada sin tools.');

  // 5. TimeoutError activa failover y genera mensaje amigable reintentable
  const timeoutPayload = MP.aiChat.buildProviderErrorPayload(
    Object.assign(new Error('Tiempo de espera agotado'), { name: 'TimeoutError', isTimeout: true }),
    'gemini'
  );
  assert.equal(timeoutPayload.canRetry, true);
  assert.equal(timeoutPayload.text.includes('demasiado'), true);

  let timeoutCalls = 0;
  mockHandler = async () => {
    timeoutCalls += 1;
    if (timeoutCalls === 1) {
      throw Object.assign(new Error('Tiempo agotado'), { name: 'TimeoutError', isTimeout: true });
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Respaldo tras timeout.' }] } }]
      })
    };
  };
  const timeoutRes = await MP.aiChat.runAiTurn({
    userText: 'Hola',
    historyMessages: [],
    state: demoState,
    settings: {
      provider: 'gemini',
      apiKey: 'AIzaTest',
      model: 'gemini-2.5-flash',
      fallbackModel: 'gemini-2.5-flash-lite',
      autoFallback: true,
      allowReadPortfolio: true,
      allowActions: true
    }
  });
  assert.equal(timeoutCalls, 2);
  assert.equal(timeoutRes.usedFallback, true);
  assert.equal(timeoutRes.text, 'Respaldo tras timeout.');
});

test('index.html, css/styles.css, manifest.json y sw.js v59: z-index modal-confirm, cache-busting v59 y fallback navegación ante 500', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
  const manifestJson = fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8');
  const swCode = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

  // 1. #modal-confirm está después de #modal-ai-history en DOM y tiene z-index superior
  assert.equal(indexHtml.indexOf('id="modal-confirm"') > indexHtml.indexOf('id="modal-ai-history"'), true);
  assert.equal(/#modal-confirm\s*\{[^}]*z-index:\s*95/m.test(stylesCss), true);

  // 2. Versionado consistente en sw.js, index.html y manifest.json (sin versiones mezcladas)
  const cacheMatch = swCode.match(/mipatrimonio-v2-cache-(v\d+)/);
  assert.equal(Boolean(cacheMatch), true);
  const currentVer = cacheMatch[1];
  const allHtmlVers = Array.from(indexHtml.matchAll(/\?v=(\d+)/g)).map((m) => `v${m[1]}`);
  const allManifestVers = Array.from(manifestJson.matchAll(/\?v=(\d+)/g)).map((m) => `v${m[1]}`);
  const allSwVers = Array.from(swCode.matchAll(/\?v=(\d+)/g)).map((m) => `v${m[1]}`);
  assert.equal(allHtmlVers.length > 0 && allHtmlVers.every((v) => v === currentVer), true);
  assert.equal(allManifestVers.length > 0 && allManifestVers.every((v) => v === currentVer), true);
  assert.equal(allSwVers.length > 0 && allSwVers.every((v) => v === currentVer), true);

  // 3. sw.js hace fallback a caché en navegación cuando la red devuelve HTTP 500
  const listeners = new Map();
  const cachedIndex = { status: 200, body: '<html>CACHED</html>' };
  const swSandbox = {
    URL,
    Set,
    AbortController,
    setTimeout,
    clearTimeout,
    Response: class MockResponse {
      constructor(body, init = {}) {
        this.body = body;
        this.status = init.status || 200;
      }
    },
    caches: {
      match: async (req) => (req === './index.html' ? cachedIndex : null),
      open: async () => ({ put: async () => {}, addAll: async () => {} }),
      keys: async () => []
    },
    fetch: async () => ({
      status: 500,
      type: 'basic',
      redirected: false,
      headers: { get: () => 'text/html' },
      clone() { return this; }
    }),
    location: { origin: 'https://example.test', href: 'https://example.test/sw.js' },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
    addEventListener: (ev, fn) => listeners.set(ev, fn)
  };
  swSandbox.self = swSandbox;
  vm.runInNewContext(swCode, swSandbox, { filename: 'sw.js' });

  let respondedPromise = null;
  const fetchHandler = listeners.get('fetch');
  fetchHandler({
    request: { method: 'GET', mode: 'navigate', url: 'https://example.test/index.html' },
    respondWith: (p) => { respondedPromise = p; },
    waitUntil: () => {}
  });
  const res = await respondedPromise;
  assert.equal(res, cachedIndex);
});

test('subscriptions.js, storage.js, logos.js y demo.js v60: prorrateo en céntimos, vigencias 1-24 meses, bonos, calendario anual, logos y backups', () => {
  const { MP, localStorage } = loadAppModules();
  const S = MP.subscriptions;

  // 1. Caso exacto de 200 € en enero durante 6 meses (bono manual y recurrente automático)
  const gymBono = MP.storage.normalizeSubscription({
    id: 'sub_gym',
    name: 'Gimnasio Basic-Fit',
    amount: 200,
    intervalMonths: 6,
    startMonth: '2026-01',
    autoRenew: false,
    category: 'salud'
  });

  // Enero: se paga 200 €, cubre Ene -> Jun (mes 1 de 6), prorrateo 33,33 €/mes, anual exacto 400 €
  const janSt = S.getSubscriptionStatusInMonth(gymBono, '2026-01');
  assert.equal(janSt.isPaymentMonth, true);
  assert.equal(janSt.isCovered, true);
  assert.equal(janSt.isExpired, false);
  assert.equal(janSt.cycleStart, '2026-01');
  assert.equal(janSt.cycleEnd, '2026-06');
  assert.equal(janSt.monthInCycle, 1);
  assert.equal(janSt.monthlyEquivalent, 33.33);
  assert.equal(janSt.annualEquivalent, 400);

  // Marzo: no se cobra, pero sigue cubierto (mes 3 de 6 = 50%)
  const marSt = S.getSubscriptionStatusInMonth(gymBono, '2026-03');
  assert.equal(marSt.isPaymentMonth, false);
  assert.equal(marSt.isCovered, true);
  assert.equal(marSt.monthInCycle, 3);
  assert.equal(marSt.progressPct, 50);

  // Junio: último mes cubierto
  const junSt = S.getSubscriptionStatusInMonth(gymBono, '2026-06');
  assert.equal(junSt.isCovered, true);
  assert.equal(junSt.isLastMonth, true);
  assert.equal(junSt.monthInCycle, 6);

  // Julio (bono sin autorrenovación): vencido y no cubierto
  const julBonoSt = S.getSubscriptionStatusInMonth(gymBono, '2026-07');
  assert.equal(julBonoSt.isPaymentMonth, false);
  assert.equal(julBonoSt.isCovered, false);
  assert.equal(julBonoSt.isExpired, true);

  // Mismo pago en modo recurrente automático: en Julio arranca ciclo Jul -> Dic con nuevo cobro de 200 €
  const gymAuto = { ...gymBono, autoRenew: true };
  const julAutoSt = S.getSubscriptionStatusInMonth(gymAuto, '2026-07');
  assert.equal(julAutoSt.isPaymentMonth, true);
  assert.equal(julAutoSt.isCovered, true);
  assert.equal(julAutoSt.cycleStart, '2026-07');
  assert.equal(julAutoSt.cycleEnd, '2026-12');
  assert.equal(julAutoSt.monthInCycle, 1);

  // 2. Periodicidad arbitraria (5 meses y 24 meses) cruzando cambio de año sin fallos de días 28/29/30/31
  const gym5m = MP.storage.normalizeSubscription({
    id: 'sub_5m',
    name: 'Bono 5 meses',
    amount: 150,
    intervalMonths: 5,
    startMonth: '2026-10',
    autoRenew: true,
    category: 'salud'
  });
  const feb27 = S.getSubscriptionStatusInMonth(gym5m, '2027-02');
  assert.equal(feb27.isCovered, true);
  assert.equal(feb27.isLastMonth, true);
  assert.equal(feb27.cycleStart, '2026-10');
  assert.equal(feb27.cycleEnd, '2027-02');
  assert.equal(feb27.nextPaymentMonth, '2027-03');
  assert.equal(S.getSubscriptionStatusInMonth(gym5m, '2027-03').isPaymentMonth, true);

  // Clamping de intervalMonths a [1..24] y fecha inválida en normalizeSubscription
  assert.equal(MP.storage.normalizeSubscription({ name: 'X', amount: 50, intervalMonths: 48 }).intervalMonths, 24);
  assert.equal(MP.storage.normalizeSubscription({ name: 'X', amount: -10, intervalMonths: 0 }).amount, 0);
  assert.equal(MP.storage.normalizeSubscription({ name: 'X', amount: 10, intervalMonths: 0 }).intervalMonths, 1);

  // 3. Resumen, desglose mensual, pausadas y calendario anual 12 meses
  const subs = [
    MP.storage.normalizeSubscription({ id: 's1', name: 'Netflix', amount: 13.99, intervalMonths: 1, startMonth: '2026-01', category: 'streaming' }),
    gymBono,
    MP.storage.normalizeSubscription({ id: 's3', name: 'DAZN', amount: 29.99, intervalMonths: 1, startMonth: '2026-01', category: 'streaming', paused: true })
  ];

  const sumMar = S.computeSubscriptionsSummary(subs, '2026-03');
  assert.equal(sumMar.activeCount, 2);
  assert.equal(sumMar.pausedCount, 1);
  assert.equal(sumMar.monthlyTotal, 47.32); // 13.99 + 33.33
  assert.equal(sumMar.annualTotal, 567.88); // 167.88 + 400.00
  assert.equal(sumMar.currentMonthCashflow, 13.99); // En marzo solo se cobra Netflix
  assert.equal(Object.values(sumMar.pctRounded).reduce((a, b) => a + b, 0), 100);

  // En julio, gymBono ya venció y sale del run-rate mensual activo
  const sumJul = S.computeSubscriptionsSummary(subs, '2026-07');
  assert.equal(sumJul.activeCount, 1);
  assert.equal(sumJul.expiredCount, 1);
  assert.equal(sumJul.monthlyTotal, 13.99);

  // Desglose de Enero vs Marzo
  const bdJan = S.getMonthBreakdown(subs, '2026-01');
  assert.equal(bdJan.paymentsDue.length, 2);
  assert.equal(bdJan.coveredFromEarlier.length, 0);
  assert.equal(bdJan.totalDue, 213.99);

  const bdMar = S.getMonthBreakdown(subs, '2026-03');
  assert.equal(bdMar.paymentsDue.length, 1);
  assert.equal(bdMar.coveredFromEarlier.length, 1);
  assert.equal(bdMar.coveredFromEarlier[0].sub.id, 'sub_gym');
  assert.equal(bdMar.totalDue, 13.99);
  assert.equal(bdMar.totalProrated, 47.32);

  // Calendario anual 2026
  const cal2026 = S.buildYearCalendarData(subs, 2026);
  assert.equal(cal2026.length, 12);
  assert.equal(cal2026[0].totalDue, 213.99); // Enero pico 100%
  assert.equal(cal2026[0].intensityPct, 100);
  assert.equal(cal2026[0].multiMonthPayments.length, 1);
  assert.equal(cal2026[2].totalDue, 13.99); // Marzo
  assert.equal(cal2026[2].coveredMultiMonth.length, 1);

  // 4. Logos de suscripciones y kill-switch
  MP.logos.setExternalEnabled(true);
  assert.equal(MP.logos.resolveSubscriptionLogoSpec({ name: 'ChatGPT Plus', category: 'software' }, { autoLogos: true }).imgUrl.includes('openai.com'), true);
  assert.equal(MP.logos.resolveSubscriptionLogoSpec({ name: 'HBO Max', category: 'streaming' }, { autoLogos: true }).imgUrl.includes('max.com'), true);
  assert.equal(MP.logos.resolveSubscriptionLogoSpec({ name: 'Gimnasio Basic-Fit', category: 'salud' }, { autoLogos: true }).imgUrl.includes('basic-fit.com'), true);
  assert.equal(MP.logos.resolveSubscriptionLogoSpec({ name: 'Seguro Coche Mapfre', category: 'seguros' }, { autoLogos: true }).imgUrl.includes('mapfre.es'), true);
  assert.equal(MP.logos.resolveSubscriptionLogoSpec({ name: 'Gimnasio del barrio', category: 'salud' }, { autoLogos: true }).imgUrl, null);
  assert.equal(MP.logos.resolveSubscriptionLogoSpec({ name: 'ChatGPT Plus', category: 'software' }, { autoLogos: false }).imgUrl, null);

  // 5. Backups JSON con suscripciones y retrocompatibilidad sin suscripciones
  const st = MP.storage.createDefaultState();
  st.items = [MP.storage.normalizeItem({ id: 'a1', name: 'BBVA', category: 'cuentas', value: 5000 })];
  st.subscriptions = subs;
  const backupStr = JSON.stringify(MP.storage.buildBackupPayload(st));
  const restored = MP.storage.parseBackupJson(backupStr, null);
  assert.equal(restored.ok, true);
  assert.equal(restored.subscriptionsCount, 3);
  assert.equal(restored.state.subscriptions.find((s) => s.id === 'sub_gym').intervalMonths, 6);
  // Balance neto intacto (suscripciones NO contaminan patrimonio)
  assert.equal(MP.storage.computeSummary(restored.state).totalNet, 5000);

  const legacyBackup = MP.storage.parseBackupJson(JSON.stringify({ version: '2.0', items: [], snapshots: [] }), null);
  assert.equal(legacyBackup.ok, true);
  assert.equal(legacyBackup.subscriptionsCount, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(legacyBackup.state.subscriptions)), []);

  // 6. Modo Demo trae suscripciones variadas sin tocar localStorage
  const demoState = MP.demo.createDemoState({ theme: 'dark', autoLogos: true });
  assert.equal(demoState.subscriptions.length >= 8, true);
  assert.equal(demoState.subscriptions.some((s) => s.intervalMonths === 6 && s.autoRenew === false), true);
  assert.equal(demoState.subscriptions.some((s) => s.paused === true), true);
  assert.equal(localStorage.length, 0);

  // 7. DOM de index.html tiene pestaña fija Suscripciones, aria-label en nav y modal #modal-subscription antes de #modal-confirm
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
  assert.equal(indexHtml.includes('data-nav="suscripciones" aria-label="Suscripciones"'), true);
  assert.equal(indexHtml.includes('data-nav="ia" aria-label="IA"'), true);
  assert.equal(indexHtml.includes('data-view="suscripciones"'), true);
  assert.equal(indexHtml.indexOf('id="modal-subscription"') > 0, true);
  assert.equal(indexHtml.indexOf('id="modal-confirm"') > indexHtml.indexOf('id="modal-subscription"'), true);
  assert.equal(/\.nav-pill-btn\.is-active\s+span\s*\{[^}]*opacity:\s*1/m.test(stylesCss), true);
});

test('ai-tools.js, ai-chat.js, ai-store.js y subscriptions.js v63: integración completa IA con Suscripciones (lectura, propuestas, edición, privacidad y lotes)', async () => {
  let mockHandler = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const { MP } = loadAppModules({
    fetchImpl: async (url, opts) => mockHandler(url, opts)
  });

  // 1. Declaraciones respetan permisos allowReadPortfolio / allowActions en los 3 formatos (Gemini, Anthropic, OpenAI)
  const readOnlyDecls = MP.aiTools.getToolDeclarations({ allowReadPortfolio: true, allowActions: false });
  assert.equal(readOnlyDecls.some((d) => d.name === 'consultar_suscripciones'), true);
  assert.equal(readOnlyDecls.some((d) => d.name === 'proponer_crear_suscripcion'), false);

  const actOnlyAnth = MP.aiTools.getAnthropicTools({ allowReadPortfolio: false, allowActions: true });
  assert.equal(actOnlyAnth.some((d) => d.name === 'consultar_suscripciones'), false);
  assert.equal(actOnlyAnth.some((d) => d.name === 'proponer_crear_suscripcion'), true);
  assert.equal(actOnlyAnth.some((d) => d.name === 'proponer_actualizar_suscripcion'), true);
  assert.equal(actOnlyAnth.some((d) => d.name === 'proponer_eliminar_suscripcion'), true);

  const fullOai = MP.aiTools.getOpenAiTools({ allowReadPortfolio: true, allowActions: true });
  assert.equal(fullOai.some((d) => d.function.name === 'consultar_suscripciones'), true);

  // 2. Crear suscripciones sin leer datos (accessedScope: null) + auto-categoría + sin alterar Balance Neto
  const st = MP.storage.createDefaultState();
  st.items = [MP.storage.normalizeItem({ id: 'cta_1', name: 'BBVA', category: 'cuentas', value: 10000 })];

  const createGym = MP.aiTools.executeToolCall('proponer_crear_suscripcion', {
    name: 'Gimnasio Basic-Fit',
    amount: 200,
    intervalMonths: 6,
    startMonth: '2026-01',
    autoRenew: false,
    notes: 'Bono privado 6m'
  }, st, { allowReadPortfolio: true, allowActions: true });
  assert.equal(createGym.accessedScope, null);
  assert.equal(createGym.response.ok, true);
  assert.equal(createGym.proposal.type, 'sub-create');
  assert.equal(createGym.proposal.payload.subscription.category, 'salud');
  assert.equal(createGym.proposal.payload.subscription.autoRenew, false);

  // Edición previa de tarjeta sub-create con rebuildActionFromEditedSubscription
  MP.aiTools.rebuildActionFromEditedSubscription(st, createGym.proposal, {
    ...createGym.proposal.payload.subscription,
    amount: 210
  });
  assert.equal(createGym.proposal.payload.subscription.amount, 210);
  assert.equal(createGym.proposal.summary.includes('210,00'), true);

  assert.equal(MP.aiTools.applyProposedAction(st, createGym.proposal).ok, true);
  assert.equal(st.subscriptions.length, 1);
  assert.equal(MP.storage.computeSummary(st).totalNet, 10000);

  const createNf = MP.aiTools.executeToolCall('proponer_crear_suscripcion', {
    name: 'Netflix',
    amount: 13.99,
    startMonth: '2026-01'
  }, st, { allowReadPortfolio: true, allowActions: true });
  assert.equal(createNf.proposal.payload.subscription.category, 'streaming');
  assert.equal(MP.aiTools.applyProposedAction(st, createNf.proposal).ok, true);

  // 3. consultar_suscripciones: desglose por mes (Enero vs Marzo), sin exponer notes y con anonymizeNames
  const readJan = MP.aiTools.executeToolCall('consultar_suscripciones', { mes: '2026-01' }, st, { allowReadPortfolio: true, anonymizeNames: false });
  assert.equal(readJan.response.ok, true);
  assert.equal(readJan.accessedScope.includes('Suscripciones'), true);
  assert.equal(readJan.response.monthBreakdown.totalDue, 223.99);
  assert.equal(readJan.response.subscriptions.every((s) => s.notes === undefined), true);

  const readMarAnon = MP.aiTools.executeToolCall('consultar_suscripciones', { mes: '2026-03' }, st, { allowReadPortfolio: true, anonymizeNames: true });
  assert.equal(readMarAnon.response.monthBreakdown.paymentsDue.length, 1);
  assert.equal(readMarAnon.response.monthBreakdown.coveredFromEarlier.length, 1);
  assert.equal(JSON.stringify(readMarAnon.response).includes('Basic-Fit'), false);
  assert.equal(JSON.stringify(readMarAnon.response).includes('Netflix'), false);

  // 4. Actualizar (pausar / cambiar precio / renovar) + desambiguación + anonymizeNames + eliminar
  const pauseNf = MP.aiTools.executeToolCall('proponer_actualizar_suscripcion', {
    nameMatch: 'Netflix',
    updates: { paused: true, amount: 15.99 }
  }, st, { allowActions: true, anonymizeNames: true });
  assert.equal(pauseNf.response.ok, true);
  assert.equal(pauseNf.response.summary.includes('Netflix'), false);
  assert.equal(pauseNf.proposal.type, 'sub-update');
  assert.equal(pauseNf.proposal.diff.paused.to, true);
  assert.equal(pauseNf.proposal.diff.amount.to, 15.99);

  MP.aiTools.rebuildActionFromEditedSubscription(st, pauseNf.proposal, {
    ...pauseNf.proposal.payload.nextSub,
    amount: 17.99
  });
  assert.equal(pauseNf.proposal.diff.amount.to, 17.99);
  assert.equal(MP.aiTools.applyProposedAction(st, pauseNf.proposal).ok, true);
  const nfAfter = st.subscriptions.find((s) => s.name === 'Netflix');
  assert.equal(nfAfter.paused, true);
  assert.equal(nfAfter.amount, 17.99);

  // Desambiguación cuando hay 2 suscripciones con nombre similar
  st.subscriptions.push(MP.storage.normalizeSubscription({ id: 'nf2', name: 'Netflix Extra', amount: 5.99, startMonth: '2026-01', category: 'streaming' }));
  const ambigSub = MP.aiTools.executeToolCall('proponer_actualizar_suscripcion', {
    nameMatch: 'netflix',
    updates: { paused: false }
  }, st, { allowActions: true });
  // 'netflix' coincide exacto con 'Netflix'; probemos con un término parcial que matchee ambos
  assert.equal(ambigSub.response.ok, true);
  const ambigPartial = MP.aiTools.executeToolCall('proponer_actualizar_suscripcion', {
    nameMatch: 'netfl',
    updates: { paused: false }
  }, st, { allowActions: true });
  assert.equal(ambigPartial.response.ok, false);
  assert.equal(ambigPartial.response.error.includes('2 suscripciones coincidentes'), true);

  // Eliminar suscripción
  const delSub = MP.aiTools.executeToolCall('proponer_eliminar_suscripcion', {
    subId: 'nf2'
  }, st, { allowActions: true });
  assert.equal(delSub.proposal.type, 'sub-delete');
  assert.equal(MP.aiTools.applyProposedAction(st, delSub.proposal).ok, true);
  assert.equal(st.subscriptions.some((s) => s.id === 'nf2'), false);

  // 5. Turno end-to-end en ai-chat.js creando 2 suscripciones juntas en el mismo turno (cero lectura)
  let step = 0;
  mockHandler = async () => {
    step += 1;
    if (step === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              role: 'model',
              parts: [
                { functionCall: { name: 'proponer_crear_suscripcion', args: { name: 'Spotify', amount: 11.99 } } },
                { functionCall: { name: 'proponer_crear_suscripcion', args: { name: 'Seguro Coche', amount: 480, intervalMonths: 12, startMonth: '2026-05' } } }
              ]
            }
          }]
        })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{
          content: {
            role: 'model',
            parts: [{ text: 'He preparado las dos tarjetas de suscripción para confirmar.' }]
          }
        }]
      })
    };
  };

  const turn = await MP.aiChat.runAiTurn({
    userText: 'Apúntame Spotify 11,99 €/mes y el seguro del coche 480 € al año en mayo',
    historyMessages: [],
    state: st,
    settings: {
      provider: 'gemini',
      apiKey: 'AIzaTest',
      model: 'gemini-2.5-flash',
      fallbackModel: 'gemini-2.5-flash-lite',
      autoFallback: false,
      allowReadPortfolio: true,
      allowActions: true
    }
  });
  assert.equal(turn.privacyUsedData, false);
  assert.equal(turn.actions.length, 2);
  assert.equal(turn.actions[0].type, 'sub-create');
  assert.equal(turn.actions[1].type, 'sub-create');
  assert.equal(turn.actions[1].payload.subscription.category, 'seguros');

  // 6. formatAccessedScopesLabel compacta múltiples suscripciones y ai-store cifra tarjetas sub-*
  assert.equal(
    MP.aiChat.formatAccessedScopesLabel(['1 suscripción (Netflix)', '1 suscripción (Spotify)', '1 suscripción (DAZN)']),
    'Consultó: 3 suscripciones'
  );
  await MP.auth.setupPin('246810');
  const vKey = MP.auth.getVaultKey();
  const encChat = await MP.aiStore.encryptRecordPayload({
    id: 'chat_subs',
    title: 'Suscripciones',
    messages: [{ role: 'assistant', text: 'Tarjetas listas', actions: turn.actions }]
  }, vKey);
  const decChat = await MP.aiStore.decryptRecordPayload(encChat, vKey);
  assert.equal(decChat.messages[0].actions.length, 2);
  assert.equal(decChat.messages[0].actions[0].type, 'sub-create');
});

test('v69 auditoría: lock-ui TDZ y WebAuthn, parches IA sin sobrescritura, ronda final Anthropic/Gemini, validaciones y Suscripciones (pastCycles, próximas y 24 meses)', async () => {
  // 1. lock-ui.js: setDraftPinLength sin ReferenceError (TDZ) y ocultar Volver a Face ID sin soporte WebAuthn
  const lockDom = new Map();
  const makeLockEl = (id) => {
    const cls = new Set();
    const listeners = {};
    const el = {
      id,
      textContent: '',
      className: '',
      dataset: {},
      children: [],
      _innerHTML: '',
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
        contains: (c) => cls.has(c)
      },
      set innerHTML(v) { this._innerHTML = String(v); this.children = []; },
      get innerHTML() { return this._innerHTML; },
      appendChild(node) {
        if (node && node._isFrag) this.children.push(...node.children);
        else this.children.push(node);
        return node;
      },
      setAttribute() {},
      addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
      click() { (listeners.click || []).forEach((fn) => fn()); }
    };
    lockDom.set(id, el);
    return el;
  };
  [
    'lock-gate', 'lock-view-faceid', 'lock-view-pin', 'lock-view-bio-offer',
    'lock-pin-title', 'lock-pin-subtitle', 'lock-pin-dots', 'lock-pin-length-wrap',
    'lock-pin-length-hint', 'btn-switch-to-faceid', 'btn-lock-cancel', 'btn-unlock-faceid',
    'btn-switch-to-pin', 'btn-lock-backspace', 'btn-offer-enable-faceid', 'btn-offer-skip-faceid',
    'lock-bio-offer-title', 'lock-bio-offer-desc', 'lock-faceid-status'
  ].forEach(makeLockEl);
  const lenBtns = [4, 5, 6, 7, 8].map((n) => {
    const b = makeLockEl(`len-${n}`);
    b.dataset.pinLen = String(n);
    return b;
  });

  const lockStorage = createMockLocalStorage();
  const docClassSet = new Set();
  const lockSandbox = {
    window: null,
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    Date,
    JSON,
    RegExp,
    Uint8Array,
    TextEncoder,
    TextDecoder,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (b) => Buffer.from(b, 'base64').toString('binary'),
    crypto: webcrypto,
    localStorage: lockStorage,
    location: { origin: 'http://insecure.local' },
    navigator: { onLine: true },
    isSecureContext: false,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    document: {
      documentElement: {
        classList: {
          add: (c) => docClassSet.add(c),
          remove: (c) => docClassSet.delete(c),
          contains: (c) => docClassSet.has(c)
        }
      },
      getElementById: (id) => lockDom.get(id) || null,
      createElement: (tag) => makeLockEl(`tmp-${tag}`),
      createDocumentFragment: () => ({ _isFrag: true, children: [], appendChild(n) { this.children.push(n); } }),
      querySelectorAll: (sel) => {
        if (sel === '[data-pin-len]') return lenBtns;
        if (sel === '#lock-pin-dots .lock-dot') return lockDom.get('lock-pin-dots').children;
        return [];
      }
    }
  };
  lockSandbox.window = lockSandbox;
  const lockCtx = vm.createContext(lockSandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/auth.js'), 'utf8'), lockCtx, { filename: 'js/auth.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/lock-ui.js'), 'utf8'), lockCtx, { filename: 'js/lock-ui.js' });
  const lockMP = lockSandbox.MiPatrimonio;
  lockMP.lockUI.init({
    onUnlocked: () => {},
    onClosedWhileHydrated: () => {},
    encryptCurrentState: async () => true,
    decryptAndDisableLock: async () => true,
    setPrivacyCurtain: () => {},
    showToast: () => {},
    checkPendingSwReload: () => {}
  });
  lockMP.lockUI.bindEvents();
  lockMP.lockUI.openLockPinMode('setup-first');
  assert.equal(lockDom.get('lock-pin-dots').children.length, 6);
  // Al pulsar longitud 8 no debe lanzar ReferenceError y debe renderizar 8 puntos y actualizar subtítulo
  assert.doesNotThrow(() => lenBtns[4].click());
  assert.equal(lockDom.get('lock-pin-dots').children.length, 8);
  assert.equal(lockDom.get('lock-pin-subtitle').textContent.includes('8 dígitos'), true);
  assert.doesNotThrow(() => lenBtns[0].click());
  assert.equal(lockDom.get('lock-pin-dots').children.length, 4);
  assert.equal(lockDom.get('lock-pin-subtitle').textContent.includes('4 dígitos'), true);

  // Sin soporte WebAuthn (contexto inseguro), aunque existan claves bio en storage, no mostrar "Volver a Face ID"
  lockStorage.setItem(lockMP.auth.LOCK_ENABLED_KEY, '1');
  lockStorage.setItem(lockMP.auth.DEK_PIN_KEY, '{"v":1}');
  lockStorage.setItem(lockMP.auth.BIO_CRED_KEY, 'cred123');
  lockStorage.setItem(lockMP.auth.DEK_BIO_KEY, '{"v":1}');
  lockMP.lockUI.openLockPinMode('unlock');
  assert.equal(lockDom.get('btn-switch-to-faceid').classList.contains('hidden'), true);

  // 2. ai-tools.js: parches en vivo sin pérdida de datos, matchedTotal con signo, validaciones de cotas y value=0
  let mockHandler = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const { MP } = loadAppModules({
    fetchImpl: async (url, opts) => mockHandler(url, opts)
  });

  const st = MP.storage.createDefaultState();
  st.items = [
    MP.storage.normalizeItem({ id: 'bbva_cta', name: 'BBVA Cuenta', category: 'cuentas', value: 14200, date: '2026-01-10' }),
    MP.storage.normalizeItem({ id: 'bbva_hip', name: 'Hipoteca BBVA', category: 'pasivos', direction: 'pagar', value: 168000, interestRate: 2.6, date: '2026-01-10' }),
    MP.storage.normalizeItem({ id: 'inv_nq', name: 'Invesco Nasdaq 100', category: 'inversiones', value: 34800, date: '2026-01-10' }),
    MP.storage.normalizeItem({ id: 'viv_1', name: 'Piso Madrid', category: 'vivienda', value: 300000, ownershipPct: 100, purchaseYear: 2020, date: '2026-01-10' })
  ];
  st.subscriptions = [
    MP.storage.normalizeSubscription({ id: 'sub_nf', name: 'Netflix', amount: 13.99, intervalMonths: 1, startMonth: '2026-01', category: 'streaming' })
  ];

  // 2a. Dos propuestas sobre el mismo activo no se sobrescriben entre sí, y una edición manual intermedia se conserva
  const propVal = MP.aiTools.executeToolCall('proponer_actualizar_activo', { itemId: 'bbva_cta', updates: { value: 15000 } }, st, { allowActions: true });
  const propNote = MP.aiTools.executeToolCall('proponer_actualizar_activo', { itemId: 'bbva_cta', updates: { notes: 'Cuenta nómina' } }, st, { allowActions: true });
  assert.equal(propVal.response.ok, true);
  assert.equal(propNote.response.ok, true);
  assert.equal(MP.aiTools.applyProposedAction(st, propVal.proposal).ok, true);
  assert.equal(MP.aiTools.applyProposedAction(st, propNote.proposal).ok, true);
  const bbvaAfter = st.items.find((i) => i.id === 'bbva_cta');
  assert.equal(bbvaAfter.value, 15000);
  assert.equal(bbvaAfter.notes, 'Cuenta nómina');

  // Edición manual previa a confirmar una tarjeta pendiente de nota
  const propNote2 = MP.aiTools.executeToolCall('proponer_actualizar_activo', { itemId: 'bbva_cta', updates: { notes: 'Principal' } }, st, { allowActions: true });
  st.items[0] = { ...st.items[0], value: 16500 }; // edición manual en Resumen
  assert.equal(MP.aiTools.applyProposedAction(st, propNote2.proposal).ok, true);
  assert.equal(st.items[0].value, 16500);
  assert.equal(st.items[0].notes, 'Principal');

  // Lo mismo en suscripciones (dos sub-update en el mismo turno)
  const subPropAmt = MP.aiTools.executeToolCall('proponer_actualizar_suscripcion', { subId: 'sub_nf', updates: { amount: 17.99 } }, st, { allowActions: true });
  const subPropPause = MP.aiTools.executeToolCall('proponer_actualizar_suscripcion', { subId: 'sub_nf', updates: { paused: true } }, st, { allowActions: true });
  assert.equal(MP.aiTools.applyProposedAction(st, subPropAmt.proposal).ok, true);
  assert.equal(MP.aiTools.applyProposedAction(st, subPropPause.proposal).ok, true);
  assert.equal(st.subscriptions[0].amount, 17.99);
  assert.equal(st.subscriptions[0].paused, true);

  // 2b. searchPortfolioItems resta deudas a pagar en matchedTotal y desglosa activos/pasivos
  const bbvaSearch = MP.aiTools.searchPortfolioItems(st, { consulta: 'BBVA' });
  assert.equal(bbvaSearch.matchedAssetsTotal, 16500);
  assert.equal(bbvaSearch.matchedLiabilitiesTotal, 168000);
  assert.equal(bbvaSearch.matchedTotal, -151500);

  // 2c. Validación de cotas superiores, unitPrice sin shares y sin cambios reales (sin cambio fantasma de fecha)
  assert.equal(MP.aiTools.executeToolCall('proponer_actualizar_activo', { itemId: 'bbva_hip', updates: { interestRate: 150 } }, st, { allowActions: true }).response.ok, false);
  assert.equal(MP.aiTools.executeToolCall('proponer_actualizar_activo', { itemId: 'viv_1', updates: { ownershipPct: 120 } }, st, { allowActions: true }).response.ok, false);
  assert.equal(MP.aiTools.executeToolCall('proponer_actualizar_activo', { itemId: 'viv_1', updates: { purchaseYear: 2200 } }, st, { allowActions: true }).response.ok, false);
  assert.equal(MP.aiTools.executeToolCall('proponer_actualizar_activo', { itemId: 'inv_nq', updates: { unitPrice: 120 } }, st, { allowActions: true }).response.ok, false);
  assert.equal(MP.aiTools.executeToolCall('proponer_actualizar_activo', { itemId: 'inv_nq', updates: { value: 34800 } }, st, { allowActions: true }).response.ok, false);

  // 2d. proponer_crear_activo permite importe 0 €
  const zeroAcc = MP.aiTools.executeToolCall('proponer_crear_activo', { name: 'MyInvestor Vacía', category: 'cuentas', value: 0 }, st, { allowActions: true });
  assert.equal(zeroAcc.response.ok, true);
  assert.equal(zeroAcc.proposal.payload.item.value, 0);

  // 3. ai-chat.js: ronda final (MAX_TOOL_ROUNDS) conserva tools y desactiva llamadas en Anthropic y Gemini
  const anthBodies = [];
  mockHandler = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    anthBodies.push(body);
    if (body.tools && body.tool_choice?.type !== 'none') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          content: [{ type: 'tool_use', id: `tu_${anthBodies.length}`, name: 'calcular_expresion', input: { expresion: '2+2' } }]
        })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ content: [{ type: 'text', text: 'Síntesis Anthropic OK' }] })
    };
  };
  const anthRes = await MP.aiChat.runAiTurn({
    userText: 'Calcula',
    historyMessages: [],
    state: st,
    settings: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-sonnet-4-20250514', autoFallback: false, allowReadPortfolio: true, allowActions: true }
  });
  assert.equal(anthBodies.length, 6);
  assert.equal(Array.isArray(anthBodies[5].tools) && anthBodies[5].tools.length > 0, true);
  assert.deepEqual(anthBodies[5].tool_choice, { type: 'none' });
  assert.equal(anthRes.text, 'Síntesis Anthropic OK');

  const gemBodies = [];
  mockHandler = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    gemBodies.push(body);
    if (body.tools && body.toolConfig?.functionCallingConfig?.mode !== 'NONE') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'calcular_expresion', args: { expresion: '3+3' } } }] } }]
        })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ candidates: [{ content: { role: 'model', parts: [{ text: 'Síntesis Gemini OK' }] } }] })
    };
  };
  const gemRes = await MP.aiChat.runAiTurn({
    userText: 'Calcula',
    historyMessages: [],
    state: st,
    settings: { provider: 'gemini', apiKey: 'AIzaTest', model: 'gemini-2.5-flash', autoFallback: false, allowReadPortfolio: true, allowActions: true }
  });
  assert.equal(gemBodies.length, 6);
  assert.equal(Array.isArray(gemBodies[5].tools) && gemBodies[5].tools.length > 0, true);
  assert.equal(gemBodies[5].toolConfig?.functionCallingConfig?.mode, 'NONE');
  assert.equal(gemRes.text, 'Síntesis Gemini OK');

  // 4. Suscripciones: pastCycles en renovación manual, futuras (isBeforeStart) excluidas del mes actual y chip 24 meses
  const S = MP.subscriptions;
  const gymRenewed = MP.storage.normalizeSubscription({
    id: 'gym_1',
    name: 'Gimnasio Basic-Fit',
    amount: 200,
    intervalMonths: 6,
    startMonth: '2026-05',
    autoRenew: false,
    category: 'salud',
    pastCycles: [{ startMonth: '2025-11', intervalMonths: 6, amount: 200 }]
  });
  // Abril 2026 sigue cubierto gracias a pastCycles (mes 6 de 6, ya renovado para Mayo 2026)
  const aprSt = S.getSubscriptionStatusInMonth(gymRenewed, '2026-04');
  assert.equal(aprSt.isCovered, true);
  assert.equal(aprSt.isFromPastCycle, true);
  assert.equal(aprSt.isLastMonth, true);
  assert.equal(aprSt.monthInCycle, 6);
  assert.equal(aprSt.nextPaymentMonth, '2026-05');
  // Mayo 2026 arranca el nuevo ciclo
  const maySt = S.getSubscriptionStatusInMonth(gymRenewed, '2026-05');
  assert.equal(maySt.isPaymentMonth, true);
  assert.equal(maySt.isFromPastCycle, false);
  assert.equal(maySt.cycleStart, '2026-05');
  assert.equal(maySt.cycleEnd, '2026-10');

  // Suscripción futura (startMonth posterior al mes consultado) NO suma en monthlyTotal y se cuenta en upcomingCount
  const futureSub = MP.storage.normalizeSubscription({
    id: 'fut_1',
    name: 'Seguro Futuro',
    amount: 480,
    intervalMonths: 12,
    startMonth: '2027-01',
    autoRenew: true,
    category: 'seguros'
  });
  const sumApr = S.computeSubscriptionsSummary([gymRenewed, futureSub], '2026-04');
  assert.equal(sumApr.activeCount, 1);
  assert.equal(sumApr.upcomingCount, 1);
  assert.equal(sumApr.monthlyTotal, 33.33);
  assert.equal(S.getMonthBreakdown([gymRenewed, futureSub], '2026-04').totalProrated, 33.33);

  // Backup conserva pastCycles
  const bState = MP.storage.createDefaultState();
  bState.subscriptions = [gymRenewed];
  const parsedB = MP.storage.parseBackupJson(JSON.stringify(MP.storage.buildBackupPayload(bState)), null);
  assert.equal(parsedB.ok, true);
  assert.equal(parsedB.state.subscriptions[0].pastCycles.length, 1);
  assert.equal(parsedB.state.subscriptions[0].pastCycles[0].startMonth, '2025-11');

  // HTML: chips de periodicidad tienen 1, 3, 6, 12 y 24 meses (sin 5 meses) y bloque Próximas
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(indexHtml.includes('data-sub-interval="5"'), false);
  assert.equal(indexHtml.includes('data-sub-interval="24">24 meses</button>'), true);
  assert.equal(indexHtml.includes('id="sub-all-upcoming-block"'), true);
  assert.equal(indexHtml.includes('id="sub-all-upcoming-list"'), true);

  // 5. Prueba DOM de subscriptions.js: renovar desde mes futuro en Demo + readStartMonthValue nativo vacío + bloque Próximas
  const subDom = new Map();
  const makeSubEl = (id, tag = 'div') => {
    const cls = new Set();
    const listeners = {};
    const el = {
      id,
      tagName: tag.toUpperCase(),
      value: '',
      checked: false,
      disabled: false,
      textContent: '',
      className: '',
      style: {},
      dataset: {},
      children: [],
      _innerHTML: '',
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
        contains: (c) => cls.has(c)
      },
      set innerHTML(v) { this._innerHTML = String(v); this.children = []; },
      get innerHTML() { return this._innerHTML; },
      appendChild(n) {
        if (n && n._isFrag) this.children.push(...n.children);
        else this.children.push(n);
        return n;
      },
      setAttribute() {},
      blur() {},
      focus() {},
      querySelector(sel) {
        if (sel === '.row-icon-slot') return { replaceWith() {} };
        return null;
      },
      addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
      dispatch(ev, evtObj = {}) {
        (listeners[ev] || []).forEach((fn) => fn(evtObj));
      }
    };
    if (id) subDom.set(id, el);
    return el;
  };
  [
    'sub-hero-amount', 'sub-hero-annual', 'sub-hero-month-cashflow-label', 'sub-hero-month-cashflow',
    'sub-empty-state', 'sub-content-wrap', 'sub-calendar-year-title', 'btn-sub-year-prev', 'btn-sub-year-next',
    'btn-sub-today', 'sub-calendar-grid', 'sub-distribution-card', 'sub-legend-list', 'sub-dist-annual-pill',
    'sub-bar-streaming', 'sub-bar-software', 'sub-bar-salud', 'sub-bar-hogar', 'sub-bar-seguros', 'sub-bar-otros',
    'sub-month-header-title', 'sub-month-header-totals', 'sub-month-payments-block', 'sub-month-payments-list',
    'sub-month-payments-total', 'sub-month-covered-block', 'sub-month-covered-list', 'sub-month-empty',
    'sub-all-upcoming-block', 'sub-all-upcoming-list', 'sub-all-expired-block', 'sub-all-expired-list',
    'sub-all-paused-block', 'sub-all-paused-list', 'modal-subscription', 'sub-modal-title', 'btn-save-sub',
    'sub-id', 'sub-name', 'sub-amount', 'sub-interval', 'sub-start-month-label', 'sub-start-month-native',
    'sub-start-month-fallback', 'sub-start-month-select', 'sub-start-year-select', 'sub-category',
    'sub-auto-renew', 'sub-auto-renew-desc', 'sub-paused', 'sub-notes', 'sub-notes-counter',
    'sub-quick-catalog-wrap', 'sub-quick-chips', 'sub-paused-wrap', 'sub-delete-wrap', 'sub-renew-wrap',
    'sub-resume-wrap', 'sub-draft-actions-wrap', 'sub-live-metrics', 'sub-metric-monthly', 'sub-metric-annual',
    'sub-metric-validity-wrap', 'sub-metric-validity', 'sub-metric-validity-label', 'sub-logo-preview',
    'form-subscription', 'btn-sub-empty-add', 'btn-sub-draft-save-only', 'btn-sub-draft-save-apply',
    'btn-delete-sub', 'btn-renew-sub', 'btn-resume-sub'
  ].forEach((id) => makeSubEl(id));

  const subSandbox = {
    window: null,
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    Date,
    JSON,
    RegExp,
    Intl,
    localStorage: createMockLocalStorage(),
    navigator: { onLine: true },
    setTimeout,
    clearTimeout,
    document: {
      documentElement: { classList: { contains: () => false, add() {}, remove() {} } },
      getElementById: (id) => subDom.get(id) || null,
      createElement: (tag) => {
        const el = makeSubEl('', tag);
        if (tag === 'input') {
          let val = '';
          Object.defineProperty(el, 'value', {
            get: () => val,
            set: (v) => { val = (el.type === 'month' && v === 'not-a-month') ? '' : String(v ?? ''); }
          });
        }
        return el;
      },
      createDocumentFragment: () => ({ _isFrag: true, children: [], appendChild(n) { this.children.push(n); } }),
      querySelectorAll: () => []
    }
  };
  subSandbox.window = subSandbox;
  const subCtx = vm.createContext(subSandbox);
  for (const rel of ['js/utils.js', 'js/logos.js', 'js/storage.js', 'js/subscriptions.js', 'js/demo.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), subCtx, { filename: rel });
  }
  const subMP = subSandbox.MiPatrimonio;
  const subState = subMP.demo.createDemoState({ theme: 'dark', autoLogos: false });
  subState.subscriptions.push(subMP.storage.normalizeSubscription({
    id: 'sub_future_test',
    name: 'Dominio 2029',
    amount: 24,
    intervalMonths: 24,
    startMonth: '2029-06',
    autoRenew: true,
    category: 'software'
  }));
  const subToasts = [];
  subMP.subscriptions.init({
    getState: () => subState,
    persistState: async () => true,
    renderAll: () => subMP.subscriptions.renderView(),
    openModal: (id) => subDom.get(id)?.classList.add('is-open'),
    closeModal: (id) => {
      subDom.get(id)?.classList.remove('is-open');
      if (id === 'modal-subscription') subMP.subscriptions.cleanup();
    },
    openConfirm: () => {},
    showToast: (msg, type) => subToasts.push({ msg, type }),
    checkPendingSwReload: () => {},
    toggleDiscreetMode: () => {}
  });
  subMP.subscriptions.bindEvents();
  subMP.subscriptions.renderView();

  // Bloque Próximas visible con la suscripción de 2029
  assert.equal(subDom.get('sub-all-upcoming-block').classList.contains('hidden'), false);
  assert.equal(subDom.get('sub-all-upcoming-list').children.length, 1);

  // Renovar Gimnasio Basic-Fit desde su último mes futuro (+3 meses): debe pasar a start+6 (no al mes actual) y conservar pastCycles
  const gymBefore = subState.subscriptions.find((s) => s.id === 'demo_sub_gym');
  const expectedNextStart = subMP.subscriptions.fromMonthIndex(subMP.subscriptions.toMonthIndex(gymBefore.startMonth) + 6);
  const gymLastMonth = subMP.subscriptions.fromMonthIndex(subMP.subscriptions.toMonthIndex(gymBefore.startMonth) + 5);
  subDom.get('sub-calendar-grid').dispatch('click', {
    target: { closest: (sel) => (sel === '[data-sub-month]' ? { dataset: { subMonth: gymLastMonth } } : null) }
  });
  subDom.get('sub-content-wrap').dispatch('click', {
    stopPropagation() {},
    target: { closest: (sel) => (sel === '[data-sub-renew]' ? { dataset: { subRenew: 'demo_sub_gym' } } : null) }
  });
  await new Promise((r) => setTimeout(r, 10));
  const gymAfter = subState.subscriptions.find((s) => s.id === 'demo_sub_gym');
  assert.equal(gymAfter.startMonth, expectedNextStart);
  assert.equal(gymAfter.pastCycles.length, 1);
  assert.equal(gymAfter.pastCycles[0].startMonth, gymBefore.startMonth);
  assert.equal(subMP.subscriptions.getSubscriptionStatusInMonth(gymAfter, subMP.subscriptions.getCurrentYearMonth()).isCovered, true);

  // Vaciar el input nativo month debe rechazar el guardado en lugar de leer el <select> fallback oculto
  subMP.subscriptions.openModal(null);
  subDom.get('sub-name').value = 'Prueba Vacía';
  subDom.get('sub-amount').value = '10';
  subDom.get('sub-interval').value = '1';
  subDom.get('sub-start-month-native').value = '';
  const countBefore = subState.subscriptions.length;
  subDom.get('btn-save-sub').dispatch('click');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(subState.subscriptions.length, countBefore);
  assert.equal(subToasts.some((t) => t.type === 'error' && t.msg.includes('mes y año')), true);
});

test('v71 auditoría: failover red multi-proveedor, renovar/reactivar en modal con cambios, parches shares/unitPrice, pastCycles IA, buscador carpetas, ai-store y limpieza groupOverrides', async () => {
  // 1. Failover ante caída de red (status === 0 / Failed to fetch) salta k1_fallback y usa Proveedor 2, mientras TimeoutError sigue usando k1_fallback
  const urlsTried = [];
  let mockHandler = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const { MP } = loadAppModules({
    fetchImpl: async (url, opts) => {
      urlsTried.push(url);
      return mockHandler(url, opts);
    }
  });

  const dualSettings = MP.storage.normalizeAiSettings({
    enabled: true,
    provider: 'openai',
    apiKey: 'sk-proj-OpenAiKey1',
    model: 'gpt-4.1',
    fallbackModel: 'gpt-4o-mini',
    dualKeysEnabled: true,
    provider2: 'gemini',
    apiKey2: 'AIzaGeminiKey2',
    model2: 'gemini-2.5-flash',
    fallbackModel2: 'gemini-2.5-flash-lite',
    priorityOrder: ['k1_primary', 'k1_fallback', 'k2_primary', 'k2_fallback'],
    autoFallback: true
  });
  const demoState = MP.demo.createDemoState({ theme: 'dark', autoLogos: false });

  mockHandler = async (url) => {
    if (url.includes('api.openai.com')) {
      throw new TypeError('Failed to fetch');
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Respaldo Gemini tras caída de red en OpenAI.' }] } }]
      })
    };
  };

  const netFailoverRes = await MP.aiChat.runAiTurn({
    userText: 'Hola',
    historyMessages: [],
    state: demoState,
    settings: dualSettings
  });
  assert.equal(urlsTried.length, 2);
  assert.equal(urlsTried[0].includes('api.openai.com'), true);
  assert.equal(urlsTried[1].includes('generativelanguage.googleapis.com'), true);
  assert.equal(netFailoverRes.providerUsed, 'gemini');
  assert.equal(netFailoverRes.slotUsed, 'k2_primary');
  assert.equal(netFailoverRes.usedFallback, true);

  // TimeoutError en k1_primary SÍ mantiene el salto a k1_fallback (modelo más rápido de la misma clave)
  urlsTried.length = 0;
  let timeoutStep = 0;
  mockHandler = async () => {
    timeoutStep += 1;
    if (timeoutStep === 1) {
      throw Object.assign(new Error('Timeout'), { name: 'TimeoutError' });
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { role: 'assistant', content: 'Respondido por k1_fallback tras TimeoutError.' } }]
      })
    };
  };
  const timeoutRes = await MP.aiChat.runAiTurn({
    userText: 'Hola',
    historyMessages: [],
    state: demoState,
    settings: dualSettings
  });
  assert.equal(timeoutRes.slotUsed, 'k1_fallback');

  // 2. Patch de shares en inversiones NO machaca un unitPrice actualizado antes de confirmar
  const st = MP.storage.createDefaultState();
  st.items = [
    MP.storage.normalizeItem({
      id: 'inv_1',
      name: 'Vanguard World',
      category: 'inversiones',
      value: 1000,
      shares: 10,
      unitPrice: 100,
      date: '2026-01-10'
    })
  ];
  const sharesProp = MP.aiTools.executeToolCall('proponer_actualizar_activo', {
    itemId: 'inv_1',
    updates: { shares: 12 }
  }, st, { allowActions: true });
  assert.equal(sharesProp.response.ok, true);
  assert.equal(sharesProp.proposal.payload.nextItem.value, 1200);
  // Cambio concurrente del precio unitario antes de pulsar Confirmar
  st.items[0] = MP.storage.normalizeItem({ ...st.items[0], unitPrice: 110, value: 1100 });
  assert.equal(MP.aiTools.applyProposedAction(st, sharesProp.proposal).ok, true);
  assert.equal(st.items[0].shares, 12);
  assert.equal(st.items[0].unitPrice, 110);
  assert.equal(st.items[0].value, 1320);

  // 3. Validaciones de cota superior y coherencia unitPrice/shares en proponer_crear_activo (respetando 0 opcionales)
  assert.equal(MP.aiTools.executeToolCall('proponer_crear_activo', {
    name: 'Acción sin shares',
    category: 'inversiones',
    value: 5000,
    unitPrice: 250
  }, st, { allowActions: true }).response.ok, false);
  assert.equal(MP.aiTools.executeToolCall('proponer_crear_activo', {
    name: 'Piso 150%',
    category: 'vivienda',
    value: 200000,
    ownershipPct: 150
  }, st, { allowActions: true }).response.ok, false);
  assert.equal(MP.aiTools.executeToolCall('proponer_crear_activo', {
    name: 'Deuda TAE 120%',
    category: 'pasivos',
    value: 5000,
    interestRate: 120
  }, st, { allowActions: true }).response.ok, false);
  assert.equal(MP.aiTools.executeToolCall('proponer_crear_activo', {
    name: 'Piso año 2150',
    category: 'vivienda',
    value: 200000,
    purchaseYear: 2150
  }, st, { allowActions: true }).response.ok, false);
  const okWithZeroDefaults = MP.aiTools.executeToolCall('proponer_crear_activo', {
    name: 'Piso con ceros por defecto',
    category: 'vivienda',
    value: 180000,
    monthlyRent: 0,
    purchaseYear: 0,
    annualExpenses: 0
  }, st, { allowActions: true });
  assert.equal(okWithZeroDefaults.response.ok, true);
  assert.equal(okWithZeroDefaults.proposal.payload.item.annualExpenses, 0);
  assert.equal(okWithZeroDefaults.proposal.payload.item.purchaseYear, undefined);

  // 4. Renovación de bono manual vía IA conserva pastCycles, y consultar_suscripciones filtra monthBreakdown
  st.subscriptions = [
    MP.storage.normalizeSubscription({
      id: 'sub_gym_ai',
      name: 'Gimnasio Bono',
      amount: 180,
      intervalMonths: 6,
      startMonth: '2026-01',
      autoRenew: false,
      category: 'salud'
    }),
    MP.storage.normalizeSubscription({
      id: 'sub_nf_ai',
      name: 'Netflix',
      amount: 13.99,
      intervalMonths: 1,
      startMonth: '2026-01',
      autoRenew: true,
      category: 'streaming'
    })
  ];

  const filteredSubRead = MP.aiTools.executeToolCall('consultar_suscripciones', {
    categoria: 'streaming',
    mes: '2026-01'
  }, st, { allowReadPortfolio: true });
  assert.equal(filteredSubRead.response.matchedCount, 1);
  assert.equal(filteredSubRead.response.monthBreakdown.paymentsDue.length, 1);
  assert.equal(filteredSubRead.response.monthBreakdown.paymentsDue[0].name, 'Netflix');
  assert.equal(filteredSubRead.response.monthBreakdown.totalDue, 13.99);

  const renewGymAi = MP.aiTools.executeToolCall('proponer_actualizar_suscripcion', {
    subId: 'sub_gym_ai',
    updates: { startMonth: '2026-07', amount: 210 }
  }, st, { allowActions: true });
  assert.equal(renewGymAi.response.ok, true);
  assert.equal(MP.aiTools.applyProposedAction(st, renewGymAi.proposal).ok, true);
  const gymAiAfter = st.subscriptions.find((s) => s.id === 'sub_gym_ai');
  assert.equal(gymAiAfter.startMonth, '2026-07');
  assert.equal(gymAiAfter.amount, 210);
  assert.equal(Array.isArray(gymAiAfter.pastCycles) && gymAiAfter.pastCycles.length, 1);
  assert.equal(gymAiAfter.pastCycles[0].startMonth, '2026-01');
  assert.equal(gymAiAfter.pastCycles[0].amount, 180);
  assert.equal(MP.subscriptions.getSubscriptionStatusInMonth(gymAiAfter, '2026-03').isCovered, true);

  // 5. Edición de tarjetas update / sub-update sin cambios netos o con elemento eliminado
  const noOpUpd = MP.aiTools.executeToolCall('proponer_actualizar_activo', {
    itemId: 'inv_1',
    updates: { notes: 'Temporal' }
  }, st, { allowActions: true });
  MP.aiTools.rebuildActionFromEditedItem(st, noOpUpd.proposal, { ...st.items[0] });
  assert.equal(Object.keys(noOpUpd.proposal.diff).length, 0);
  assert.equal(noOpUpd.proposal.summary.includes('1 campo(s)'), false);
  assert.equal(noOpUpd.proposal.summary.includes('sin cambios'), true);

  const noOpSubUpd = MP.aiTools.executeToolCall('proponer_actualizar_suscripcion', {
    subId: 'sub_nf_ai',
    updates: { amount: 19.99 }
  }, st, { allowActions: true });
  MP.aiTools.rebuildActionFromEditedSubscription(st, noOpSubUpd.proposal, { ...st.subscriptions[1] });
  assert.equal(Object.keys(noOpSubUpd.proposal.diff).length, 0);
  assert.equal(noOpSubUpd.proposal.summary.includes('sin cambios'), true);

  // 6. ai-store.js preserva fallbackLabel y providerUsed tras guardar/descifrar conversación
  await MP.auth.setupPin('246810');
  const vKey = MP.auth.getVaultKey();
  const encFallbackChat = await MP.aiStore.encryptRecordPayload({
    id: 'chat_fb_v71',
    title: 'Prueba respaldo',
    messages: [{
      role: 'assistant',
      text: 'Respuesta de respaldo',
      modelUsed: 'gemini-2.5-flash',
      providerUsed: 'gemini',
      fallbackLabel: 'Respaldo: Gemini · gemini-2.5-flash',
      privacyUsedData: false,
      privacyLabel: 'Sin consultar tus datos'
    }]
  }, vKey);
  const decFallbackChat = await MP.aiStore.decryptRecordPayload(encFallbackChat, vKey);
  assert.equal(decFallbackChat.messages[0].providerUsed, 'gemini');
  assert.equal(decFallbackChat.messages[0].fallbackLabel, 'Respaldo: Gemini · gemini-2.5-flash');

  // 7. Eliminar etiqueta personalizada limpia también state.groupOverrides
  st.customTags.inversiones = ['Cripto DEX'];
  st.groupOverrides['inversiones::cripto dex'] = { name: 'DeFi Cartera', logoQuery: 'uniswap' };
  const delCustomTag = MP.aiTools.executeToolCall('proponer_gestionar_etiqueta', {
    accion: 'eliminar',
    categoria: 'inversiones',
    etiqueta: 'Cripto DEX'
  }, st, { allowActions: true });
  assert.equal(MP.aiTools.applyProposedAction(st, delCustomTag.proposal).ok, true);
  assert.equal(st.groupOverrides['inversiones::cripto dex'], undefined);

  // 8. Buscador de Resumen encuentra elementos por el nombre personalizado de carpeta activa (>= 2 elementos)
  const listDom = new Map();
  const makeListEl = (id, tag = 'div') => {
    const cls = new Set();
    const el = {
      id,
      tagName: tag.toUpperCase(),
      textContent: '',
      className: '',
      style: {},
      dataset: {},
      children: [],
      _innerHTML: '',
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
        contains: (c) => cls.has(c)
      },
      set innerHTML(v) { this._innerHTML = String(v); this.children = []; },
      get innerHTML() { return this._innerHTML; },
      appendChild(n) {
        if (n && n._isFrag) this.children.push(...n.children);
        else this.children.push(n);
        return n;
      },
      setAttribute() {},
      addEventListener() {},
      querySelector(sel) {
        if (sel === '.row-icon-slot') return { replaceWith() {} };
        return null;
      }
    };
    if (id) listDom.set(id, el);
    return el;
  };
  ['cuentas', 'inversiones', 'otros', 'vivienda', 'pasivos'].forEach((cat) => {
    makeListEl(`block-${cat}`);
    makeListEl(`list-${cat}`);
    makeListEl(`total-${cat}`);
  });
  makeListEl('empty-portfolio');
  makeListEl('empty-portfolio-title');
  makeListEl('empty-portfolio-desc');
  makeListEl('btn-empty-add');
  makeListEl('filter-row');

  const listSandbox = {
    window: null,
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    Date,
    JSON,
    RegExp,
    Intl,
    localStorage: createMockLocalStorage(),
    navigator: { onLine: true },
    document: {
      documentElement: { classList: { contains: () => false, add() {}, remove() {} } },
      getElementById: (id) => listDom.get(id) || null,
      createElement: (tag) => makeListEl('', tag),
      createDocumentFragment: () => ({ _isFrag: true, children: [], appendChild(n) { this.children.push(n); } }),
      querySelector: () => null,
      querySelectorAll: () => []
    }
  };
  listSandbox.window = listSandbox;
  const listCtx = vm.createContext(listSandbox);
  for (const rel of ['js/utils.js', 'js/logos.js', 'js/storage.js', 'js/lists.js', 'js/demo.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), listCtx, { filename: rel });
  }
  const listMP = listSandbox.MiPatrimonio;
  const listDemoState = listMP.demo.createDemoState({ theme: 'dark', autoLogos: false });
  const listSummary = listMP.storage.computeSummary(listDemoState);
  listMP.lists.renderCategoryLists({
    state: listDemoState,
    totals: listSummary,
    activeFilter: 'all',
    searchQuery: 'etfs indexados',
    getCategorySort: () => 'value-desc',
    expandedGroups: new Set()
  });
  assert.equal(listDom.get('block-inversiones').classList.contains('is-hidden'), false);
  assert.equal(listDom.get('list-inversiones').children.length, 1);
  assert.equal(listDom.get('block-cuentas').classList.contains('is-hidden'), true);

  // 9. Modal de suscripciones: #btn-renew-sub y #btn-resume-sub conservan los cambios hechos en el formulario abierto
  const subDom = new Map();
  const makeSubEl = (id, tag = 'div') => {
    const cls = new Set();
    const listeners = {};
    const el = {
      id,
      tagName: tag.toUpperCase(),
      value: '',
      checked: false,
      disabled: false,
      textContent: '',
      className: '',
      style: {},
      dataset: {},
      children: [],
      _innerHTML: '',
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
        contains: (c) => cls.has(c)
      },
      set innerHTML(v) { this._innerHTML = String(v); this.children = []; },
      get innerHTML() { return this._innerHTML; },
      appendChild(n) {
        if (n && n._isFrag) this.children.push(...n.children);
        else this.children.push(n);
        return n;
      },
      setAttribute() {},
      blur() {},
      focus() {},
      querySelector(sel) {
        if (sel === '.row-icon-slot') return { replaceWith() {} };
        return null;
      },
      addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
      dispatch(ev, evtObj = {}) {
        (listeners[ev] || []).forEach((fn) => fn(evtObj));
      }
    };
    if (id) subDom.set(id, el);
    return el;
  };
  [
    'sub-hero-amount', 'sub-hero-annual', 'sub-hero-month-cashflow-label', 'sub-hero-month-cashflow',
    'sub-empty-state', 'sub-content-wrap', 'sub-calendar-year-title', 'btn-sub-year-prev', 'btn-sub-year-next',
    'btn-sub-today', 'sub-calendar-grid', 'sub-distribution-card', 'sub-legend-list', 'sub-dist-annual-pill',
    'sub-bar-streaming', 'sub-bar-software', 'sub-bar-salud', 'sub-bar-hogar', 'sub-bar-seguros', 'sub-bar-otros',
    'sub-month-header-title', 'sub-month-header-totals', 'sub-month-payments-block', 'sub-month-payments-list',
    'sub-month-payments-total', 'sub-month-covered-block', 'sub-month-covered-list', 'sub-month-empty',
    'sub-all-upcoming-block', 'sub-all-upcoming-list', 'sub-all-expired-block', 'sub-all-expired-list',
    'sub-all-paused-block', 'sub-all-paused-list', 'modal-subscription', 'sub-modal-title', 'btn-save-sub',
    'sub-id', 'sub-name', 'sub-amount', 'sub-interval', 'sub-start-month-label', 'sub-start-month-native',
    'sub-start-month-fallback', 'sub-start-month-select', 'sub-start-year-select', 'sub-category',
    'sub-auto-renew', 'sub-auto-renew-desc', 'sub-paused', 'sub-notes', 'sub-notes-counter',
    'sub-quick-catalog-wrap', 'sub-quick-chips', 'sub-paused-wrap', 'sub-delete-wrap', 'sub-renew-wrap',
    'sub-resume-wrap', 'sub-draft-actions-wrap', 'sub-live-metrics', 'sub-metric-monthly', 'sub-metric-annual',
    'sub-metric-validity-wrap', 'sub-metric-validity', 'sub-metric-validity-label', 'sub-logo-preview',
    'form-subscription', 'btn-sub-empty-add', 'btn-sub-draft-save-only', 'btn-sub-draft-save-apply',
    'btn-delete-sub', 'btn-renew-sub', 'btn-resume-sub'
  ].forEach((id) => makeSubEl(id));

  const subSandbox = {
    window: null,
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    Date,
    JSON,
    RegExp,
    Intl,
    localStorage: createMockLocalStorage(),
    navigator: { onLine: true },
    setTimeout,
    clearTimeout,
    document: {
      documentElement: { classList: { contains: () => false, add() {}, remove() {} } },
      getElementById: (id) => subDom.get(id) || null,
      createElement: (tag) => {
        const el = makeSubEl('', tag);
        if (tag === 'input') {
          let val = '';
          Object.defineProperty(el, 'value', {
            get: () => val,
            set: (v) => { val = (el.type === 'month' && v === 'not-a-month') ? '' : String(v ?? ''); }
          });
        }
        return el;
      },
      createDocumentFragment: () => ({ _isFrag: true, children: [], appendChild(n) { this.children.push(n); } }),
      querySelectorAll: () => []
    }
  };
  subSandbox.window = subSandbox;
  const subCtx = vm.createContext(subSandbox);
  for (const rel of ['js/utils.js', 'js/logos.js', 'js/storage.js', 'js/subscriptions.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), subCtx, { filename: rel });
  }
  const subMP = subSandbox.MiPatrimonio;
  const subState = subMP.storage.createDefaultState();
  subState.subscriptions = [
    subMP.storage.normalizeSubscription({
      id: 'sub_exp_modal',
      name: 'Gimnasio Bono',
      amount: 180,
      intervalMonths: 6,
      startMonth: '2025-01',
      autoRenew: false,
      category: 'salud'
    }),
    subMP.storage.normalizeSubscription({
      id: 'sub_paused_modal',
      name: 'DAZN',
      amount: 19.99,
      intervalMonths: 1,
      startMonth: '2026-01',
      autoRenew: true,
      paused: true,
      category: 'streaming'
    })
  ];
  subMP.subscriptions.init({
    getState: () => subState,
    persistState: async () => true,
    renderAll: () => subMP.subscriptions.renderView(),
    openModal: (id) => subDom.get(id)?.classList.add('is-open'),
    closeModal: (id) => {
      subDom.get(id)?.classList.remove('is-open');
      if (id === 'modal-subscription') subMP.subscriptions.cleanup();
    },
    openConfirm: () => {},
    showToast: () => {},
    checkPendingSwReload: () => {},
    toggleDiscreetMode: () => {}
  });
  subMP.subscriptions.bindEvents();

  // Abrir bono vencido, subir precio a 210 € y añadir nota, y pulsar #btn-renew-sub
  subMP.subscriptions.openModal('sub_exp_modal');
  subDom.get('sub-amount').value = '210';
  subDom.get('sub-notes').value = 'Tarifa nueva';
  subDom.get('btn-renew-sub').dispatch('click');
  await new Promise((r) => setTimeout(r, 10));
  const renewedFromModal = subState.subscriptions.find((s) => s.id === 'sub_exp_modal');
  assert.equal(renewedFromModal.amount, 210);
  assert.equal(renewedFromModal.notes, 'Tarifa nueva');
  assert.equal(renewedFromModal.startMonth, subMP.subscriptions.getCurrentYearMonth());
  assert.equal(renewedFromModal.pastCycles.length, 1);
  assert.equal(renewedFromModal.pastCycles[0].amount, 180);

  // Abrir suscripción pausada, cambiar precio a 24,99 € y pulsar #btn-resume-sub
  subMP.subscriptions.openModal('sub_paused_modal');
  subDom.get('sub-amount').value = '24.99';
  subDom.get('btn-resume-sub').dispatch('click');
  await new Promise((r) => setTimeout(r, 10));
  const resumedFromModal = subState.subscriptions.find((s) => s.id === 'sub_paused_modal');
  assert.equal(resumedFromModal.paused, false);
  assert.equal(resumedFromModal.amount, 24.99);
});
