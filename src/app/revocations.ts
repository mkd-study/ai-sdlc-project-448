import type { Config } from "../domain/model";

export type Revocation = { issuanceId: string; revokedAt: string };
export type SimulatorState = { config: Config; revocations: Revocation[] };

export const stateFromConfig = (config: Config): SimulatorState => ({
  config,
  revocations: config.permissions.flatMap(({ issuanceId, revokedAt }) =>
    revokedAt === undefined ? [] : [{ issuanceId, revokedAt }],
  ),
});

export type ReconcileResult =
  | { ok: true; state: SimulatorState; preservedRevocations: number }
  | { ok: false; errors: string[] };

/** Согласует отзывы без изменения аргументов. Отсутствующие в файле записи не добавляются. */
export const reconcileRevocations = (config: Config, known: Revocation[]): ReconcileResult => {
  const earliest = new Map(known.map(({ issuanceId, revokedAt }) => [issuanceId, revokedAt]));
  for (const permission of config.permissions) {
    if (permission.revokedAt === undefined) continue;
    const previous = earliest.get(permission.issuanceId);
    if (previous === undefined || Date.parse(permission.revokedAt) < Date.parse(previous)) {
      earliest.set(permission.issuanceId, permission.revokedAt);
    }
  }
  const errors = config.permissions
    .filter((p) => p.startsAt === undefined && earliest.has(p.issuanceId))
    .map((p) => `Разрешение «${p.id}»: бессрочный снимок конфликтует с известным отзывом выдачи`);
  if (errors.length > 0) return { ok: false, errors };
  const preservedRevocations = config.permissions.filter((permission) => {
    const revokedAt = earliest.get(permission.issuanceId);
    return (
      revokedAt !== undefined &&
      (permission.revokedAt === undefined ||
        Date.parse(revokedAt) < Date.parse(permission.revokedAt))
    );
  }).length;
  return {
    ok: true,
    preservedRevocations,
    state: {
      config: {
        ...config,
        permissions: config.permissions.map((permission) => {
          const revokedAt = earliest.get(permission.issuanceId);
          return revokedAt !== undefined && permission.startsAt !== undefined
            ? { ...permission, revokedAt }
            : permission;
        }),
      },
      revocations: [...earliest].map(([issuanceId, revokedAt]) => ({ issuanceId, revokedAt })),
    },
  };
};
