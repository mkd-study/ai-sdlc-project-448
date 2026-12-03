import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { Config } from "../app";
import { legacyConfig } from "../app/__fixtures__/legacy-config";
import { exportConfig } from "../app/config-file";
import { seedConfig } from "../app/seed";
import { STORAGE_KEY } from "../app/storage";
import { App } from "./App";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it("сохраняет отзыв временного разрешения после импорта файла, экспортированного до отзыва", async () => {
  vi.stubEnv("TZ", "Europe/Moscow");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T08:00:00Z"));
  const initialApp = render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), "anna");
  await events.selectOptions(screen.getByTestId("service-select"), "repository");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-12-04T11:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();

  await events.selectOptions(screen.getByTestId("permission-subject-select"), "user:anna");
  await events.selectOptions(screen.getByTestId("permission-service-select"), "repository");
  fireEvent.change(screen.getByTestId("permission-starts-at"), {
    target: { value: "2026-12-04T10:00" },
  });
  fireEvent.change(screen.getByTestId("permission-expires-at"), {
    target: { value: "2026-12-04T18:00" },
  });
  await events.click(screen.getByTestId("permission-add"));
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");

  const href = screen.getByTestId("export-link").getAttribute("href") ?? "";
  const exported = decodeURIComponent(href.slice(href.indexOf(",") + 1));
  const original: Config = JSON.parse(exported);
  const issued = original.permissions.at(-1)!;
  const effectivePermissions = [
    ...original.permissions.slice(0, -1),
    { ...issued, revokedAt: "2026-12-04T11:00:00.000Z" },
  ];
  const file = new File([exported], "before-revocation.json", { type: "application/json" });
  fireEvent.change(screen.getByTestId("permission-revoked-at"), {
    target: { value: "2026-12-04T14:00" },
  });
  await events.click(screen.getByTestId(/^permission-revoke-/));
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-12-04T15:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();

  await events.upload(screen.getByTestId("import-input"), file);
  expect(await screen.findByTestId(`import-preview-kept-${issued.id}`)).toHaveTextContent(
    "2026-12-04 14:00",
  );
  expect(screen.queryByTestId(`import-preview-changed-${issued.id}`)).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  await events.click(await screen.findByTestId("import-confirm"));
  expect(await screen.findByTestId("import-status")).toHaveTextContent(
    "Конфигурация загружена. Ранее отозванные разрешения не восстановлены: 1",
  );
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-12-04T15:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();

  const independentChange = {
    ...original,
    services: original.services.map((service) =>
      service.id === "ledger" ? { ...service, name: "Финансы" } : service,
    ),
  };
  await events.upload(
    screen.getByTestId("import-input"),
    new File([exportConfig(independentChange)], "edited.json", { type: "application/json" }),
  );
  expect(await screen.findByTestId(`import-preview-kept-${issued.id}`)).toBeVisible();
  expect(screen.getByText("Имя — Учёт → Финансы")).toBeVisible();
  await events.click(screen.getByTestId("import-confirm"));
  const afterHref = screen.getByTestId("export-link").getAttribute("href")!;
  expect(JSON.parse(decodeURIComponent(afterHref.slice(afterHref.indexOf(",") + 1)))).toEqual({
    version: 4,
    ...independentChange,
    permissions: effectivePermissions,
  });
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-12-04T13:59" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-12-04T14:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();

  initialApp.unmount();
  localStorage.removeItem(STORAGE_KEY);
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );
  await events.selectOptions(screen.getByTestId("user-select"), "anna");
  await events.selectOptions(screen.getByTestId("service-select"), "repository");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-12-04T15:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  await events.upload(screen.getByTestId("import-input"), file);
  expect(await screen.findByTestId(`import-preview-added-${issued.id}`)).toHaveTextContent(
    "repository",
  );
  expect(screen.queryByTestId(`import-preview-kept-${issued.id}`)).not.toBeInTheDocument();
  await events.click(screen.getByTestId("import-confirm"));
  expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
  const restoredHref = screen.getByTestId("export-link").getAttribute("href")!;
  expect(decodeURIComponent(restoredHref.slice(restoredHref.indexOf(",") + 1))).toBe(exported);
});

