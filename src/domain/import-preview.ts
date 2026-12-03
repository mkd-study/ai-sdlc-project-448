import type { Config, Permission, User } from "./model";

export type PermissionField =
  | "issuanceId"
  | "subject"
  | "serviceId"
  | "startsAt"
  | "expiresAt"
  | "revokedAt";

export type Change<T, Field> =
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
export type NamedEntry = { id: string; name: string };
export type NamedChange = Change<NamedEntry, "name">;
export type UserChange = Change<User, "name" | "groupIds">;
export type ImportPreview = {
  permissions: PermissionChange[];
  users: UserChange[];
  groups: NamedChange[];
  services: NamedChange[];
};

type PreviewDirectories = Pick<Config, "users" | "groups" | "services">;
export type ImportState =
  | { status: "idle" | "reading" | "invalidated" }
  | { status: "preview"; id: number; changes: ImportPreview; directories: PreviewDirectories }
  | { status: "error"; errors: string[] }
  | { status: "success"; preservedRevocations: number };
