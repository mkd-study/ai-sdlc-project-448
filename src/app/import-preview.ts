import type { Config, Permission, User } from "../domain/model";
import { parseConfigFile } from "./config-file";
import { reconcileRevocations } from "./revocations";
import type { ReconcileResult, SimulatorState } from "./revocations";

export type PermissionField =
  | "issuanceId"
  | "subject"
  | "serviceId"
  | "startsAt"
  | "expiresAt"
  | "revokedAt";

type Change<T, Field> =
  | { kind: "added"; after: T }
  | { kind: "removed"; before: T }
  | { kind: "changed"; before: T; after: T; fields: Field[] };

export type PermissionChange =
  | { kind: "added"; after: Permission; preservedRevocation?: string }
  | { kind: "removed"; before: Permission }
  | { kind: "changed"; before: Permission; after: Permission; fields: PermissionField[] }
  | {
      kind: "kept";
      before: Permission;
      after: Permission;
      fields: PermissionField[];
      preservedRevocation: string;
    };
type NamedEntry = { id: string; name: string };
export type NamedChange = Change<NamedEntry, "name">;
export type UserChange = Change<User, "name" | "groupIds">;
export type ImportPreview = {
  permissions: PermissionChange[];
  users: UserChange[];
  groups: NamedChange[];
  services: NamedChange[];
};

type Preparation =
  | Exclude<ReconcileResult, { ok: true }>
  | (Extract<ReconcileResult, { ok: true }> & { preview: ImportPreview });

const sameInstant = (before?: string, after?: string): boolean =>
  before === after ||
  (before !== undefined && after !== undefined && Date.parse(before) === Date.parse(after));

const permissionFields = (before: Permission, after: Permission): PermissionField[] => {
  const fields: PermissionField[] = [];
  if (before.issuanceId !== after.issuanceId) fields.push("issuanceId");
  if (before.subject.type !== after.subject.type || before.subject.id !== after.subject.id)
    fields.push("subject");
  if (before.serviceId !== after.serviceId) fields.push("serviceId");
  for (const field of ["startsAt", "expiresAt", "revokedAt"] as const) {
    if (!sameInstant(before[field], after[field])) fields.push(field);
  }
  return fields;
};

type EntryPair<T> = { removed: false; old: T | undefined; next: T } | { removed: true; old: T };

function* pairsById<T extends { id: string }>(before: T[], after: T[]): Generator<EntryPair<T>> {
  const previous = new Map(before.map((entry) => [entry.id, entry]));
  for (const entry of after) {
    const old = previous.get(entry.id);
    previous.delete(entry.id);
    yield { removed: false, old, next: entry };
  }
  for (const old of previous.values()) yield { removed: true, old };
}

const permissionChanges = (
  before: Permission[],
  after: Permission[],
  file: Permission[],
): PermissionChange[] => {
  const fileRevocations = new Map(file.map(({ id, revokedAt }) => [id, revokedAt]));
  const changes: PermissionChange[] = [];
  for (const pair of pairsById(before, after)) {
    if (pair.removed) {
      changes.push({ kind: "removed", before: pair.old });
      continue;
    }
    const { old, next } = pair;
    const preservedRevocation = sameInstant(fileRevocations.get(next.id), next.revokedAt)
      ? undefined
      : next.revokedAt;
    if (!old) {
      changes.push({ kind: "added", after: next, preservedRevocation });
      continue;
    }
    const fields = permissionFields(old, next);
    if (preservedRevocation !== undefined) {
      changes.push({ kind: "kept", before: old, after: next, fields, preservedRevocation });
    } else if (fields.length) {
      changes.push({ kind: "changed", before: old, after: next, fields });
    }
  }
  return changes;
};

const directoryChanges = <T extends NamedEntry, Field>(
  before: T[],
  after: T[],
  changedFields: (before: T, after: T) => Field[],
): Change<T, Field>[] => {
  const changes: Change<T, Field>[] = [];
  for (const pair of pairsById(before, after)) {
    if (pair.removed) changes.push({ kind: "removed", before: pair.old });
    else if (!pair.old) changes.push({ kind: "added", after: pair.next });
    else {
      const fields = changedFields(pair.old, pair.next);
      if (fields.length)
        changes.push({ kind: "changed", before: pair.old, after: pair.next, fields });
    }
  }
  return changes;
};

const nameFields = (before: NamedEntry, after: NamedEntry): "name"[] =>
  before.name === after.name ? [] : ["name"];

const userFields = (before: User, after: User): ("name" | "groupIds")[] => {
  const fields: ("name" | "groupIds")[] = nameFields(before, after);
  const previous = before.groupIds.toSorted();
  const next = after.groupIds.toSorted();
  if (previous.length !== next.length || previous.some((id, index) => id !== next[index])) {
    fields.push("groupIds");
  }
  return fields;
};

const differences = (before: Config, after: Config, file: Config): ImportPreview => ({
  permissions: permissionChanges(before.permissions, after.permissions, file.permissions),
  users: directoryChanges(before.users, after.users, userFields),
  groups: directoryChanges(before.groups, after.groups, nameFields),
  services: directoryChanges(before.services, after.services, nameFields),
});

export const prepareImport = (text: string, current: SimulatorState): Preparation => {
  const parsed = parseConfigFile(text);
  if (!parsed.ok) return parsed;
  const result = reconcileRevocations(parsed.config, current.revocations);
  if (!result.ok) return result;
  return {
    ...result,
    preview: differences(current.config, result.state.config, parsed.config),
  };
};
