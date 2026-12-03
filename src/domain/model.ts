export type User = { id: string; name: string; groupIds: string[] };

export type Group = { id: string; name: string };

export type Service = { id: string; name: string };

export type Subject = { type: "user" | "group"; id: string };

export type PermissionPeriod =
  | { startsAt?: undefined; expiresAt?: undefined }
  | { startsAt: string; expiresAt: string };

export type Permission = { id: string; issuanceId: string; subject: Subject; serviceId: string } & (
  | { startsAt?: undefined; expiresAt?: undefined; revokedAt?: undefined }
  | { startsAt: string; expiresAt: string; revokedAt?: string }
);

export type Config = {
  users: User[];
  groups: Group[];
  services: Service[];
  permissions: Permission[];
};
