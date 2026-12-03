import { expect, it } from "vitest";
import { exportConfig } from "./config-file";
import { prepareImport } from "./import-preview";
import { stateFromConfig } from "./revocations";
import { seedConfig } from "./seed";

const period = { startsAt: "2026-12-04T07:00:00.000Z", expiresAt: "2026-12-04T15:00:00.000Z" };
const revokedAt = "2026-12-04T11:00:00.000Z";
const timed = { ...seedConfig.permissions[0], ...period };
const revoked = { ...timed, revokedAt };

it("готовит полный кандидат с новым отзывом, сохраняя исходное состояние", () => {
  const config = { ...seedConfig, permissions: [timed] };
  const current = stateFromConfig(structuredClone(config));
  const file = { ...config, permissions: [revoked] };
  expect(prepareImport(exportConfig(file), current)).toMatchObject({
    ok: true,
    state: { config: file, revocations: [{ issuanceId: timed.issuanceId, revokedAt }] },
    preservedRevocations: 0,
  });
  expect(current).toEqual({ config, revocations: [] });
});

it.each([
  ["JSON", "{", "не разбирается как JSON"],
  ["структуры", JSON.stringify({ version: 4 }), "Поле users должно быть списком"],
  ["ссылок", exportConfig({ ...seedConfig, services: [] }), "нет сервиса «ledger»"],
  [
    "идентичности",
    exportConfig({ ...seedConfig, permissions: [timed, { ...timed, id: "p6" }] }),
    "идентичность выдачи",
  ],
  ["бессрочного снимка", exportConfig(seedConfig), "конфликтует с известным отзывом"],
])("отклоняет файл при ошибке %s, сохраняя данные и отзывы", (_name, file, message) => {
  const current = stateFromConfig({ ...seedConfig, permissions: [revoked] });
  const before = structuredClone(current);
  const result = prepareImport(file, current);
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("Ожидалась ошибка импорта");
  expect(result.errors.join("\n")).toContain(message);
  expect(current).toEqual(before);
});

it("показывает ровно добавление p5, удаление p6 и изменение сервиса p3", () => {
  const [p1, p2, p3, p4, p5] = seedConfig.permissions;
  const p6 = { ...p5, id: "p6", issuanceId: "new:six" };
  const changed = { ...p3, serviceId: "mail" };
  const file = { ...seedConfig, permissions: [p1, p2, changed, p4, p5] };
  const current = stateFromConfig({ ...seedConfig, permissions: [p1, p2, p3, p4, p6] });
  const result = prepareImport(exportConfig(file), current);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  expect(result.state.config).toEqual(file);
  expect(result.preview.permissions).toEqual([
    { kind: "changed", before: p3, after: changed, fields: ["serviceId"] },
    { kind: "added", after: p5 },
    { kind: "removed", before: p6 },
  ]);
});

it("учитывает смену только идентичности выдачи при том же ID", () => {
  const after = { ...timed, issuanceId: "new:another-issuance" };
  const current = stateFromConfig({ ...seedConfig, permissions: [timed] });
  const result = prepareImport(exportConfig({ ...seedConfig, permissions: [after] }), current);
  expect(result).toMatchObject({
    ok: true,
    preview: { permissions: [{ kind: "changed", before: timed, after, fields: ["issuanceId"] }] },
  });
});

it("показывает только сохранённый отзыв, когда итоговая запись совпадает с текущей", () => {
  const current = stateFromConfig({ ...seedConfig, permissions: [revoked] });
  const result = prepareImport(exportConfig({ ...seedConfig, permissions: [timed] }), current);
  expect(result).toMatchObject({
    ok: true,
    state: current,
    preview: {
      permissions: [
        {
          kind: "kept",
          before: revoked,
          after: revoked,
          fields: [],
          preservedRevocation: revokedAt,
        },
      ],
    },
    preservedRevocations: 1,
  });
});

it("оставляет изменения сервиса, получателя и срока в строке с отзывом", () => {
  const current = stateFromConfig({ ...seedConfig, permissions: [revoked] });
  const file = {
    ...timed,
    subject: { type: "group", id: "accounting" } as const,
    serviceId: "mail",
    startsAt: "2026-12-04T08:00:00.000Z",
    expiresAt: "2026-12-04T16:00:00.000Z",
  };
  const after = { ...file, revokedAt };
  expect(
    prepareImport(exportConfig({ ...seedConfig, permissions: [file] }), current),
  ).toMatchObject({
    ok: true,
    state: { config: { permissions: [after] } },
    preview: {
      permissions: [
        {
          kind: "kept",
          before: revoked,
          after,
          preservedRevocation: revokedAt,
          fields: ["subject", "serviceId", "startsAt", "expiresAt"],
        },
      ],
    },
  });
});

