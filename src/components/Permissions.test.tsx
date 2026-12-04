import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Config } from "../app";
import { legacyConfig } from "../app/__fixtures__/legacy-config";
import { exportConfig, parseConfigFile } from "../app/config-file";
import { seedConfig } from "../app/seed";
import { STORAGE_KEY } from "../app/storage";
import { App } from "./App";

afterEach(() => vi.unstubAllEnvs());

const renderApp = () =>
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );

const pickAccess = async (user: string, service: string) => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), user);
  await events.selectOptions(screen.getByTestId("service-select"), service);
};

const selectImportFile = async (text: string) => {
  const file = new File([text], "config.json", { type: "application/json" });
  await userEvent.setup().upload(screen.getByTestId("import-input"), file);
};

const upload = async (text: string) => {
  await selectImportFile(text);
  await userEvent.setup().click(await screen.findByTestId("import-confirm"));
};

const readExport = (): Config => {
  const href = screen.getByTestId("export-link").getAttribute("href") ?? "";
  return JSON.parse(decodeURIComponent(href.slice(href.indexOf(",") + 1)));
};

const temporaryConfig = (): Config => ({
  ...seedConfig,
  permissions: [
    ...seedConfig.permissions,
    {
      id: "p6",
      issuanceId: "test:p6",
      subject: { type: "user", id: "anna" },
      serviceId: "mail",
      startsAt: new Date("2026-03-01T09:00").toISOString(),
      expiresAt: new Date("2026-03-15T09:00").toISOString(),
    },
    {
      id: "p7",
      issuanceId: "test:p7",
      subject: { type: "user", id: "boris" },
      serviceId: "ledger",
      startsAt: new Date("2026-03-01T09:00").toISOString(),
      expiresAt: new Date("2026-03-15T09:00").toISOString(),
    },
  ],
});

describe("объяснение импортированной конфигурации", () => {
  it("объясняет все разрешения v1 как бессрочные активные на прошлый и будущий моменты", async () => {
    renderApp();
    await upload(JSON.stringify({ version: 1, ...legacyConfig(seedConfig) }));
    expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    await pickAccess("anna", "ledger");
    for (const value of ["2020-01-01T00:00", "2040-01-01T00:00"]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      const rows = within(screen.getByTestId("access-explanation")).getAllByTestId(
        /^explanation-item-/,
      );
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row).toHaveAttribute("data-status", "active");
        expect(row).toHaveTextContent("действует");
        expect(row).toHaveTextContent("Бессрочно");
      }
      expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(2);
    }
  });
  it("показывает точные даты v4 и сохраняет объяснение при ошибочном импорте", async () => {
    vi.stubEnv("TZ", "Europe/Moscow");
    const config = temporaryConfig();
    config.permissions = config.permissions.map((p) =>
      p.id === "p6" && p.startsAt !== undefined
        ? { ...p, revokedAt: "2026-03-06T09:00:12.345Z" }
        : p,
    );
    renderApp();
    await upload(exportConfig(config));
    await pickAccess("anna", "mail");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-07T00:00" },
    });
    const explanation = screen.getByTestId("access-explanation").textContent;
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "revoked");
    expect(screen.getByTestId("explanation-item-p6")).toHaveTextContent(
      "2026-03-06 12:00:12.345 (Europe/Moscow, UTC+03:00)",
    );
    const saved = localStorage.getItem(STORAGE_KEY);
    for (const invalid of [{ revokedAt: null }, { serviceId: "missing" }]) {
      await selectImportFile(
        JSON.stringify({
          version: 4,
          ...config,
          permissions: config.permissions.map((p) => (p.id === "p6" ? { ...p, ...invalid } : p)),
        }),
      );
      expect(screen.getByTestId("import-error")).toBeInTheDocument();
      expect(screen.getByTestId("access-explanation").textContent).toBe(explanation);
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    }
  });
  it.each(["сотрудник", "сервис"])(
    "обновляет объяснение при смене членства и убирает контейнер, если удалён %s",
    async (removed) => {
      const config: Config = {
        ...seedConfig,
        permissions: [
          { ...temporaryConfig().permissions[5], subject: { type: "group", id: "accounting" } },
        ],
      };
      renderApp();
      await upload(exportConfig(config));
      await pickAccess("anna", "mail");
      fireEvent.change(screen.getByTestId("evaluation-time"), {
        target: { value: "2026-03-05T00:00" },
      });
      expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "active");
      const noMembership = {
        ...config,
        users: config.users.map((u) => (u.id === "anna" ? { ...u, groupIds: [] } : u)),
      };
      await upload(exportConfig(noMembership));
      expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-05T00:00");
      expect(screen.queryByTestId("explanation-item-p6")).not.toBeInTheDocument();
      expect(screen.getByTestId("access-explanation")).toHaveTextContent(
        "Разрешений для этой пары нет",
      );
      await upload(
        exportConfig(
          removed === "сотрудник"
            ? { ...noMembership, users: noMembership.users.filter(({ id }) => id !== "anna") }
            : {
                ...noMembership,
                services: noMembership.services.filter(({ id }) => id !== "mail"),
                permissions: [],
              },
        ),
      );
      expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
      expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    },
  );
});

