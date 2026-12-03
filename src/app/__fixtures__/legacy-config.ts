import type { Config } from "../../domain/model";

/** Прежний формат не содержал идентичности: не помечать модель v4 старой версией. */
export const legacyConfig = (config: Config) => ({
  ...config,
  permissions: config.permissions.map(({ issuanceId: _issuanceId, ...permission }) => permission),
});