it("объясняет удаление и возвращение отозванной выдачи и учитывает все усиления", () => {
  const fileState = { ...seedConfig, permissions: [timed] };
  const current = stateFromConfig({ ...seedConfig, permissions: [revoked] });
  const removed = prepareImport(exportConfig({ ...fileState, permissions: [] }), current);
  expect(removed).toMatchObject({
    ok: true,
    state: { config: { permissions: [] }, revocations: current.revocations },
    preview: { permissions: [{ kind: "removed", before: revoked }] },
    preservedRevocations: 0,
  });
  if (!removed.ok) throw new Error(removed.errors.join("\n"));
  const another = { ...timed, id: "p6", issuanceId: "new:p6" };
  const existing = { ...another, revokedAt };
  const afterRemoval = {
    config: { ...removed.state.config, permissions: [existing] },
    revocations: [...removed.state.revocations, { issuanceId: another.issuanceId, revokedAt }],
  };
  const result = prepareImport(
    exportConfig({ ...fileState, permissions: [timed, another] }),
    afterRemoval,
  );
  expect(result).toMatchObject({
    ok: true,
    state: { config: { permissions: [revoked, existing] } },
    preview: {
      permissions: [
        { kind: "added", after: revoked, preservedRevocation: revokedAt },
        {
          kind: "kept",
          before: existing,
          after: existing,
          fields: [],
          preservedRevocation: revokedAt,
        },
      ],
    },
    preservedRevocations: 2,
  });
});

it("показывает только различия для совпадающего или более раннего отзыва файла", () => {
  const current = stateFromConfig({ ...seedConfig, permissions: [revoked] });
  expect(prepareImport(exportConfig(current.config), current)).toMatchObject({
    ok: true,
    preview: { permissions: [] },
    preservedRevocations: 0,
  });
  const earlier = { ...timed, revokedAt: "2026-12-04T09:00:00.000Z" };
  expect(
    prepareImport(exportConfig({ ...seedConfig, permissions: [earlier] }), current),
  ).toMatchObject({
    ok: true,
    state: { config: { permissions: [earlier] } },
    preview: {
      permissions: [{ kind: "changed", before: revoked, after: earlier, fields: ["revokedAt"] }],
    },
    preservedRevocations: 0,
  });
  const later = { ...timed, revokedAt: "2026-12-04T12:00:00.000Z" };
  expect(
    prepareImport(exportConfig({ ...seedConfig, permissions: [later] }), current),
  ).toMatchObject({
    ok: true,
    preview: {
      permissions: [{ kind: "kept", after: revoked, fields: [], preservedRevocation: revokedAt }],
    },
    preservedRevocations: 1,
  });
});

it("показывает изменения справочников, оставляя неизменные разрешения вне списка", () => {
  const [anna, boris, vera] = seedConfig.users;
  const [accounting, development, support] = seedConfig.groups;
  const [ledger, repository, mail] = seedConfig.services;
  const nextAnna = { ...anna, groupIds: ["development"] };
  const nextAccounting = { ...accounting, name: "Финансы" };
  const nextRepository = { ...repository, name: "Код" };
  const added = { id: "wiki", name: "База знаний" };
  const current = { ...seedConfig, permissions: [seedConfig.permissions[2]] };
  const file = {
    ...current,
    users: [nextAnna, boris],
    groups: [nextAccounting, development, support],
    services: [ledger, nextRepository, added],
  };
  expect(prepareImport(exportConfig(file), stateFromConfig(current))).toMatchObject({
    ok: true,
    state: { config: file },
    preview: {
      permissions: [],
      users: [
        { kind: "changed", before: anna, after: nextAnna, fields: ["groupIds"] },
        { kind: "removed", before: vera },
      ],
      groups: [{ kind: "changed", before: accounting, after: nextAccounting, fields: ["name"] }],
      services: [
        { kind: "changed", before: repository, after: nextRepository, fields: ["name"] },
        { kind: "added", after: added },
        { kind: "removed", before: mail },
      ],
    },
  });
});

it("сохраняет порядок кандидата и игнорирует перестановки, эквивалентные даты и неизвестные поля", () => {
  const anna = { ...seedConfig.users[0], groupIds: ["accounting", "development"] };
  const current = {
    ...seedConfig,
    users: [anna, ...seedConfig.users.slice(1)],
    permissions: [revoked, ...seedConfig.permissions.slice(1)],
  };
  const reorderedAnna = { ...anna, groupIds: ["development", "accounting"] };
  const expected = {
    users: [...current.users.slice(1), reorderedAnna],
    groups: current.groups.toReversed(),
    services: current.services.toReversed(),
    permissions: current.permissions.toReversed(),
  };
  const file = {
    ...expected,
    permissions: [
      ...expected.permissions.slice(0, -1),
      {
        ...revoked,
        startsAt: "2026-12-04T10:00:00+03:00",
        expiresAt: "2026-12-04T18:00:00+03:00",
        revokedAt: "2026-12-04T14:00:00+03:00",
        unknown: 42,
      },
    ],
  };
  const state = stateFromConfig(current);
  const before = structuredClone(state);
  const result = prepareImport(exportConfig(file), state);
  expect(result).toEqual({
    ok: true,
    state: { config: expected, revocations: before.revocations },
    preview: { permissions: [], users: [], groups: [], services: [] },
    preservedRevocations: 0,
  });
  expect(state).toEqual(before);
});