it.each([
  ["форма", "удаление"],
  ["форма", "импорт"],
  ["файл", "удаление"],
  ["файл", "импорт"],
])("сохраняет отзыв (%s) после операции %s и перезагрузки", async (origin, removal) => {
  vi.stubEnv("TZ", "Europe/Moscow");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T12:00:00Z"));
  const events = userEvent.setup();
  const mount = () =>
    render(
      <MantineProvider>
        <App />
      </MantineProvider>,
    );
  let app = mount();
  const exportText = () => {
    const href = screen.getByTestId("export-link").getAttribute("href")!;
    return decodeURIComponent(href.slice(href.indexOf(",") + 1));
  };
  const uploadText = async (text: string) => {
    await events.upload(
      screen.getByTestId("import-input"),
      new File([text], "config.json", { type: "application/json" }),
    );
    await events.click(await screen.findByTestId("import-confirm"));
    await screen.findByTestId("import-status");
  };
  const candidate = JSON.parse(exportText());
  candidate.permissions = [
    {
      ...candidate.permissions[0],
      serviceId: "repository",
      startsAt: "2026-12-04T07:00:00.000Z",
      expiresAt: "2026-12-04T15:00:00.000Z",
    },
  ];
  const before = JSON.stringify(candidate);
  if (origin === "файл") candidate.permissions[0].revokedAt = "2026-12-04T11:00:00.000Z";
  await uploadText(JSON.stringify(candidate));
  if (origin === "форма") {
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-12-04T14:00" },
    });
    await events.click(screen.getByTestId("permission-revoke-p1"));
  }
  const effective = JSON.parse(exportText());
  expect(effective.version).toBe(4);
  expect(effective.permissions[0].revokedAt).toBe("2026-12-04T11:00:00.000Z");
  let removalPreview: string | undefined;
  if (removal === "удаление") await events.click(screen.getByTestId("permission-remove-p1"));
  else {
    await events.upload(
      screen.getByTestId("import-input"),
      new File([JSON.stringify({ ...candidate, permissions: [] })], "empty.json", {
        type: "application/json",
      }),
    );
    removalPreview = (await screen.findByTestId("import-preview-removed-p1")).textContent;
    await events.click(screen.getByTestId("import-confirm"));
  }
  expect(removalPreview?.includes("Память об отзыве сохранится")).toBe(
    removal === "импорт" ? true : undefined,
  );
  const withoutPermission = JSON.parse(exportText());
  expect(withoutPermission.permissions).toEqual([]);
  expect(withoutPermission).not.toHaveProperty("revocations");
  expect(withoutPermission).not.toHaveProperty("storageVersion");
  await uploadText(JSON.stringify(withoutPermission));
  app.unmount();
  app = mount();
  await events.upload(
    screen.getByTestId("import-input"),
    new File([before], "before-revocation.json", { type: "application/json" }),
  );
  expect(await screen.findByTestId("import-preview-added-p1")).toHaveTextContent("Сохранён отзыв");
  expect(screen.queryByTestId("import-preview-kept-p1")).not.toBeInTheDocument();
  await events.click(screen.getByTestId("import-confirm"));
  expect(screen.getByTestId("import-status")).toHaveTextContent("не восстановлены: 1");
  await events.selectOptions(screen.getByTestId("user-select"), "anna");
  await events.selectOptions(screen.getByTestId("service-select"), "repository");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-12-04T15:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  expect(JSON.parse(exportText()).permissions[0].revokedAt).toBe("2026-12-04T11:00:00.000Z");
  app.unmount();
});

it("объясняет усиление отзыва, обычный успех и конфликт без диалога", async () => {
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );
  const events = userEvent.setup();
  const exported = () => {
    const href = screen.getByTestId("export-link").getAttribute("href")!;
    return JSON.parse(decodeURIComponent(href.slice(href.indexOf(",") + 1)));
  };
  const initial = exported();
  const timed = {
    ...initial,
    permissions: [
      {
        ...initial.permissions[0],
        startsAt: "2026-12-04T07:00:00.000Z",
        expiresAt: "2026-12-04T15:00:00.000Z",
        revokedAt: "2026-12-04T09:00:00.000Z",
      },
    ],
  };
  const upload = async (file: unknown) =>
    events.upload(
      screen.getByTestId("import-input"),
      new File([JSON.stringify(file)], "config.json", { type: "application/json" }),
    );
  await upload(timed);
  await events.click(await screen.findByTestId("import-confirm"));
  expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
  await upload({
    ...timed,
    permissions: [{ ...timed.permissions[0], revokedAt: "2026-12-04T12:00:00.000Z" }],
  });
  await events.click(await screen.findByTestId("import-confirm"));
  expect(await screen.findByTestId("import-status")).toHaveTextContent(
    "Ранее отозванные разрешения не восстановлены: 1",
  );
  const effective = exported();
  await upload(effective);
  await events.click(await screen.findByTestId("import-confirm"));
  expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
  await upload(initial);
  expect(await screen.findByTestId("import-error")).toHaveTextContent("p1");
  expect(screen.getByTestId("import-error")).toHaveTextContent(
    "бессрочный снимок конфликтует с известным отзывом",
  );
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(exported()).toEqual(effective);
});

