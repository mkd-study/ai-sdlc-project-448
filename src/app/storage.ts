import type { Config } from "../domain/model";
import { parseInstant } from "../domain/permission-period";
import { exportConfig, parseConfigFile } from "./config-file";
import { seedConfig } from "./seed";
import { reconcileRevocations, stateFromConfig } from "./revocations";
import type { Revocation, SimulatorState } from "./revocations";

export const STORAGE_KEY = "access-policy-simulator:config";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Проверяет сохранение целиком. Чтение и миграция не переписывают хранилище. */
export const loadState = (storage: Storage): SimulatorState => {
  const fallback = () => stateFromConfig(seedConfig);
  try {
    const saved = storage.getItem(STORAGE_KEY);
    if (saved === null) return fallback();
    const root: unknown = JSON.parse(saved);
    if (!isObject(root)) return fallback();
    if (!("storageVersion" in root)) {
      const parsed = parseConfigFile(saved);
      return parsed.ok ? stateFromConfig(parsed.config) : fallback();
    }
    if (
      root.storageVersion !== 1 ||
      !isObject(root.config) ||
      root.config.version !== 4 ||
      !Array.isArray(root.revocations)
    )
      return fallback();
    const parsed = parseConfigFile(JSON.stringify(root.config));
    if (!parsed.ok) return fallback();
    const revocations: Revocation[] = [];
    const seen = new Set<string>();
    for (const entry of root.revocations) {
      if (
        !isObject(entry) ||
        typeof entry.issuanceId !== "string" ||
        entry.issuanceId === "" ||
        seen.has(entry.issuanceId)
      )
        return fallback();
      const revokedAt = parseInstant(entry.revokedAt);
      if (!revokedAt) return fallback();
      seen.add(entry.issuanceId);
      revocations.push({ issuanceId: entry.issuanceId, revokedAt: revokedAt.toISOString() });
    }
    const result = reconcileRevocations(parsed.config, revocations);
    return result.ok ? result.state : fallback();
  } catch {
    return fallback();
  }
};

export const loadConfig = (storage: Storage): Config => loadState(storage).config;

/** Одна запись хранит конфигурацию и отзывы удалённых выдач вместе. */
export const saveState = (storage: Storage, state: SimulatorState): void => {
  try {
    const saved = JSON.stringify({
      storageVersion: 1,
      config: JSON.parse(exportConfig(state.config)),
      revocations: state.revocations,
    });
    storage.setItem(STORAGE_KEY, saved);
  } catch {
    // Хранилище может быть закрыто или переполнено. Работа в текущей вкладке продолжается.
  }
};

export const saveConfig = (storage: Storage, config: Config): void =>
  saveState(storage, stateFromConfig(config));
