import { reconcileRevocations } from "./revocations";
import type { SimulatorState } from "./revocations";
import { useEffect, useRef, useState } from "react";
import { explainAccess, permissionStatus } from "../domain/access";
import type { AccessExplanationResult, PermissionStatus } from "../domain/access";
import type { Config, Permission, PermissionPeriod, Subject } from "../domain/model";
import { exportConfig } from "./config-file";
import { prepareImport } from "./import-preview";
import type { ImportPreview } from "./import-preview";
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
export type { PermissionField, PermissionChange, NamedChange, UserChange } from "./import-preview";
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

type PreviewDirectories = Pick<Config, "users" | "groups" | "services">;
export type ImportState =
  | { status: "idle" | "reading" | "invalidated" }
  | { status: "preview"; id: number; changes: ImportPreview; directories: PreviewDirectories }
  | { status: "error"; errors: string[] }
  | { status: "success"; preservedRevocations: number };

type PendingImport = { id: number; revision: number } & (
  | { status: "reading" }
  | { status: "preview"; state: SimulatorState; preservedRevocations: number }
);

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
  /** Временное состояние импорта. Правка конфигурации требует повторного выбора файла. */
  importState: ImportState;
  /** Начинает чтение нового файла и возвращает идентификатор для остальных операций импорта. */
  beginImport: () => number;
  /** Полностью проверяет активный файл и готовит кандидат с отзывами без записи в хранилище. */
  finishImport: (id: number, text: string) => ImportResult | undefined;
  /** Показывает ошибку чтения, если идентификатор всё ещё активен. */
  failImport: (id: number) => void;
  /** Однократно применяет актуальный кандидат и сохраняет конфигурацию и отзывы вместе. */
  confirmImport: (id: number) => void;
  /** Сбрасывает активный импорт, сохраняя применённую конфигурацию и память отзывов. */
  cancelImport: (id: number) => void;
};

// Слой приложения единственный отдаёт компонентам конфигурацию и результат расчёта и единственный
// обращается к хранилищу браузера. Момент расчёта берётся здесь, модуль расчёта часы не читает.
export const useSimulator = (): Simulator => {
  const [state, setState] = useState<SimulatorState>(() => loadState(window.localStorage));
  const applied = useRef({ revision: 0, state });
  const [importState, setImportState] = useState<ImportState>({ status: "idle" });
  const pendingImport = useRef<PendingImport | null>(null);
  const nextImportId = useRef(0);
  const { config } = state;
  const [evaluationTime, setEvaluationTime] = useState(currentLocalDateTime);
  const at = parseLocalDateTime(evaluationTime);

  useEffect(
    () => () => {
      pendingImport.current = null;
    },
    [],
  );

  const applyState = (next: SimulatorState) => {
    applied.current = { revision: applied.current.revision + 1, state: next };
    if (pendingImport.current) {
      pendingImport.current = null;
      setImportState({ status: "invalidated" });
    }
    setState(next);
    saveState(window.localStorage, next);
  };

  const replace = (next: Config) => {
    const reconciled = reconcileRevocations(next, applied.current.state.revocations);
    if (reconciled.ok) applyState(reconciled.state);
  };

  const activeImport = (id: number): PendingImport | null => {
    const pending = pendingImport.current;
    return pending?.id === id && pending.revision === applied.current.revision ? pending : null;
  };

  const rejectImport = (errors: string[]) => {
    pendingImport.current = null;
    setImportState({ status: "error", errors });
  };

  return {
    config,
    importState,
    beginImport: () => {
      const id = ++nextImportId.current;
      pendingImport.current = { id, revision: applied.current.revision, status: "reading" };
      setImportState({ status: "reading" });
      return id;
    },
    finishImport: (id, text) => {
      const pending = activeImport(id);
      if (pending?.status !== "reading") return;
      const result = prepareImport(text, applied.current.state);
      if (!result.ok) {
        rejectImport(result.errors);
        return result;
      }
      const { preservedRevocations, preview } = result;
      pendingImport.current = {
        ...pending,
        status: "preview",
        state: result.state,
        preservedRevocations,
      };
      const { users, groups, services } = result.state.config;
      setImportState({
        status: "preview",
        id,
        changes: preview,
        directories: { users, groups, services },
      });
      return { ok: true, preservedRevocations };
    },
    failImport: (id) => {
      if (activeImport(id)?.status !== "reading") return;
      rejectImport(["Не удалось прочитать файл"]);
    },
    confirmImport: (id) => {
      const pending = activeImport(id);
      if (pending?.status !== "preview") return;
      pendingImport.current = null;
      applyState(pending.state);
      setImportState({ status: "success", preservedRevocations: pending.preservedRevocations });
    },
    cancelImport: (id) => {
      if (!activeImport(id)) return;
      pendingImport.current = null;
      setImportState({ status: "idle" });
    },
    evaluationTime,
    setEvaluationTime,
    statusOf: (period) => (at ? permissionStatus(period, at) : null),
    editErrorOf: (permission) => permissionEditError(permission, at),
    checkAccess: (userId, serviceId) =>
      at ? explainAccess(config, { userId, serviceId, at }) : null,
    grantPermission: (subject, serviceId, period) => {
      const result = addPermission(
        applied.current.state.config,
        subject,
        serviceId,
        period,
        `new:${crypto.randomUUID()}`,
      );
      if (result.status === "changed") replace(result.config);
      return result;
    },
    changePermissionPeriod: (permissionId, period) => {
      const result = updatePermissionPeriod(applied.current.state.config, permissionId, period, at);
      if (result.status === "changed") replace(result.config);
      return result;
    },
    removePermission: (permissionId) => {
      const { config } = applied.current.state;
      if (config.permissions.some(({ id }) => id === permissionId)) {
        replace(removePermission(config, permissionId));
      }
    },
    revokePermission: (permissionId, revokedAt) => {
      const instant = parseLocalDateTime(revokedAt === "" ? evaluationTime : revokedAt);
      if (!instant)
        return { status: "invalid", error: "Укажите корректный момент отзыва или проверки" };
      const result = revokePermission(
        applied.current.state.config,
        permissionId,
        instant.toISOString(),
      );
      if (result.status === "changed") replace(result.config);
      return result;
    },
    exportJson: () => exportConfig(config),
  };
};
