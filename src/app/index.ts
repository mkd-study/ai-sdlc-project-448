import { reconcileRevocations } from "./revocations";
import type { SimulatorState } from "./revocations";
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
import { loadState, saveState } from "./storage";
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
export type ImportResult =
  | { ok: true; preservedRevocations: number }
  | { ok: false; errors: string[] };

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
  /**
   * Проверяет файл и совместимость с отзывами до применения. При отказе всё состояние неизменно.
   * Заменяет состав данными файла, сохраняя самый ранний отзыв каждой известной выдачи.
   * Бессрочный снимок отозванной выдачи отклоняется; независимые источники не затрагиваются.
   * Удаление, членство в группах и сокращение срока отзывами не считаются.
   */
  importJson: (text: string) => ImportResult;
};

// Слой приложения единственный отдаёт компонентам конфигурацию и результат расчёта и единственный
// обращается к хранилищу браузера. Момент расчёта берётся здесь, модуль расчёта часы не читает.
export const useSimulator = (): Simulator => {
  const [state, setState] = useState<SimulatorState>(() => loadState(window.localStorage));
  const { config } = state;
  const [evaluationTime, setEvaluationTime] = useState(currentLocalDateTime);
  const at = parseLocalDateTime(evaluationTime);

  const replace = (next: Config): ImportResult => {
    const reconciled = reconcileRevocations(next, state.revocations);
    if (!reconciled.ok) return reconciled;
    setState(reconciled.state);
    saveState(window.localStorage, reconciled.state);
    return { ok: true, preservedRevocations: reconciled.preservedRevocations };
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
      const result = addPermission(
        config,
        subject,
        serviceId,
        period,
        `new:${crypto.randomUUID()}`,
      );
      if (result.status === "changed") replace(result.config);
      return result;
    },
    changePermissionPeriod: (permissionId, period) => {
      const result = updatePermissionPeriod(config, permissionId, period, at);
      if (result.status === "changed") replace(result.config);
      return result;
    },
    removePermission: (permissionId) => {
      if (config.permissions.some(({ id }) => id === permissionId)) {
        replace(removePermission(config, permissionId));
      }
    },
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
      return replace(result.config);
    },
  };
};