describe("досрочный отзыв в интерфейсе", () => {
  it("обновляет объяснение после изменения срока, выдачи, отзыва и удаления", async () => {
    localStorage.setItem(STORAGE_KEY, exportConfig(temporaryConfig()));
    renderApp();
    const events = userEvent.setup();
    await pickAccess("anna", "mail");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-06T00:00" },
    });
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "active");
    await events.click(screen.getByTestId("permission-edit-p6"));
    fireEvent.change(screen.getByTestId("permission-edit-starts-at"), {
      target: { value: "2026-03-10T00:00" },
    });
    await events.click(screen.getByRole("button", { name: "Сохранить срок" }));
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "pending");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    await events.selectOptions(
      screen.getByLabelText("Группа сотрудников для выдачи"),
      "accounting",
    );
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "group:accounting");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "mail");
    await events.click(screen.getByTestId("permission-add"));
    const groupId = readExport().permissions.at(-1)!.id;
    expect(screen.getByTestId(`explanation-item-${groupId}`)).toHaveAttribute(
      "data-status",
      "active",
    );
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-12T00:00" },
    });
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(2);
    await events.click(screen.getByTestId("permission-revoke-p6"));
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "revoked");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);
    await events.click(screen.getByTestId("permission-remove-p6"));
    expect(screen.queryByTestId("explanation-item-p6")).not.toBeInTheDocument();
    expect(screen.getByTestId(`explanation-item-${groupId}`)).toHaveAttribute(
      "data-status",
      "active",
    );
    await events.selectOptions(screen.getByTestId("user-select"), "boris");
    expect(screen.queryByTestId(`explanation-item-${groupId}`)).not.toBeInTheDocument();
    expect(screen.getByTestId("explanation-item-p5")).toHaveAttribute("data-status", "active");
  });
  it("оставляет прямой доступ и объясняет отзыв разрешения группы", async () => {
    const config = temporaryConfig();
    config.permissions.push({
      ...config.permissions[5],
      id: "group-timed",
      issuanceId: "test:group-timed",
      subject: { type: "group", id: "accounting" },
    });
    localStorage.setItem(STORAGE_KEY, exportConfig(config));
    renderApp();
    await pickAccess("anna", "mail");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-06T00:00" },
    });
    await userEvent.setup().click(screen.getByTestId("permission-revoke-group-timed"));
    expect(screen.getByTestId("explanation-item-group-timed")).toHaveAttribute(
      "data-status",
      "revoked",
    );
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "active");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);
  });
  it("блокирует редактор после раннего отзыва до начала и после окончания интервала", async () => {
    const config = temporaryConfig();
    config.permissions = config.permissions.map((p) =>
      p.id === "p6" && p.startsAt !== undefined
        ? { ...p, revokedAt: new Date("2026-02-28T00:00").toISOString() }
        : p,
    );
    localStorage.setItem(STORAGE_KEY, exportConfig(config));
    renderApp();
    for (const [value, status] of [
      ["2026-02-28T12:00", "Ещё не началось"],
      ["2026-03-20T00:00", "Срок истёк"],
    ]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(
        within(screen.getByTestId("permission-item-p6")).getByText(status),
      ).toBeInTheDocument();
      expect(screen.getByTestId("permission-edit-p6")).toBeDisabled();
      expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
    }
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-02-27T00:00" },
    });
    expect(screen.getByTestId("permission-edit-p6")).toBeEnabled();
    expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
  });
  it("показывает истёкший срок и отметку будущего отзыва между окончанием и отзывом", async () => {
    localStorage.setItem(STORAGE_KEY, exportConfig(temporaryConfig()));
    renderApp();
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-03-20T09:00" },
    });
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
    await pickAccess("anna", "mail");
    const row = screen.getByTestId("permission-item-p6");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-15T08:59" },
    });
    expect(within(row).getByText("Действует")).toBeInTheDocument();
    expect(row).toHaveTextContent("Момент отзыва: 2026-03-20 09:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    for (const [value, status] of [
      ["2026-03-15T09:00", "Срок истёк"],
      ["2026-03-17T09:00", "Срок истёк"],
      ["2026-03-20T09:00", "Срок истёк"],
    ]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(within(row).getByText(status)).toBeInTheDocument();
      expect(row).toHaveTextContent("Момент отзыва: 2026-03-20 09:00");
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
      expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    }
  });
  it("после отзыва выдаёт независимый точный повтор и блокирует следующий дубль", async () => {
    localStorage.setItem(STORAGE_KEY, exportConfig(temporaryConfig()));
    renderApp();
    const events = userEvent.setup();
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-06T00:00" },
    });
    await events.click(screen.getByTestId("permission-revoke-p6"));
    const revoked = readExport().permissions;
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "user:anna");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "mail");
    fireEvent.change(screen.getByTestId("permission-starts-at"), {
      target: { value: "2026-03-01T09:00" },
    });
    fireEvent.change(screen.getByTestId("permission-expires-at"), {
      target: { value: "2026-03-15T09:00" },
    });
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
    const granted = readExport().permissions;
    const saved = localStorage.getItem(STORAGE_KEY);
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent("Это разрешение уже выдано");
    expect(readExport().permissions).toEqual(granted);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    const permissions = readExport().permissions;
    expect(permissions).toHaveLength(revoked.length + 1);
    expect(permissions.slice(0, -1)).toEqual(revoked);
    expect(permissions.at(-1)).toEqual({
      id: expect.any(String),
      issuanceId: expect.any(String),
      subject: { type: "user", id: "anna" },
      serviceId: "mail",
      startsAt: new Date("2026-03-01T09:00").toISOString(),
      expiresAt: new Date("2026-03-15T09:00").toISOString(),
    });
    await pickAccess("anna", "mail");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);
  });
  it.each(["импорт", "localStorage"])(
    "читает v2 через %s, позволяет отозвать и восстанавливает доступ по времени после перезагрузки",
    async (source) => {
      const previous = JSON.stringify({ version: 2, ...legacyConfig(temporaryConfig()) });
      const parsed = parseConfigFile(previous);
      if (!parsed.ok) throw new Error(parsed.errors.join("; "));
      const config = parsed.config;
      if (source === "localStorage") localStorage.setItem(STORAGE_KEY, previous);
      const view = renderApp();
      if (source === "импорт") {
        await upload(previous);
      }
      expect(screen.queryByTestId("import-status")?.textContent).toBe(
        source === "импорт" ? "Конфигурация заменена" : undefined,
      );
      const saved = localStorage.getItem(STORAGE_KEY)!;
      expect(source === "импорт" ? JSON.parse(saved).config : saved).toEqual(
        source === "импорт" ? JSON.parse(exportConfig(config)) : previous,
      );
      expect(readExport().permissions).toEqual(config.permissions);
      expect(screen.getByTestId("permission-revoke-p6")).toBeEnabled();
      expect(screen.queryByTestId("permission-revoke-p1")).not.toBeInTheDocument();
      await pickAccess("anna", "mail");
      fireEvent.change(screen.getByTestId("evaluation-time"), {
        target: { value: "2026-03-06T00:00" },
      });
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
      expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение отозвано");
      const expected = config.permissions.map((p) =>
        p.id === "p6" ? { ...p, revokedAt: new Date("2026-03-06T00:00").toISOString() } : p,
      );
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).config).toEqual({
        version: 4,
        ...config,
        permissions: expected,
      });
      view.unmount();
      renderApp();
      expect(readExport().permissions).toEqual(expected);
      expect(screen.getByTestId("permission-item-p6")).toBeInTheDocument();
      expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
      await pickAccess("anna", "mail");
      fireEvent.change(screen.getByTestId("evaluation-time"), {
        target: { value: "2026-03-05T23:59" },
      });
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
      for (const value of ["2026-03-06T00:00", "2026-03-07T00:00"]) {
        fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
        expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
        expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
      }
    },
  );
  it("переносит отзыв из Москвы в UTC через экспорт и импорт без сдвига доступа", async () => {
    vi.stubEnv("TZ", "Europe/Moscow");
    localStorage.setItem(STORAGE_KEY, exportConfig(temporaryConfig()));
    const view = renderApp();
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-03-06T12:00" },
    });
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
    expect(screen.getByTestId("permission-item-p6")).toHaveTextContent(
      "Момент отзыва: 2026-03-06 12:00",
    );
    const exported = readExport();
    expect(exported.permissions.find(({ id }) => id === "p6")?.revokedAt).toBe(
      "2026-03-06T09:00:00.000Z",
    );
    await pickAccess("anna", "mail");
    for (const [value, result] of [
      ["2026-03-06T11:59", "Доступ есть"],
      ["2026-03-06T12:00", "Доступа нет"],
    ]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(screen.getByTestId("access-result")).toHaveTextContent(result);
    }
    view.unmount();
    localStorage.clear();
    vi.stubEnv("TZ", "UTC");
    renderApp();
    await upload(JSON.stringify(exported));
    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(screen.getByTestId("permission-item-p6")).toHaveTextContent(
      "Момент отзыва: 2026-03-06 09:00",
    );
    expect(readExport()).toEqual(exported);
    await pickAccess("anna", "mail");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-06T08:59" },
    });
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    for (const value of ["2026-03-06T09:00", "2026-03-06T09:01"]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
      expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    }
  });
  it.each(
    ["p1", "p6", "p7"].flatMap((id) => ["", "2026-03-08T02:30"].map((value) => ({ id, value }))),
  )(
    "открывает редактор $id при некорректном времени «$value», блокируя только сохранение",
    async ({ id, value }) => {
      // В Нью-Йорке 02:30 пропущено при переходе на летнее время.
      vi.stubEnv("TZ", "America/New_York");
      const config = temporaryConfig();
      config.permissions = config.permissions.map((p) =>
        p.id === "p7" && p.startsAt !== undefined
          ? { ...p, revokedAt: new Date("2026-03-06T00:00").toISOString() }
          : p,
      );
      localStorage.setItem(STORAGE_KEY, exportConfig(config));
      renderApp();
      const saved = localStorage.getItem(STORAGE_KEY);
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(screen.getByTestId("evaluation-time")).toHaveValue(value);
      expect(screen.getByTestId(`permission-edit-${id}`)).toBeEnabled();
      await userEvent.setup().click(screen.getByTestId(`permission-edit-${id}`));
      expect(screen.getByTestId("permission-editor")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Сохранить срок" })).toBeDisabled();
      expect(within(screen.getByTestId("permission-editor")).getByRole("alert")).toHaveTextContent(
        "Укажите корректный момент проверки",
      );
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    },
  );
  it("переносит отзыв через экспорт, импорт и перезагрузку, атомарно отклоняя ошибочный файл", async () => {
    localStorage.setItem(STORAGE_KEY, exportConfig(temporaryConfig()));
    const view = renderApp();
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-03-06T00:00" },
    });
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
    const exported = readExport();
    const saved = localStorage.getItem(STORAGE_KEY);
    await selectImportFile(
      JSON.stringify({
        ...exported,
        permissions: exported.permissions.map((p) =>
          p.id === "p7" ? { ...p, revokedAt: null } : p,
        ),
      }),
    );
    expect(await screen.findByTestId("import-error")).toHaveTextContent(
      "отзыв требует временное разрешение",
    );
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    expect(readExport()).toEqual(exported);
    await upload(JSON.stringify(exported));
    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    view.unmount();
    renderApp();
    expect(readExport()).toEqual(exported);
    expect(screen.getByTestId("permission-revoked-at")).toHaveValue("");
    await pickAccess("anna", "mail");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-05T23:59" },
    });
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    for (const value of ["2026-03-06T00:00", "2026-03-07T00:00"]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
      expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    }
    await upload(JSON.stringify({ version: 1, ...legacyConfig(seedConfig) }));
    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(screen.queryAllByTestId(/^permission-revoke-/)).toHaveLength(0);
    await pickAccess("anna", "ledger");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });
  it("удаляет отозванную и обычную записи, сохраняя независимую группу", async () => {
    const config = temporaryConfig();
    config.permissions = config.permissions.map((p) =>
      p.id === "p6" ? { ...p, serviceId: "ledger" } : p,
    );
    localStorage.setItem(STORAGE_KEY, exportConfig(config));
    renderApp();
    await pickAccess("anna", "ledger");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-06T00:00" },
    });
    const events = userEvent.setup();
    await events.click(screen.getByTestId("permission-revoke-p6"));
    await events.click(screen.getByTestId("permission-remove-p6"));
    await events.click(screen.getByTestId("permission-remove-p1"));
    expect(screen.queryByTestId("permission-item-p6")).not.toBeInTheDocument();
    expect(screen.queryByTestId("permission-item-p1")).not.toBeInTheDocument();
    expect(readExport().permissions).toEqual(
      config.permissions.filter(({ id }) => id !== "p6" && id !== "p1"),
    );
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
    expect(screen.getByTestId("access-sources")).not.toHaveTextContent("Прямое разрешение");
  });
  it("сохраняет черновик при наступлении отзыва и позволяет сохранить после возврата в прошлое", async () => {
    localStorage.setItem(STORAGE_KEY, exportConfig(temporaryConfig()));
    renderApp();
    const events = userEvent.setup();
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-05T00:00" },
    });
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-03-06T00:00" },
    });
    await events.click(screen.getByTestId("permission-revoke-p6"));
    await events.click(screen.getByTestId("permission-edit-p6"));
    fireEvent.change(screen.getByTestId("permission-edit-expires-at"), {
      target: { value: "2026-03-20T09:00" },
    });
    const saved = localStorage.getItem(STORAGE_KEY);
    for (const value of ["2026-03-06T00:00", "2026-03-07T00:00", "2026-03-20T00:00", ""]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(screen.getByRole("button", { name: "Сохранить срок" })).toBeDisabled();
      expect(screen.getByTestId("permission-edit-p6")).toHaveProperty("disabled", value !== "");
      expect(screen.getByTestId("permission-edit-expires-at")).toHaveValue("2026-03-20T09:00");
      expect(within(screen.getByTestId("permission-editor")).getByRole("alert")).toHaveTextContent(
        value ? "момент отзыва уже наступил" : "Укажите корректный момент проверки",
      );
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    }
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-05T23:59" },
    });
    expect(screen.getByRole("button", { name: "Сохранить срок" })).toBeEnabled();
    await events.click(screen.getByRole("button", { name: "Сохранить срок" }));
    expect(screen.queryByTestId("permission-editor")).not.toBeInTheDocument();
    expect(readExport().permissions.find(({ id }) => id === "p6")).toMatchObject({
      expiresAt: new Date("2026-03-20T09:00").toISOString(),
      revokedAt: new Date("2026-03-06T00:00").toISOString(),
    });
    await events.click(screen.getByTestId("permission-edit-p6"));
    fireEvent.change(screen.getByTestId("permission-edit-starts-at"), { target: { value: "" } });
    fireEvent.change(screen.getByTestId("permission-edit-expires-at"), { target: { value: "" } });
    await events.click(screen.getByRole("button", { name: "Сохранить срок" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Разрешение с отзывом нельзя сделать бессрочным",
    );
  });
  it.each(["group", "direct"] as const)(
    "сохраняет независимый источник %s после прямого отзыва",
    async (kind) => {
      const config = temporaryConfig();
      const direct = config.permissions.find(({ id }) => id === "p6")!;
      config.permissions.push({
        ...direct,
        id: "other",
        issuanceId: "test:other",
        subject:
          kind === "group" ? { type: "group", id: "accounting" } : { type: "user", id: "anna" },
      });
      localStorage.setItem(STORAGE_KEY, exportConfig(config));
      renderApp();
      await pickAccess("anna", "mail");
      fireEvent.change(screen.getByTestId("evaluation-time"), {
        target: { value: "2026-03-06T00:00" },
      });
      await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      const sources = screen.getByTestId("access-sources");
      expect(within(sources).getAllByRole("listitem")).toHaveLength(1);
      expect(sources).toHaveTextContent(
        kind === "group" ? "Группа «Бухгалтерия»" : "Прямое разрешение",
      );
    },
  );
  it("отзыв единственного разрешения группы закрывает доступ её участнику", async () => {
    const config = temporaryConfig();
    config.permissions = config.permissions.map((p) =>
      p.id === "p6" ? { ...p, subject: { type: "group", id: "accounting" } } : p,
    );
    localStorage.setItem(STORAGE_KEY, exportConfig(config));
    renderApp();
    await pickAccess("anna", "mail");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-05T00:00" },
    });
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-03-06T00:00" },
    });
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-06T00:00" },
    });
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });
  it("показывает доступ до пятницы и отметку отзыва при просмотре прошлого", async () => {
    localStorage.setItem(STORAGE_KEY, exportConfig(temporaryConfig()));
    renderApp();
    await pickAccess("anna", "mail");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-05T23:59" },
    });
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-03-06T00:00" },
    });
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
    const row = screen.getByTestId("permission-item-p6");
    expect(row).toHaveTextContent("Момент отзыва: 2026-03-06 00:00");
    expect(row).toHaveTextContent("Действует");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    for (const value of ["2026-03-06T00:00", "2026-03-07T00:00", "2026-03-20T00:00"]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
      expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
      expect(
        within(row).getByText(value === "2026-03-20T00:00" ? "Срок истёк" : "Отозвано"),
      ).toBeInTheDocument();
    }
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-05T23:59" },
    });
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(row).toHaveTextContent("Момент отзыва: 2026-03-06 00:00");
  });
  it("пустое поле отзывает по последнему времени проверки, а ошибка сохраняет данные", async () => {
    localStorage.setItem(STORAGE_KEY, exportConfig(temporaryConfig()));
    renderApp();
    const events = userEvent.setup();
    const saved = localStorage.getItem(STORAGE_KEY);
    fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value: "" } });
    await events.click(screen.getByTestId("permission-revoke-p6"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent("Укажите корректный момент");
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    expect(screen.getByTestId("permission-revoke-p6")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-04T00:00" },
    });
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-06T00:00" },
    });
    await events.click(screen.getByTestId("permission-revoke-p6"));
    expect(readExport().permissions.find(({ id }) => id === "p6")?.revokedAt).toBe(
      new Date("2026-03-06T00:00").toISOString(),
    );
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-05T00:00" },
    });
    expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
  });
  it("использует одно поле для двух отзывов, сохраняет строки и прежнее удаление", async () => {
    const config = temporaryConfig();
    localStorage.setItem(STORAGE_KEY, exportConfig(config));
    renderApp();
    expect(screen.queryByTestId("permission-revoke-p1")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("permission-revoked-at")).toHaveLength(1);
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-03-06T00:00" },
    });
    const events = userEvent.setup();
    for (const id of ["p6", "p7"]) {
      await events.click(screen.getByTestId(`permission-revoke-${id}`));
      expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение отозвано");
      expect(screen.getByTestId(`permission-item-${id}`)).toBeInTheDocument();
      expect(screen.queryByTestId(`permission-revoke-${id}`)).not.toBeInTheDocument();
      expect(screen.getByTestId(`permission-remove-${id}`)).toBeInTheDocument();
    }
    expect(readExport().permissions).toEqual(
      config.permissions.map((p) =>
        p.id === "p6" || p.id === "p7"
          ? { ...p, revokedAt: new Date("2026-03-06T00:00").toISOString() }
          : p,
      ),
    );
  });
});

