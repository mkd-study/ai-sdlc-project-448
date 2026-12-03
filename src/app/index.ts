import { useState } from "react";
import { explainAccess, permissionStatus } from "../domain/access";
import type { AccessExplanationResult, PermissionStatus } from "../domain/access";
import type { Config, Permission, PermissionPeriod, Subject } from "../domain/model";
import { exportConfig, parseConfigFile } from "./config-file";
import {
  addPermission,
  permissionEditError,
  removePermission,
  revokePermission,
  updatePermissionPeriod,
} from "./permissions";
import { loadConfig, saveConfig } from "./storage";
import { currentLocalDateTime, parseLocalDateTime } from "./date-time";

export type {
  AccessResult,
  AccessSource,
  PermissionStatus,
  AccessExplanation,
  AccessExplanationResult,
  ExplanationStatus,
} from "../domain/access";
export type {
  Config,
  Group,
  Permission,
  PermissionPeriod,
  Service,
  Subject,
  User,
} from "../domain/model";
export { selectEmployees } from "./employee-selection";
export {
  browserTimeZone,
  formatLocalDateTime,
  formatDisplayDateTime,
  periodFromLocal,
} from "./date-time";

export type GrantResult =
  | { status: "changed" | "unchanged" | "exists" | "missing" }
  | { status: "invalid"; error: string };
export type UpdateResult = GrantResult;
export type ImportResult = { ok: true } | { ok: false; errors: string[] };

export type Simulator = {
  config: Config;
  evaluationTime: string;
  setEvaluationTime: (value: string) => void;
  checkAccess: (userId: string, serviceId: string) => AccessExplanationResult | null;
  statusOf: (period: PermissionPeriod) => PermissionStatus | null;
  editErrorOf: (permission: Permission) => string | null;
  grantPermission: (subject: Subject, serviceId: string, period?: PermissionPeriod) => GrantResult;
  changePermissionPeriod: (permissionId: string, period: PermissionPeriod) => UpdateResult;
  removePermission: (permissionId: string) => void;
  revokePermission: (permissionId: string, revokedAt: string) => GrantResult;
  /** Текст файла экспорта для текущей конфигурации. */
  exportJson: () => string;
  /** Проверяет файл целиком. При ошибке конфигурация не меняется, при успехе заменяется и сохраняется. */
  importJson: (text: string) => ImportResult;
};

// Слой приложения единственный отдаёт компонентам конфигурацию и результат расчёта и единственный
// обращается к хранилищу браузера. Момент расчёта берётся здесь, модуль расчёта часы не читает.
export const useSimulator = (): Simulator => {
  const [config, setConfig] = useState<Config>(() => loadConfig(window.localStorage));
  const [evaluationTime, setEvaluationTime] = useState(currentLocalDateTime);
  const at = parseLocalDateTime(evaluationTime);

  const replace = (next: Config): void => {
    setConfig(next);
    saveConfig(window.localStorage, next);
  };

  return {
    config,
    evaluationTime,
    setEvaluationTime,
    statusOf: (period) => (at ? permissionStatus(period, at) : null),
    editErrorOf: (permission) => permissionEditError(permission, at),
    checkAccess: (userId, serviceId) =>
      at ? explainAccess(config, { userId, serviceId, at }) : null,
    grantPermission: (subject, serviceId, period) => {
      const result = addPermission(config, subject, serviceId, period);
      if (result.status === "changed") replace(result.config);
      return result;
    },
    changePermissionPeriod: (permissionId, period) => {
      const result = updatePermissionPeriod(config, permissionId, period, at);
      if (result.status === "changed") replace(result.config);
      return result;
    },
    removePermission: (permissionId) => replace(removePermission(config, permissionId)),
    revokePermission: (permissionId, revokedAt) => {
      const instant = parseLocalDateTime(revokedAt === "" ? evaluationTime : revokedAt);
      if (!instant)
        return { status: "invalid", error: "Укажите корректный момент отзыва или проверки" };
      const result = revokePermission(config, permissionId, instant.toISOString());
      if (result.status === "changed") replace(result.config);
      return result;
    },
    exportJson: () => exportConfig(config),
    importJson: (text) => {
      const result = parseConfigFile(text);
      if (!result.ok) {
        return result;
      }
      replace(result.config);
      return { ok: true };
    },
  };
};
