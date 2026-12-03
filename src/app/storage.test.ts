import { beforeEach, describe, expect, it } from "vitest";
import { exportConfig } from "./config-file";
import { seedConfig } from "./seed";
import { STORAGE_KEY, loadConfig, saveConfig } from "./storage";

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

  it("читает v1 без записи и сохраняет истёкший срок в v3", () => {
    const previous = JSON.stringify({ version: 1, ...seedConfig });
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
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).version).toBe(3);
    expect(loadConfig(storage)).toEqual(timed);
  });

  it("загружает v2 без записи и восстанавливает отзыв из нового сохранения v3", () => {
    const permission = {
      ...seedConfig.permissions[0],
      startsAt: "2026-03-01T00:00:00.000Z",
      expiresAt: "2026-03-15T00:00:00.000Z",
    };
    const timed = { ...seedConfig, permissions: [permission, ...seedConfig.permissions.slice(1)] };
    const previous = JSON.stringify({ version: 2, ...timed });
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
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).version).toBe(3);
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

  it("хранит конфигурацию в том же формате, что и экспорт", () => {
    saveConfig(storage, seedConfig);

    expect(storage.getItem(STORAGE_KEY)).toBe(exportConfig(seedConfig));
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