describe("редактирование разрешений", () => {
  it("сохраняет выданный и изменённый сроки после перезагрузки без изменения остальных данных", async () => {
    const view = renderApp();
    const events = userEvent.setup();
    await events.selectOptions(
      screen.getByLabelText("Группа сотрудников для выдачи"),
      "accounting",
    );
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "user:anna");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "mail");
    fireEvent.change(screen.getByTestId("permission-starts-at"), {
      target: { value: "2026-03-01T09:00" },
    });
    fireEvent.change(screen.getByTestId("permission-expires-at"), {
      target: { value: "2026-03-15T09:00" },
    });
    await events.click(screen.getByTestId("permission-add"));
    const added = readExport().permissions.at(-1)!;
    await events.click(screen.getByTestId(`permission-edit-${added.id}`));
    fireEvent.change(screen.getByTestId("permission-edit-expires-at"), {
      target: { value: "2026-03-20T09:00" },
    });
    await events.click(screen.getByRole("button", { name: "Сохранить срок" }));
    expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveValue("accounting");
    expect(screen.getByTestId("permission-subject-select")).toHaveValue("user:anna");
    expect(screen.getByTestId("permission-service-select")).toHaveValue("mail");
    const expected = {
      version: 4,
      ...seedConfig,
      permissions: [
        ...seedConfig.permissions,
        { ...added, expiresAt: new Date(2026, 2, 20, 9).toISOString() },
      ],
    };
    expect(readExport()).toEqual(expected);
    view.unmount();
    renderApp();
    expect(readExport()).toEqual(expected);
    expect(screen.getByTestId(`permission-item-${added.id}`)).toHaveTextContent("2026-03-20 09:00");
    await pickAccess("anna", "mail");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-19T09:00" },
    });
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });
  it("сохраняет истёкшую запись и показывает статус на выбранный момент", () => {
    const timed = {
      ...seedConfig,
      permissions: [
        {
          ...seedConfig.permissions[0],
          startsAt: new Date(2026, 2, 1, 9).toISOString(),
          expiresAt: new Date(2026, 2, 15, 9).toISOString(),
        },
        ...seedConfig.permissions.slice(1),
      ],
    };
    const saved = exportConfig(timed);
    localStorage.setItem(STORAGE_KEY, saved);
    renderApp();
    for (const [value, status] of [
      ["2026-03-01T08:59", "Ещё не началось"],
      ["2026-03-01T09:00", "Действует"],
      ["2026-03-15T09:00", "Срок истёк"],
      ["2026-03-15T08:59", "Действует"],
    ]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(screen.getByTestId("permission-item-p1")).toHaveTextContent(status);
      expect(screen.getByTestId("permission-item-p1")).toHaveTextContent("2026-03-01 09:00");
      expect(screen.getByTestId("permission-item-p1")).toHaveTextContent("2026-03-15 09:00");
      expect(screen.getByTestId("permission-item-p2")).toHaveTextContent("Бессрочно");
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    }
    expect(screen.getByText(/Статусы на момент проверки/)).toBeInTheDocument();
  });
  it("сохраняет точность, отменяет черновик и закрывает редактор после импорта", async () => {
    const precise = {
      ...seedConfig,
      permissions: [
        {
          ...seedConfig.permissions[0],
          startsAt: "2026-03-01T09:00:12.345Z",
          expiresAt: "2026-03-15T09:00:56.789Z",
        },
        ...seedConfig.permissions.slice(1),
      ],
    };
    const saved = exportConfig(precise);
    localStorage.setItem(STORAGE_KEY, saved);
    renderApp();
    const events = userEvent.setup();
    await events.click(screen.getByTestId("permission-edit-p1"));
    await events.click(screen.getByRole("button", { name: "Сохранить срок" }));
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    await events.click(screen.getByTestId("permission-edit-p1"));
    fireEvent.change(screen.getByTestId("permission-edit-expires-at"), {
      target: { value: "2027-01-01T12:00" },
    });
    await events.click(screen.getByRole("button", { name: "Отменить" }));
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    await events.click(screen.getByTestId("permission-edit-p1"));
    await upload(saved);
    await screen.findByTestId("import-status");
    expect(screen.queryByTestId("permission-editor")).not.toBeInTheDocument();
  });
  it("не сохраняет ошибочный срок и дубликат из редактора", async () => {
    const timed = {
      ...seedConfig,
      permissions: [
        ...seedConfig.permissions,
        {
          ...seedConfig.permissions[0],
          id: "timed",
          issuanceId: "test:timed",
          startsAt: new Date(2026, 2, 1, 9).toISOString(),
          expiresAt: new Date(2026, 2, 15, 9).toISOString(),
        },
      ],
    };
    const saved = exportConfig(timed);
    localStorage.setItem(STORAGE_KEY, saved);
    renderApp();
    const events = userEvent.setup();
    await events.click(screen.getByTestId("permission-edit-p1"));
    fireEvent.change(screen.getByTestId("permission-edit-starts-at"), {
      target: { value: "2026-03-01T09:00" },
    });
    await events.click(screen.getByRole("button", { name: "Сохранить срок" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Укажите обе границы срока");
    fireEvent.change(screen.getByTestId("permission-edit-expires-at"), {
      target: { value: "2026-03-15T09:00" },
    });
    await events.click(screen.getByRole("button", { name: "Сохранить срок" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Это разрешение уже выдано");
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    expect(readExport()).toEqual({ version: 4, ...timed });
  });
  it("редактирует срок выбранного разрешения и возвращает бессрочность", async () => {
    renderApp();
    const events = userEvent.setup();
    await pickAccess("anna", "ledger");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-16T09:00" },
    });
    await events.click(screen.getByTestId("permission-edit-p1"));
    fireEvent.change(screen.getByTestId("permission-edit-starts-at"), {
      target: { value: "2026-03-01T09:00" },
    });
    fireEvent.change(screen.getByTestId("permission-edit-expires-at"), {
      target: { value: "2026-03-15T09:00" },
    });
    await events.click(screen.getByRole("button", { name: "Сохранить срок" }));
    expect(screen.queryByTestId("permission-editor")).not.toBeInTheDocument();
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);
    expect(readExport().permissions[0]).toEqual({
      ...seedConfig.permissions[0],
      startsAt: new Date(2026, 2, 1, 9).toISOString(),
      expiresAt: new Date(2026, 2, 15, 9).toISOString(),
    });
    await events.click(screen.getByTestId("permission-edit-p1"));
    fireEvent.change(screen.getByTestId("permission-edit-expires-at"), {
      target: { value: "2026-03-20T09:00" },
    });
    await events.click(screen.getByRole("button", { name: "Сохранить срок" }));
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(2);
    await events.click(screen.getByTestId("permission-edit-p1"));
    fireEvent.change(screen.getByTestId("permission-edit-starts-at"), { target: { value: "" } });
    fireEvent.change(screen.getByTestId("permission-edit-expires-at"), { target: { value: "" } });
    await events.click(screen.getByRole("button", { name: "Сохранить срок" }));
    expect(readExport()).toEqual({ version: 4, ...seedConfig });
  });
  it.each(["user:anna", "group:accounting"])(
    "выдаёт временное разрешение %s рядом с постоянным",
    async (subject) => {
      renderApp();
      await pickAccess("anna", "ledger");
      fireEvent.change(screen.getByTestId("evaluation-time"), {
        target: { value: "2026-03-01T09:00" },
      });
      const events = userEvent.setup();
      await events.selectOptions(
        screen.getByLabelText("Группа сотрудников для выдачи"),
        "accounting",
      );
      await events.selectOptions(screen.getByTestId("permission-subject-select"), subject);
      await events.selectOptions(screen.getByTestId("permission-service-select"), "ledger");
      fireEvent.change(screen.getByTestId("permission-starts-at"), {
        target: { value: "2026-03-01T09:00" },
      });
      fireEvent.change(screen.getByTestId("permission-expires-at"), {
        target: { value: "2026-03-15T09:00" },
      });
      await events.click(screen.getByTestId("permission-add"));
      expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
      expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-01T09:00");
      expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(3);
      const created = readExport().permissions.at(-1)!;
      expect(created.startsAt).toBe(new Date(2026, 2, 1, 9).toISOString());
      expect(created.expiresAt).toBe(new Date(2026, 2, 15, 9).toISOString());
      const saved = localStorage.getItem(STORAGE_KEY);
      await events.click(screen.getByTestId("permission-add"));
      expect(screen.getByTestId("permission-message")).toHaveTextContent(
        "Это разрешение уже выдано",
      );
      fireEvent.change(screen.getByTestId("permission-expires-at"), { target: { value: "" } });
      await events.click(screen.getByTestId("permission-add"));
      expect(screen.getByTestId("permission-message")).toHaveTextContent(
        "Укажите обе границы срока",
      );
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    },
  );
  it("без группы предлагает всех сотрудников, включая сотрудника без групп, но не всех сразу", () => {
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        users: [...seedConfig.users, { id: "guest", name: "Гость", groupIds: [] }],
      }),
    );
    renderApp();
    expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveDisplayValue("Не выбрана");
    expect(
      within(screen.getByLabelText("Кому выдать"))
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual([
      "Не выбрано",
      "Анна Белова",
      "Борис Каримов",
      "Вера Лисицына",
      "Гость",
      "Группа «Бухгалтерия»",
      "Группа «Разработка»",
      "Группа «Поддержка»",
    ]);
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("");
    expect(screen.getByTestId("permission-add")).toBeDisabled();
  });

  it.each([
    { recipient: "user:anna", permission: "Анна Белова: Почта" },
    { recipient: "group:accounting", permission: "Группа «Бухгалтерия»: Почта" },
  ])(
    "после перезагрузки сохраняет разрешение «$permission» и возвращает оба полных списка",
    async ({ recipient, permission }) => {
      const first = renderApp();
      const events = userEvent.setup();
      await events.selectOptions(
        screen.getByLabelText("Группа сотрудников для проверки"),
        "support",
      );
      await events.selectOptions(
        screen.getByLabelText("Группа сотрудников для выдачи"),
        "accounting",
      );
      await events.selectOptions(screen.getByLabelText("Кому выдать"), recipient);
      await events.selectOptions(screen.getByLabelText("К какому сервису"), "mail");
      await events.click(screen.getByTestId("permission-add"));
      first.unmount();
      renderApp();
      expect(screen.getByText(permission)).toBeInTheDocument();
      expect(screen.getByLabelText("Группа сотрудников для проверки")).toHaveDisplayValue(
        "Все группы",
      );
      expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveDisplayValue(
        "Не выбрана",
      );
      expect(screen.getByLabelText("Кому выдать")).toHaveValue("");
      expect(
        screen.queryByRole("option", { name: "Все сотрудники группы" }),
      ).not.toBeInTheDocument();
      expect(within(screen.getByLabelText("Сотрудник")).getAllByRole("option")).toHaveLength(4);
      expect(within(screen.getByLabelText("Кому выдать")).getAllByRole("option")).toHaveLength(7);
    },
  );

  it.each(["user:boris", "group:support"])(
    "при активных фильтрах удаляет один источник, сохраняя остальные данные и получателя %s",
    async (recipient) => {
      renderApp();
      const events = userEvent.setup();
      await events.selectOptions(
        screen.getByLabelText("Группа сотрудников для проверки"),
        "accounting",
      );
      await pickAccess("Анна Белова", "Учёт");
      await events.selectOptions(screen.getByLabelText("Группа сотрудников для выдачи"), "support");
      await events.selectOptions(screen.getByLabelText("Кому выдать"), recipient);
      await events.click(screen.getByTestId("permission-remove-p1"));
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
      expect(screen.getByTestId("access-sources")).not.toHaveTextContent("Прямое разрешение");
      expect(screen.getByLabelText("Группа сотрудников для проверки")).toHaveValue("accounting");
      expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveValue("support");
      expect(screen.getByLabelText("Сотрудник")).toHaveValue("anna");
      expect(screen.getByLabelText("Кому выдать")).toHaveValue(recipient);
      const expected = exportConfig({
        ...seedConfig,
        permissions: seedConfig.permissions.slice(1),
      });
      expect(decodeURIComponent(screen.getByTestId("export-link").getAttribute("href") ?? "")).toBe(
        `data:application/json;charset=utf-8,${expected}`,
      );
    },
  );

  it("выдаёт временное разрешение именованной группе при пустом фильтре", async () => {
    renderApp();
    const events = userEvent.setup();
    const recipients = screen.getByLabelText("Кому выдать");
    const initial = readExport();
    await events.selectOptions(screen.getByLabelText("К какому сервису"), "Почта");
    const start = "2026-03-01T09:00";
    const end = "2026-03-15T09:00";
    fireEvent.change(screen.getByTestId("permission-starts-at"), { target: { value: start } });
    fireEvent.change(screen.getByTestId("permission-expires-at"), { target: { value: end } });
    await events.selectOptions(recipients, "Группа «Бухгалтерия»");
    expect(readExport()).toEqual(initial);
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveValue("");
    expect(readExport().permissions).toEqual([
      ...seedConfig.permissions,
      {
        id: expect.any(String),
        issuanceId: expect.any(String),
        subject: { type: "group", id: "accounting" },
        serviceId: "mail",
        startsAt: new Date(start).toISOString(),
        expiresAt: new Date(end).toISOString(),
      },
    ]);
    await pickAccess("Анна Белова", "Почта");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-15T08:59" },
    });
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    const sources = within(screen.getByTestId("access-sources")).getAllByRole("listitem");
    expect(sources).toHaveLength(1);
    expect(sources[0]).toHaveTextContent("Группа «Бухгалтерия»");
    fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value: end } });
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  });

  it("требует повторного выбора группы через фильтр и распознаёт дубликат прямой выдачи", async () => {
    renderApp();
    const events = userEvent.setup();
    const recipients = screen.getByLabelText("Кому выдать");
    const service = screen.getByLabelText("К какому сервису");
    const filter = screen.getByLabelText("Группа сотрудников для выдачи");
    const grant = screen.getByTestId("permission-add");
    const start = screen.getByTestId("permission-starts-at");
    const end = screen.getByTestId("permission-expires-at");
    await events.selectOptions(recipients, "Группа «Бухгалтерия»");
    await events.selectOptions(service, "Почта");
    fireEvent.change(start, { target: { value: "2026-03-01T09:00" } });
    fireEvent.change(end, { target: { value: "2026-03-15T09:00" } });
    await events.click(grant);
    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
    const granted = readExport();

    await events.selectOptions(filter, "Бухгалтерия");
    expect(recipients).toHaveValue("");
    expect(service).toHaveDisplayValue("Почта");
    expect(start).toHaveValue("2026-03-01T09:00");
    expect(end).toHaveValue("2026-03-15T09:00");
    expect(grant).toBeDisabled();
    await events.selectOptions(recipients, "Все сотрудники группы");
    await events.click(grant);
    expect(screen.getByTestId("permission-message")).toHaveTextContent("Это разрешение уже выдано");
    expect(readExport()).toEqual(granted);

    await events.selectOptions(filter, "Не выбрана");
    expect(recipients).toHaveValue("");
    await events.selectOptions(recipients, "Группа «Бухгалтерия»");
    await events.selectOptions(filter, "Поддержка");
    expect(recipients).toHaveValue("");
    expect(service).toHaveDisplayValue("Почта");
    expect(start).toHaveValue("2026-03-01T09:00");
    expect(end).toHaveValue("2026-03-15T09:00");
    expect(grant).toBeDisabled();
    await events.selectOptions(filter, "Не выбрана");
    expect(recipients).toHaveValue("");
    expect(within(recipients).getByRole("option", { name: "Группа «Бухгалтерия»" })).toBeVisible();
  });

  it("выдаёт одно групповое разрешение без прямых разрешений участникам и без дублей", async () => {
    const config = {
      ...seedConfig,
      users: [
        seedConfig.users[0],
        { ...seedConfig.users[1], groupIds: ["support", "accounting"] },
        seedConfig.users[2],
      ],
    };
    localStorage.setItem(STORAGE_KEY, exportConfig(config));
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(
      screen.getByLabelText("Группа сотрудников для выдачи"),
      "accounting",
    );
    await events.selectOptions(screen.getByLabelText("Кому выдать"), "Все сотрудники группы");
    await events.selectOptions(screen.getByLabelText("К какому сервису"), "mail");
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByText("Группа «Бухгалтерия»: Почта")).toBeInTheDocument();
    const granted = readExport();
    expect(granted).toEqual({
      version: 4,
      ...config,
      permissions: [
        ...config.permissions,
        {
          id: expect.any(String),
          issuanceId: expect.any(String),
          subject: { type: "group", id: "accounting" },
          serviceId: "mail",
        },
      ],
    });
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("group:accounting");
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent("уже выдано");
    expect(readExport()).toEqual(granted);
    await pickAccess("Анна Белова", "Почта");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
  });

  it.each(["support", ""])(
    "при смене группы на «%s» сбрасывает всех участников, сохраняет сервис и не восстанавливает выбор",
    async (nextGroup) => {
      renderApp();
      const events = userEvent.setup();
      const filter = screen.getByLabelText("Группа сотрудников для выдачи");
      const recipients = screen.getByLabelText("Кому выдать");
      await events.selectOptions(filter, "accounting");
      await events.selectOptions(recipients, "Все сотрудники группы");
      await events.selectOptions(screen.getByLabelText("К какому сервису"), "mail");
      await events.selectOptions(filter, "accounting");
      expect(recipients).toHaveValue("group:accounting");
      expect(screen.getByTestId("permission-add")).toBeEnabled();
      await events.selectOptions(filter, nextGroup);
      expect(screen.getByTestId("permission-add")).toBeDisabled();
      expect(recipients).toHaveValue("");
      expect(screen.getByLabelText("К какому сервису")).toHaveValue("mail");
      await events.click(screen.getByTestId("permission-add"));
      expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(5);
      await events.selectOptions(filter, "accounting");
      expect(recipients).toHaveValue("");
      expect(screen.getByTestId("permission-add")).toBeDisabled();
    },
  );

  it("выдаёт разрешение выбранному участнику, сохраняет выбор и не создаёт дубль", async () => {
    const config = {
      ...seedConfig,
      users: [
        { ...seedConfig.users[0], groupIds: ["accounting", "support"] },
        ...seedConfig.users.slice(1),
      ],
    };
    localStorage.setItem(STORAGE_KEY, exportConfig(config));
    renderApp();
    const events = userEvent.setup();
    const filter = screen.getByLabelText("Группа сотрудников для выдачи");
    await events.selectOptions(filter, "accounting");
    await events.selectOptions(screen.getByLabelText("Кому выдать"), "user:anna");
    await events.selectOptions(screen.getByLabelText("К какому сервису"), "mail");
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByText("Анна Белова: Почта")).toBeInTheDocument();
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(6);
    expect(readExport()).toEqual({
      version: 4,
      ...config,
      permissions: [
        ...config.permissions,
        {
          id: expect.any(String),
          issuanceId: expect.any(String),
          subject: { type: "user", id: "anna" },
          serviceId: "mail",
        },
      ],
    });
    expect(filter).toHaveValue("accounting");
    await events.selectOptions(filter, "support");
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("user:anna");
    await events.selectOptions(filter, "");
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("user:anna");
    expect(screen.getByLabelText("К какому сервису")).toHaveValue("mail");
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent("уже выдано");
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(6);
  });

  it("запрещает выдачу скрытому сотруднику и не восстанавливает его при сбросе фильтра", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByLabelText("Кому выдать"), "user:anna");
    await events.selectOptions(screen.getByLabelText("К какому сервису"), "mail");
    const filter = screen.getByLabelText("Группа сотрудников для выдачи");
    await events.selectOptions(filter, "support");
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("");
    expect(screen.getByLabelText("К какому сервису")).toHaveValue("mail");
    expect(screen.getByTestId("permission-add")).toBeDisabled();
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(5);
    await events.selectOptions(filter, "");
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("");
    expect(screen.getByTestId("permission-add")).toBeDisabled();
  });

  it("объясняет пустую группу и позволяет выдать разрешение группе", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        groups: [...seedConfig.groups, { id: "archive", name: "Архив" }],
      }),
    );
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByLabelText("Группа сотрудников для выдачи"), "archive");
    expect(screen.getByText("В этой группе нет сотрудников")).toBeInTheDocument();
    expect(
      within(screen.getByLabelText("Кому выдать"))
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Не выбрано", "Все сотрудники группы"]);
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("");
    await events.selectOptions(screen.getByLabelText("Кому выдать"), "Все сотрудники группы");
    await events.selectOptions(screen.getByLabelText("К какому сервису"), "mail");
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByText("Группа «Архив»: Почта")).toBeInTheDocument();
  });

  it("предлагает всех участников выбранной группы и её сотрудников независимо от проверки", async () => {
    renderApp();
    const events = userEvent.setup();
    const accessFilter = screen.getByLabelText("Группа сотрудников для проверки");
    const grantFilter = screen.getByLabelText("Группа сотрудников для выдачи");
    const recipients = screen.getByLabelText("Кому выдать");
    expect(grantFilter).toHaveValue("");
    await events.selectOptions(accessFilter, "accounting");
    await pickAccess("Анна Белова", "Учёт");
    await events.selectOptions(grantFilter, "support");
    expect(
      within(recipients)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Не выбрано", "Все сотрудники группы", "Борис Каримов"]);
    expect(recipients).toHaveValue("");
    expect(accessFilter).toHaveValue("accounting");
    expect(screen.getByLabelText("Сотрудник")).toHaveValue("anna");
    await events.selectOptions(recipients, "Все сотрудники группы");
    await events.selectOptions(accessFilter, "development");
    expect(grantFilter).toHaveValue("support");
    expect(recipients).toHaveValue("group:support");
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(5);
  });

  it("показывает все разрешения конфигурации", () => {
    renderApp();

    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
    expect(screen.getByTestId("permission-item-p3")).toHaveTextContent("Борис Каримов");
    expect(screen.getByTestId("permission-item-p3")).toHaveTextContent("Репозиторий");
  });

  it("добавляет разрешение, и расчёт сразу его учитывает", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "Вера Лисицына");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    await events.click(screen.getByTestId("permission-add"));
    await pickAccess("Вера Лисицына", "Учёт");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });

  it("сообщает о повторной выдаче и не создаёт дубль", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "Анна Белова");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    await events.click(screen.getByTestId("permission-add"));

    expect(screen.getByTestId("permission-message")).toHaveTextContent("уже выдано");
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
  });

  it("удаление одного разрешения сохраняет независимый источник доступа", async () => {
    renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p1"));
    await pickAccess("Анна Белова", "Учёт");

    expect(screen.queryByTestId("permission-item-p1")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
    expect(screen.getByTestId("access-sources")).not.toHaveTextContent("Прямое разрешение");
  });

  it("изменения переживают перезагрузку страницы", async () => {
    const first = renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p3"));
    first.unmount();
    renderApp();

    expect(screen.queryByTestId("permission-item-p3")).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(4);
  });
});

