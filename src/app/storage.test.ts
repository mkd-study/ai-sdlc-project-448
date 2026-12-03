import { legacyConfig } from "./__fixtures__/legacy-config";
import { beforeEach, describe, expect, it } from "vitest";
import { exportConfig } from "./config-file";
import { seedConfig } from "./seed";
import { STORAGE_KEY, loadConfig, saveConfig, loadState, saveState } from "./storage";

const createStorage = (): Storage => {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
};

describe("хранение конфигурации в браузере", () => {
  let storage: Storage;
  beforeEach(() => {
    storage = createStorage();
  });

  it("отдаёт учебные данные, пока ничего не сохранено", () => {
    expect(loadConfig(storage)).toEqual(seedConfig);
  });

  it("читает v1 без записи и сохраняет истёкший срок в v4", () => {
    const previous = JSON.stringify({ version: 1, ...legacyConfig(seedConfig) });
    storage.setItem(STORAGE_KEY, previous);
    expect(loadConfig(storage)).toEqual(seedConfig);
    expect(storage.getItem(STORAGE_KEY)).toBe(previous);
    const timed = {
      ...seedConfig,
      permissions: [
        {
          ...seedConfig.permissions[0],
          startsAt: "2020-03-01T09:00:00.000Z",
          expiresAt: "2020-03-15T09:00:00.000Z",
        },
        ...seedConfig.permissions.slice(1),
      ],
    };
    saveConfig(storage, timed);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).config.version).toBe(4);
    expect(loadConfig(storage)).toEqual(timed);
  });

  it("загружает v2 без записи и восстанавливает отзыв из нового сохранения v4", () => {
    const permission = {
      ...seedConfig.permissions[0],
      issuanceId:
        'legacy:["p1","user","anna","ledger","2026-03-01T00:00:00.000Z","2026-03-15T00:00:00.000Z"]',
      startsAt: "2026-03-01T00:00:00.000Z",
      expiresAt: "2026-03-15T00:00:00.000Z",
    };
    const timed = { ...seedConfig, permissions: [permission, ...seedConfig.permissions.slice(1)] };
    const previous = JSON.stringify({ version: 2, ...legacyConfig(timed) });
    storage.setItem(STORAGE_KEY, previous);
    expect(loadConfig(storage)).toEqual(timed);
    expect(storage.getItem(STORAGE_KEY)).toBe(previous);
    const revoked = {
      ...timed,
      permissions: [
        { ...permission, revokedAt: "2026-03-06T00:00:12.345Z" },
        ...timed.permissions.slice(1),
      ],
    };
    saveConfig(storage, revoked);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).config.version).toBe(4);
    expect(loadConfig(storage)).toEqual(revoked);
  });

  it("не выбрасывает исключения при недоступном хранилище", () => {
    const unavailable = {
      ...storage,
      getItem: () => {
        throw new Error("Чтение запрещено");
      },
      setItem: () => {
        throw new Error("Запись запрещена");
      },
    };
    expect(loadConfig(unavailable)).toEqual(seedConfig);
    expect(() => saveConfig(unavailable, seedConfig)).not.toThrow();
  });

  it("возвращает сохранённую конфигурацию", () => {
    const changed = { ...seedConfig, permissions: seedConfig.permissions.slice(1) };
    saveConfig(storage, changed);

    expect(loadConfig(storage)).toEqual(changed);
  });

  it("хранит экспорт в оболочке с памятью отзывов", () => {
    saveConfig(storage, seedConfig);

    expect(JSON.parse(storage.getItem(STORAGE_KEY)!)).toEqual({
      storageVersion: 1,
      config: JSON.parse(exportConfig(seedConfig)),
      revocations: [],
    });
  });

  it("возвращается к учебным данным, если сохранённое повреждено", () => {
    storage.setItem(STORAGE_KEY, "{oops");

    expect(loadConfig(storage)).toEqual(seedConfig);
  });

  it("возвращается к учебным данным, если сохранённое нарушает ссылочную целостность", () => {
    const broken = { ...seedConfig, services: [] };
    storage.setItem(STORAGE_KEY, exportConfig(broken));

    expect(loadConfig(storage)).toEqual(seedConfig);
  });
});

it("хранит конфигурацию v4 и память отсутствующей выдачи одной записью", () => {
  const storage = createStorage();
  const state = {
    config: seedConfig,
    revocations: [{ issuanceId: "new:removed", revokedAt: "2026-03-06T00:00:00.000Z" }],
  };
  saveState(storage, state);
  expect(storage.length).toBe(1);
  expect(JSON.parse(storage.getItem(STORAGE_KEY)!)).toEqual({
    storageVersion: 1,
    config: JSON.parse(exportConfig(seedConfig)),
    revocations: state.revocations,
  });
  expect(loadState(storage)).toEqual(state);
});

it("мигрирует отзыв v3 в памяти без записи и сохраняет его при следующем изменении", () => {
  const storage = createStorage();
  const config = {
    ...legacyConfig(seedConfig),
    permissions: [
      {
        ...legacyConfig(seedConfig).permissions[0],
        startsAt: "2026-03-01T00:00:00Z",
        expiresAt: "2026-03-30T00:00:00Z",
        revokedAt: "2026-03-06T03:00:00+03:00",
      },
    ],
  };
  const previous = JSON.stringify({ version: 3, ...config }, null, 4);
  storage.setItem(STORAGE_KEY, previous);
  const state = loadState(storage);
  expect(state.revocations).toEqual([
    {
      issuanceId:
        'legacy:["p1","user","anna","ledger","2026-03-01T00:00:00.000Z","2026-03-30T00:00:00.000Z"]',
      revokedAt: "2026-03-06T00:00:00.000Z",
    },
  ]);
  expect(storage.getItem(STORAGE_KEY)).toBe(previous);
  saveState(storage, { ...state, config: { ...state.config, permissions: [] } });
  expect(loadState(storage)).toEqual({ ...state, config: { ...state.config, permissions: [] } });
});

it("проверяет всю оболочку и не переписывает повреждённое сохранение", () => {
  const storage = createStorage();
  const revocation = { issuanceId: "new:removed", revokedAt: "2026-03-06T00:00:00Z" };
  const valid = {
    storageVersion: 1,
    config: JSON.parse(exportConfig({ ...seedConfig, permissions: [] })),
    revocations: [revocation],
  };
  for (const broken of [
    { ...valid, storageVersion: 2 },
    { ...valid, config: { ...valid.config, version: 3 } },
    { ...valid, revocations: null },
    { ...valid, revocations: [null] },
    { ...valid, revocations: [{ ...revocation, issuanceId: "" }] },
    { ...valid, revocations: [{ ...revocation, revokedAt: "2026-02-30T00:00:00Z" }] },
    { ...valid, revocations: [revocation, revocation] },
    {
      ...valid,
      config: JSON.parse(exportConfig(seedConfig)),
      revocations: [{ ...revocation, issuanceId: seedConfig.permissions[0].issuanceId }],
    },
  ]) {
    const saved = JSON.stringify(broken);
    storage.setItem(STORAGE_KEY, saved);
    expect(loadState(storage)).toEqual({ config: seedConfig, revocations: [] });
    expect(storage.getItem(STORAGE_KEY)).toBe(saved);
  }
});
