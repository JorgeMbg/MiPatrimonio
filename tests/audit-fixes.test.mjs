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

function loadAppModules({ locked = false } = {}) {
  const localStorage = createMockLocalStorage();
  const classSet = new Set(locked ? ['is-app-locked'] : []);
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
    querySelector() {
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
    crypto: webcrypto,
    localStorage,
    navigator: { onLine: true, credentials: null },
    Image: MockImage,
    document: {
      documentElement: {
        classList: {
          contains: (c) => classSet.has(c),
          add: (c) => classSet.add(c),
          remove: (c) => classSet.delete(c)
        }
      },
      createElement: (tag) => new MockElement(tag)
    },
    setTimeout,
    clearTimeout
  };
  sandbox.window = sandbox;
  sandbox.isSecureContext = true;

  const ctx = vm.createContext(sandbox);
  for (const rel of ['js/utils.js', 'js/logos.js', 'js/storage.js', 'js/auth.js', 'js/charts.js']) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }

  return {
    MP: sandbox.MiPatrimonio,
    localStorage,
    imageProbes,
    MockElement
  };
}

test('Sintaxis válida en todos los scripts del proyecto', () => {
  const files = ['js/boot.js', 'js/utils.js', 'js/logos.js', 'js/storage.js', 'js/auth.js', 'js/charts.js', 'js/app.js', 'sw.js'];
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

test('auth.js: fail-closed, PBKDF2 con sal aleatoria, migración legacy y backoff', async () => {
  const { MP, localStorage } = loadAppModules();

  // Fail-closed si no hay hash guardado
  assert.equal(await MP.auth.verifyPin('1234'), false);

  // Setup PIN guarda PBKDF2 con sal distinta cada vez y respeta longitud 4..8
  assert.equal(MP.auth.getPinLength(), 4);
  await MP.auth.setupPin('2580');
  assert.equal(MP.auth.getPinLength(), 4);
  const h1 = localStorage.getItem(MP.auth.PIN_HASH_KEY);
  assert.equal(h1.startsWith('pbkdf2$310000$'), true);
  assert.equal(await MP.auth.verifyPin('2580'), true);
  assert.equal(await MP.auth.verifyPin('0000'), false);

  await MP.auth.setupPin('12345678');
  assert.equal(MP.auth.getPinLength(), 8);
  assert.equal(await MP.auth.verifyPin('12345678'), true);
  assert.equal(await MP.auth.verifyPin('12345679'), false);

  await assert.rejects(() => MP.auth.setupPin('123'));
  await assert.rejects(() => MP.auth.setupPin('123456789'));

  await MP.auth.setupPin('2580');
  const h2 = localStorage.getItem(MP.auth.PIN_HASH_KEY);
  assert.notEqual(h1, h2);

  // Migración silenciosa desde hash SHA-256 legacy
  const legacyEnc = new TextEncoder().encode('mp_v2_revolut_salt::1357');
  const legacyBuf = await webcrypto.subtle.digest('SHA-256', legacyEnc);
  const legacyHex = Array.from(new Uint8Array(legacyBuf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem(MP.auth.PIN_HASH_KEY, legacyHex);

  assert.equal(await MP.auth.verifyPin('1357'), true);
  const upgraded = localStorage.getItem(MP.auth.PIN_HASH_KEY);
  assert.equal(upgraded.startsWith('pbkdf2$310000$'), true);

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