describe("импорт конфигурации", () => {
  it("при проверке прошлого убирает групповой источник после импорта нового состава группы", async () => {
    const timed: Config = {
      ...seedConfig,
      permissions: [
        {
          ...seedConfig.permissions[1],
          startsAt: new Date(2020, 2, 1, 9).toISOString(),
          expiresAt: new Date(2020, 2, 15, 9).toISOString(),
        },
      ],
    };
    localStorage.setItem(STORAGE_KEY, exportConfig(timed));
    renderApp();
    await pickAccess("anna", "ledger");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2020-03-10T12:00" },
    });
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");

    const imported = {
      ...timed,
      users: timed.users.map((user) => (user.id === "anna" ? { ...user, groupIds: [] } : user)),
    };
    await upload(exportConfig(imported));

    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(screen.getByTestId("user-select")).toHaveValue("anna");
    expect(screen.getByTestId("service-select")).toHaveValue("ledger");
    expect(screen.getByTestId("evaluation-time")).toHaveValue("2020-03-10T12:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    expect(readExport()).toEqual({ version: 4, ...imported });
  });

  it("сохраняет все данные при ошибке срока и читает v1 на любой выбранный момент", async () => {
    const saved = exportConfig(seedConfig);
    localStorage.setItem(STORAGE_KEY, saved);
    renderApp();
    await pickAccess("anna", "ledger");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2020-01-01T12:00" },
    });
    const before = readExport();
    const broken = JSON.parse(saved);
    broken.permissions[0].startsAt = "2026-03-01T09:00:00Z";
    await selectImportFile(JSON.stringify(broken));
    expect(await screen.findByTestId("import-error")).toHaveTextContent("permissions[0]:");
    expect(readExport()).toEqual(before);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    await upload(JSON.stringify({ version: 1, ...legacyConfig(seedConfig) }));
    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(screen.getByTestId("evaluation-time")).toHaveValue("2020-01-01T12:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2040-01-01T12:00" },
    });
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    await userEvent.setup().click(screen.getByTestId("permission-remove-p1"));
    expect(screen.getByTestId("evaluation-time")).toHaveValue("2040-01-01T12:00");
  });
  it.each([
    {
      name: "других участников",
      users: [{ id: "new", name: "Новый сотрудник", groupIds: ["accounting"] }],
      names: ["Новый сотрудник"],
    },
    { name: "пустую группу", users: [], names: [] },
  ])(
    "сохраняет выбор всех при импорте $name и выдаёт разрешение той же группе",
    async ({ users, names }) => {
      renderApp();
      const events = userEvent.setup();
      await events.selectOptions(
        screen.getByLabelText("Группа сотрудников для выдачи"),
        "accounting",
      );
      await events.selectOptions(screen.getByLabelText("Кому выдать"), "Все сотрудники группы");
      await events.selectOptions(screen.getByLabelText("К какому сервису"), "mail");
      const imported = { ...seedConfig, users, permissions: [] };
      await upload(exportConfig(imported));
      await screen.findByTestId("import-status");
      expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveValue("accounting");
      expect(screen.getByLabelText("Кому выдать")).toHaveValue("group:accounting");
      expect(screen.getByLabelText("К какому сервису")).toHaveValue("mail");
      expect(
        within(screen.getByLabelText("Кому выдать"))
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["Не выбрано", "Все сотрудники группы", ...names]);
      expect(screen.getByTestId("permission-add")).toBeEnabled();
      await events.click(screen.getByTestId("permission-add"));
      expect(readExport()).toEqual({
        version: 4,
        ...imported,
        permissions: [
          {
            id: expect.any(String),
            issuanceId: expect.any(String),
            subject: { type: "group", id: "accounting" },
            serviceId: "mail",
          },
        ],
      });
    },
  );

  it("предоставляет новому участнику доступ через ранее выданное групповое разрешение", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(
      screen.getByLabelText("Группа сотрудников для выдачи"),
      "accounting",
    );
    await events.selectOptions(screen.getByLabelText("Кому выдать"), "Все сотрудники группы");
    await events.selectOptions(screen.getByLabelText("К какому сервису"), "mail");
    await events.click(screen.getByTestId("permission-add"));
    const granted = readExport();
    await upload(
      exportConfig({
        ...granted,
        users: [...granted.users, { id: "new", name: "Новый сотрудник", groupIds: ["accounting"] }],
      }),
    );
    await screen.findByTestId("import-status");
    await events.selectOptions(
      screen.getByLabelText("Группа сотрудников для проверки"),
      "accounting",
    );
    await pickAccess("Новый сотрудник", "Почта");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
    expect(screen.getByTestId("access-sources")).not.toHaveTextContent("Прямое разрешение");
    expect(readExport().permissions).toEqual(granted.permissions);
  });

  it.each(["user:boris", "group:support"])(
    "при ошибке импорта сохраняет получателя %s, оба фильтра и конфигурацию",
    async (recipient) => {
      const saved = exportConfig(seedConfig);
      localStorage.setItem(STORAGE_KEY, saved);
      renderApp();
      const events = userEvent.setup();
      await events.selectOptions(
        screen.getByLabelText("Группа сотрудников для проверки"),
        "accounting",
      );
      await pickAccess("Анна Белова", "Учёт");
      await events.selectOptions(screen.getByLabelText("Группа сотрудников для выдачи"), "support");
      await events.selectOptions(screen.getByLabelText("Кому выдать"), recipient);
      await events.selectOptions(screen.getByLabelText("К какому сервису"), "mail");
      const broken: Config = {
        ...seedConfig,
        permissions: [
          {
            id: "broken",
            issuanceId: "test:broken",
            subject: { type: "user", id: "missing" },
            serviceId: "mail",
          },
        ],
      };
      await selectImportFile(JSON.stringify({ version: 1, ...legacyConfig(broken) }));
      await screen.findByTestId("import-error");
      expect(screen.getByLabelText("Группа сотрудников для проверки")).toHaveValue("accounting");
      expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveValue("support");
      expect(screen.getByLabelText("Сотрудник")).toHaveValue("anna");
      expect(screen.getByLabelText("Кому выдать")).toHaveValue(recipient);
      expect(screen.getByLabelText("Сервис")).toHaveValue("ledger");
      expect(screen.getByLabelText("К какому сервису")).toHaveValue("mail");
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
      expect(readExport()).toEqual(JSON.parse(saved));
    },
  );

  it("очищает выбор при пустом импорте и не восстанавливает удалённого сотрудника", async () => {
    renderApp();
    const events = userEvent.setup();
    for (const label of ["Группа сотрудников для проверки", "Группа сотрудников для выдачи"]) {
      await events.selectOptions(screen.getByLabelText(label), "accounting");
    }
    await pickAccess("Анна Белова", "Учёт");
    await events.selectOptions(screen.getByLabelText("Кому выдать"), "user:anna");
    await events.selectOptions(screen.getByLabelText("К какому сервису"), "ledger");
    await upload(exportConfig({ users: [], groups: [], services: [], permissions: [] }));
    await screen.findByTestId("import-status");
    for (const label of [
      "Группа сотрудников для проверки",
      "Группа сотрудников для выдачи",
      "Сотрудник",
      "Кому выдать",
      "Сервис",
      "К какому сервису",
    ]) {
      const field = screen.getByLabelText(label);
      expect(field).toHaveValue("");
      expect(within(field).getAllByRole("option")).toHaveLength(1);
    }
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    expect(screen.getByTestId("permission-add")).toBeDisabled();
    await upload(exportConfig(seedConfig));
    await within(screen.getByLabelText("Сотрудник")).findByRole("option", { name: "Анна Белова" });
    expect(screen.getByLabelText("Сотрудник")).toHaveValue("");
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("");
  });

  it("сбрасывает удалённый сервис в обеих формах и требует выбрать его заново", async () => {
    renderApp();
    const events = userEvent.setup();
    await pickAccess("Анна Белова", "Учёт");
    await events.selectOptions(screen.getByLabelText("Кому выдать"), "user:anna");
    await events.selectOptions(screen.getByLabelText("К какому сервису"), "ledger");
    await upload(exportConfig({ ...seedConfig, services: [], permissions: [] }));
    await screen.findByTestId("import-status");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    expect(screen.getByTestId("permission-add")).toBeDisabled();
    expect(screen.getByLabelText("Сотрудник")).toHaveValue("anna");
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("user:anna");
    await upload(exportConfig(seedConfig));
    await within(screen.getByLabelText("Сервис")).findByRole("option", { name: "Учёт" });
    expect(screen.getByLabelText("Сервис")).toHaveValue("");
    expect(screen.getByLabelText("К какому сервису")).toHaveValue("");
    expect(screen.getByTestId("permission-add")).toBeDisabled();
  });

  it("сохраняет именованную группу после подтверждения переименования и сбрасывает после удаления", async () => {
    renderApp();
    const events = userEvent.setup();
    const recipients = screen.getByLabelText("Кому выдать");
    const service = screen.getByLabelText("К какому сервису");
    const filter = screen.getByLabelText("Группа сотрудников для выдачи");
    const grant = screen.getByTestId("permission-add");
    await events.selectOptions(recipients, "Группа «Бухгалтерия»");
    await events.selectOptions(service, "Почта");
    const renamed = {
      ...seedConfig,
      groups: seedConfig.groups.map((group) =>
        group.id === "accounting" ? { ...group, name: "Финансы" } : group,
      ),
      users: seedConfig.users.map((user) => ({ ...user, groupIds: [] })),
    };
    await selectImportFile(exportConfig(renamed));
    const confirm = await screen.findByTestId("import-confirm");
    expect(recipients).toHaveDisplayValue("Группа «Бухгалтерия»");
    await events.click(confirm);
    expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(recipients).toHaveValue("group:accounting");
    expect(recipients).toHaveDisplayValue("Группа «Финансы»");
    expect(filter).toHaveValue("");
    expect(service).toHaveDisplayValue("Почта");
    expect(grant).toBeEnabled();

    await upload(exportConfig({ ...renamed, groups: [], permissions: [] }));
    expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(recipients).toHaveValue("");
    expect(service).toHaveDisplayValue("Почта");
    expect(filter).toHaveValue("");
    expect(grant).toBeDisabled();
    await upload(exportConfig(seedConfig));
    expect(within(recipients).getByRole("option", { name: "Группа «Бухгалтерия»" })).toBeVisible();
    expect(recipients).toHaveValue("");
    expect(grant).toBeDisabled();
  });

  it("сбрасывает удалённую группу-получателя и не восстанавливает её после следующего импорта", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(
      screen.getByLabelText("Группа сотрудников для выдачи"),
      "accounting",
    );
    await events.selectOptions(screen.getByLabelText("Кому выдать"), "Все сотрудники группы");
    await events.selectOptions(screen.getByLabelText("К какому сервису"), "ledger");
    await upload(exportConfig({ ...seedConfig, users: [], groups: [], permissions: [] }));
    await screen.findByTestId("import-status");
    expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveDisplayValue("Не выбрана");
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("");
    expect(screen.queryByRole("option", { name: "Все сотрудники группы" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("К какому сервису")).toHaveValue("ledger");
    expect(screen.getByTestId("permission-add")).toBeDisabled();
    await upload(exportConfig(seedConfig));
    await within(screen.getByLabelText("Группа сотрудников для выдачи")).findByRole("option", {
      name: "Бухгалтерия",
    });
    expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveDisplayValue("Не выбрана");
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("");
    expect(screen.getByTestId("permission-add")).toBeDisabled();
  });

  it("возвращает все группы при удалении фильтра и сохраняет допустимый выбор", async () => {
    renderApp();
    const events = userEvent.setup();
    for (const label of ["Группа сотрудников для проверки", "Группа сотрудников для выдачи"]) {
      await events.selectOptions(screen.getByLabelText(label), "accounting");
    }
    await pickAccess("Анна Белова", "Учёт");
    await events.selectOptions(screen.getByLabelText("Кому выдать"), "user:anna");
    await events.selectOptions(screen.getByLabelText("К какому сервису"), "ledger");
    await upload(
      exportConfig({
        ...seedConfig,
        groups: seedConfig.groups.slice(1),
        users: [{ ...seedConfig.users[0], groupIds: [] }, ...seedConfig.users.slice(1)],
        permissions: [seedConfig.permissions[0]],
      }),
    );
    await screen.findByTestId("import-status");
    expect(screen.getByLabelText("Группа сотрудников для проверки")).toHaveValue("");
    expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveValue("");
    expect(screen.getByLabelText("Сотрудник")).toHaveValue("anna");
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("user:anna");
    expect(screen.getByLabelText("Сервис")).toHaveValue("ledger");
    expect(screen.getByLabelText("К какому сервису")).toHaveValue("ledger");
    await upload(exportConfig(seedConfig));
    await within(screen.getByLabelText("Группа сотрудников для проверки")).findByRole("option", {
      name: "Бухгалтерия",
    });
    expect(screen.getByLabelText("Группа сотрудников для проверки")).toHaveValue("");
    expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveValue("");
  });

  it("сбрасывает скрытого после импорта сотрудника в обеих формах и не восстанавливает выбор", async () => {
    renderApp();
    const events = userEvent.setup();
    for (const label of ["Группа сотрудников для проверки", "Группа сотрудников для выдачи"]) {
      await events.selectOptions(screen.getByLabelText(label), "accounting");
    }
    await pickAccess("Анна Белова", "Учёт");
    await events.selectOptions(screen.getByLabelText("Кому выдать"), "user:anna");
    await events.selectOptions(screen.getByLabelText("К какому сервису"), "ledger");
    await upload(
      exportConfig({
        ...seedConfig,
        users: [{ ...seedConfig.users[0], groupIds: ["support"] }, ...seedConfig.users.slice(1)],
      }),
    );
    await screen.findByTestId("import-status");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    expect(screen.getByTestId("permission-add")).toBeDisabled();
    expect(screen.getByLabelText("Сервис")).toHaveValue("ledger");
    expect(screen.getByLabelText("К какому сервису")).toHaveValue("ledger");
    expect(screen.getByLabelText("Группа сотрудников для проверки")).toHaveValue("accounting");
    expect(screen.getByLabelText("Группа сотрудников для выдачи")).toHaveValue("accounting");
    await upload(exportConfig(seedConfig));
    expect(
      await within(screen.getByLabelText("Сотрудник")).findByRole("option", {
        name: "Анна Белова",
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Сотрудник")).toHaveValue("");
    expect(screen.getByLabelText("Кому выдать")).toHaveValue("");
    expect(screen.getByTestId("permission-add")).toBeDisabled();
  });

  const imported = {
    ...seedConfig,
    permissions: [seedConfig.permissions[4]],
  };

  it("заменяет конфигурацию целиком и сохраняет её в браузере", async () => {
    renderApp();
    await upload(exportConfig(imported));
    await screen.findByTestId("import-status");

    const items = screen.getAllByTestId(/^permission-item-/);
    expect(items).toHaveLength(1);
    expect(within(items[0]).getByText(/Поддержка/)).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).config).toEqual(
      JSON.parse(exportConfig(imported)),
    );
  });

  it("отвергает некорректный файл, показывает причину и не меняет конфигурацию", async () => {
    renderApp();
    const broken = JSON.parse(exportConfig(seedConfig));
    broken.permissions[0].serviceId = "vault";
    await selectImportFile(JSON.stringify(broken));

    expect(await screen.findByTestId("import-error")).toHaveTextContent(
      "permissions[0]: нет сервиса «vault»",
    );
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("после ошибки следующий корректный файл принимается и сообщение об ошибке уходит", async () => {
    renderApp();
    await selectImportFile("{oops");
    await screen.findByTestId("import-error");
    await upload(exportConfig(imported));

    await screen.findByTestId("import-status");
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  });
});

describe("экспорт конфигурации", () => {
  it("фильтрация сохраняет полный экспорт, хранилище и список разрешений", async () => {
    const saved = exportConfig(seedConfig);
    localStorage.setItem(STORAGE_KEY, saved);
    renderApp();
    const events = userEvent.setup();
    const href = screen.getByTestId("export-link").getAttribute("href");
    for (const group of ["support", "accounting", ""]) {
      for (const label of ["Группа сотрудников для проверки", "Группа сотрудников для выдачи"]) {
        await events.selectOptions(screen.getByLabelText(label), group);
      }
      if (group) {
        await events.selectOptions(screen.getByLabelText("Кому выдать"), "Все сотрудники группы");
      }
      expect(screen.getByTestId("export-link")).toHaveAttribute("href", href);
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
      expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(5);
    }
  });

  it("отдаёт текущую конфигурацию для скачивания в формате файла импорта", async () => {
    renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p5"));

    const href = screen.getByTestId("export-link").getAttribute("href") ?? "";
    const expected = {
      ...seedConfig,
      permissions: seedConfig.permissions.slice(0, 4),
    };
    expect(decodeURIComponent(href)).toBe(
      `data:application/json;charset=utf-8,${exportConfig(expected)}`,
    );
    expect(screen.getByTestId("export-link")).toHaveAttribute(
      "download",
      "access-policy-config.json",
    );
  });
});

it("без crypto.randomUUID выдаёт разрешение и создаёт независимую выдачу после отзыва", async ({
  onTestFinished,
}) => {
  vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  renderApp();
  const events = userEvent.setup();
  await pickAccess("anna", "mail");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-03-06T12:00" },
  });
  await events.selectOptions(screen.getByTestId("permission-subject-select"), "user:anna");
  await events.selectOptions(screen.getByTestId("permission-service-select"), "mail");
  fireEvent.change(screen.getByTestId("permission-starts-at"), {
    target: { value: "2026-03-01T09:00" },
  });
  fireEvent.change(screen.getByTestId("permission-expires-at"), {
    target: { value: "2026-03-15T09:00" },
  });
  const grant = screen.getByTestId("permission-add");
  const uuidV4 = /^new:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  await events.click(grant);
  expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
  const first = readExport().permissions.at(-1)!;
  expect(first.issuanceId).toMatch(uuidV4);
  await events.click(screen.getByTestId(`permission-revoke-${first.id}`));
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  const revoked = readExport().permissions;
  expect(revoked.at(-1)).toEqual({
    ...first,
    revokedAt: new Date("2026-03-06T12:00").toISOString(),
  });

  await events.click(grant);
  const permissions = readExport().permissions;
  expect(permissions.slice(0, -1)).toEqual(revoked);
  const second = permissions.at(-1)!;
  expect(second.issuanceId).toMatch(uuidV4);
  expect(second.issuanceId).not.toBe(first.issuanceId);
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
});