it.each(["group", "user"] as const)(
  "после подтверждения v3 сохраняет единственный независимый источник %s и различает выдачи с одним ID",
  async (type) => {
    const events = userEvent.setup();
    render(
      <MantineProvider>
        <App />
      </MantineProvider>,
    );
    const before: Config = {
      ...seedConfig,
      permissions: [
        ...seedConfig.permissions,
        {
          id: "p6",
          issuanceId: "без-поля-в-v3",
          subject: { type: "user", id: "anna" },
          serviceId: "repository",
          startsAt: "2026-03-01T00:00:00.000Z",
          expiresAt: "2026-03-31T00:00:00.000Z",
        },
        {
          id: "p7",
          issuanceId: "соседняя-без-поля-в-v3",
          subject: { type, id: type === "group" ? "accounting" : "anna" },
          serviceId: "repository",
          startsAt: "2026-03-02T00:00:00.000Z",
          expiresAt: "2026-03-30T00:00:00.000Z",
        },
      ],
    };
    const oldFile = JSON.stringify({ version: 3, ...legacyConfig(before) });
    const upload = (text: string) =>
      events.upload(
        screen.getByTestId("import-input"),
        new File([text], "config.json", { type: "application/json" }),
      );
    const confirm = async () => events.click(await screen.findByTestId("import-confirm"));
    const exported = (): Config => {
      const href = screen.getByTestId("export-link").getAttribute("href")!;
      return JSON.parse(decodeURIComponent(href.slice(href.indexOf(",") + 1)));
    };
    const sources = () => within(screen.getByTestId("access-sources")).getAllByRole("listitem");
    await upload(oldFile);
    await confirm();
    const original = exported();
    const issued = original.permissions[5];
    expect(issued.issuanceId).toMatch(/^legacy:/);
    await events.selectOptions(screen.getByTestId("user-select"), "anna");
    await events.selectOptions(screen.getByTestId("service-select"), "repository");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-15T12:00" },
    });
    expect(sources()).toHaveLength(2);
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-03-10T12:00" },
    });
    await events.click(screen.getByTestId("permission-revoke-p6"));

    await upload(oldFile);
    expect(await screen.findByTestId("import-preview-kept-p6")).toBeVisible();
    await confirm();
    expect(screen.getByTestId("import-status")).toHaveTextContent("не восстановлены: 1");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(sources()).toHaveLength(1);
    expect(sources()[0]).toHaveTextContent(
      type === "group" ? "Группа «Бухгалтерия»" : "Прямое разрешение",
    );
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "revoked");
    expect(screen.getByTestId("explanation-item-p7")).toHaveAttribute("data-status", "active");
    expect(exported().permissions).toEqual(
      original.permissions.map((p) =>
        p.id === "p6" ? { ...issued, revokedAt: new Date("2026-03-10T12:00").toISOString() } : p,
      ),
    );

    const next = {
      ...original,
      permissions: original.permissions.map((p) =>
        p.id === "p6" ? { ...issued, issuanceId: "new:independent" } : p,
      ),
    };
    await upload(exportConfig(next));
    const preview = within(await screen.findByTestId("import-preview"));
    const row = preview.getByTestId("import-preview-changed-p6");
    expect(preview.getAllByTestId(/^import-preview-(added|removed|changed|kept)-/)).toEqual([row]);
    expect(row).toHaveTextContent("Идентификатор выдачи");
    expect(row).toHaveTextContent("другая выдача");
    expect(sources()).toHaveLength(1);
    await confirm();
    expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(sources()).toHaveLength(2);
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "active");
    expect(exported().permissions).toEqual(next.permissions);
  },
);
