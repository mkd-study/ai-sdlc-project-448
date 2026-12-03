import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { Config } from "../app";
import { exportConfig } from "../app/config-file";
import { seedConfig } from "../app/seed";
import { STORAGE_KEY } from "../app/storage";
import { App } from "./App";

afterEach(() => vi.unstubAllEnvs());

const mount = () =>
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );

const exportText = () => {
  const href = screen.getByTestId("export-link").getAttribute("href")!;
  return decodeURIComponent(href.slice(href.indexOf(",") + 1));
};

const jsonFile = (text: string) => new File([text], "config.json", { type: "application/json" });

type Events = ReturnType<typeof userEvent.setup>;
const selectFile = (events: Events, file: File) =>
  events.upload(screen.getByTestId("import-input"), file);
const confirm = async (events: Events) => events.click(await screen.findByTestId("import-confirm"));

it("показывает ровно три различия и меняет доступ Бориса только при подтверждении", async () => {
  mount();
  const events = userEvent.setup();
  const original: Config = JSON.parse(exportText());
  await events.selectOptions(screen.getByTestId("permission-subject-select"), "user:anna");
  await events.selectOptions(screen.getByTestId("permission-service-select"), "mail");
  await events.click(screen.getByTestId("permission-add"));
  await events.click(screen.getByTestId("permission-remove-p5"));
  await events.selectOptions(screen.getByTestId("user-select"), "boris");
  await events.selectOptions(screen.getByTestId("service-select"), "repository");
  const candidate = {
    ...original,
    permissions: original.permissions.map((p) => (p.id === "p3" ? { ...p, serviceId: "mail" } : p)),
  };
  await selectFile(events, jsonFile(exportConfig(candidate)));

  const preview = within(await screen.findByTestId("import-preview"));
  expect(
    preview
      .getAllByTestId(/^import-preview-(added|removed|changed|kept)-/)
      .map((row) => row.dataset.testid),
  ).toEqual(["import-preview-changed-p3", "import-preview-added-p5", "import-preview-removed-p6"]);
  expect(preview.getByTestId("import-preview-changed-p3")).toHaveTextContent(
    "Репозиторий (repository) → Почта (mail)",
  );
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");

  await confirm(events);
  expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
  expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(JSON.parse(exportText())).toEqual({ version: 4, ...candidate });
});

it("подставляет имена из соответствующей конфигурации и показывает различия справочников", async () => {
  vi.stubEnv("TZ", "UTC");
  localStorage.setItem(
    STORAGE_KEY,
    exportConfig({
      ...seedConfig,
      permissions: seedConfig.permissions.map((p) =>
        p.id === "p2"
          ? { ...p, startsAt: "2026-02-01T09:00:00.000Z", expiresAt: "2026-02-28T18:00:00.000Z" }
          : p,
      ),
    }),
  );
  mount();
  const events = userEvent.setup();
  const candidate: Config = {
    users: [{ id: "ira", name: "Ирина", groupIds: ["accounting"] }, seedConfig.users[0]],
    groups: [{ id: "accounting", name: "Финансы" }],
    services: [{ id: "wiki", name: "База знаний" }],
    permissions: [
      {
        id: "wiki-access",
        issuanceId: "new:wiki",
        subject: { type: "user", id: "ira" },
        serviceId: "wiki",
        startsAt: "2026-03-01T00:00:00.000Z",
        expiresAt: "2026-03-30T00:00:00.000Z",
      },
    ],
  };
  await selectFile(events, jsonFile(exportConfig(candidate)));
  const preview = within(await screen.findByTestId("import-preview"));
  expect(preview.getByTestId("import-preview-added-wiki-access")).toHaveTextContent(
    "Ирина (ira) · База знаний (wiki)",
  );
  expect(preview.getByTestId("import-preview-added-wiki-access")).toHaveTextContent(
    "2026-03-01 00:00 (UTC, UTC+00:00) → 2026-03-30 00:00 (UTC, UTC+00:00)",
  );
  expect(preview.getByTestId("import-preview-removed-p2")).toHaveTextContent(
    "Бухгалтерия (accounting) · Учёт (ledger)",
  );
  expect(preview.getByTestId("import-preview-removed-p2")).toHaveTextContent(
    "2026-02-01 09:00 (UTC, UTC+00:00) → 2026-02-28 18:00 (UTC, UTC+00:00)",
  );
  for (const heading of ["Разрешения", "Пользователи", "Группы", "Сервисы"]) {
    expect(preview.getByRole("heading", { name: heading })).toBeVisible();
  }
  expect(preview.getByText("Имя — Бухгалтерия → Финансы")).toBeVisible();
  expect(preview.getByText("Группы — Финансы (accounting)")).toBeVisible();
  expect(preview.getByText("Удалено · Репозиторий (repository)")).toBeVisible();
});

const pickRepositoryAccess = async (events: Events) => {
  await events.selectOptions(screen.getByTestId("user-select"), "boris");
  await events.selectOptions(screen.getByTestId("service-select"), "repository");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-03-15T12:00" },
  });
};

const savedRepository = (revokedAt?: string): Config => ({
  ...seedConfig,
  permissions: seedConfig.permissions.map((p) =>
    p.id === "p3"
      ? {
          ...p,
          startsAt: "2026-03-01T00:00:00.000Z",
          expiresAt: "2026-03-30T00:00:00.000Z",
          revokedAt,
        }
      : p,
  ),
});

it.each(["отмена", "перезагрузка"])(
  "сохраняет доступ, побайтный экспорт и все ключи при переходе %s",
  async (action) => {
    localStorage.setItem(STORAGE_KEY, exportConfig(savedRepository()));
    localStorage.setItem("другая-настройка", "сохранить");
    let app = mount();
    const events = userEvent.setup();
    await pickRepositoryAccess(events);
    const before = exportText();
    const saved = { ...localStorage };
    const assertUnchanged = () => {
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
      expect(exportText()).toBe(before);
      expect({ ...localStorage }).toEqual(saved);
    };
    const candidate = { ...seedConfig, permissions: [] };
    const file = jsonFile(exportConfig(candidate));
    await selectFile(events, file);
    expect(await screen.findByTestId("import-preview-removed-p3")).toBeVisible();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    assertUnchanged();

    if (action === "отмена") {
      await events.click(screen.getByTestId("import-cancel"));
    } else {
      app.unmount();
      app = mount();
      await pickRepositoryAccess(events);
    }
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    assertUnchanged();
    await selectFile(events, file);
    expect(await screen.findByTestId("import-preview-removed-p3")).toBeVisible();
  },
);

it("не запоминает отзыв из отменённого файла, даже если затем подтвердить ту же выдачу", async () => {
  const original = savedRepository();
  localStorage.setItem(STORAGE_KEY, exportConfig(original));
  mount();
  const events = userEvent.setup();
  await pickRepositoryAccess(events);
  const revoked = savedRepository("2026-03-05T00:00:00.000Z");
  await selectFile(events, jsonFile(exportConfig(revoked)));
  expect(await screen.findByTestId("import-preview-changed-p3")).toHaveTextContent("Отзыв");
  await events.click(screen.getByTestId("import-cancel"));

  const file = {
    ...original,
    services: original.services.map((s) => (s.id === "repository" ? { ...s, name: "Код" } : s)),
  };
  await selectFile(events, jsonFile(exportConfig(file)));
  await confirm(events);
  expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  expect(JSON.parse(exportText())).toEqual({ version: 4, ...file });
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ revocations: [] });
});

it("сбрасывает прежний предпросмотр при ошибке чтения и принимает следующий файл", async () => {
  localStorage.setItem(STORAGE_KEY, exportConfig(seedConfig));
  mount();
  const events = userEvent.setup();
  const before = exportText();
  const saved = { ...localStorage };
  await selectFile(events, jsonFile(exportConfig({ ...seedConfig, permissions: [] })));
  expect(await screen.findByTestId("import-preview")).toBeVisible();

  const unreadable = delayedFile();
  await selectFile(events, unreadable.file);
  expect(screen.getByText("Читаем файл…")).toBeVisible();
  expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-confirm")).not.toBeInTheDocument();
  await act(async () => {
    unreadable.reject(new Error("Ошибка чтения"));
  });
  expect(await screen.findByTestId("import-error")).toHaveTextContent("Не удалось прочитать файл");
  expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(exportText()).toBe(before);
  expect({ ...localStorage }).toEqual(saved);

  await selectFile(events, jsonFile(before));
  expect(await screen.findByTestId("import-preview-empty")).toHaveTextContent("Различий нет");
  expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  expect(screen.getByTestId("import-confirm")).toBeEnabled();
  expect(screen.getByTestId("import-cancel")).toBeEnabled();
  await confirm(events);
  expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
  expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
});

it("отбрасывает прежний предпросмотр после невалидного файла и показывает только сохранённый отзыв", async () => {
  const original = savedRepository();
  const revoked = savedRepository("2026-03-05T00:00:00.000Z");
  localStorage.setItem(STORAGE_KEY, exportConfig(revoked));
  mount();
  const events = userEvent.setup();
  const before = exportText();
  const saved = { ...localStorage };
  await selectFile(events, jsonFile(exportConfig({ ...original, permissions: [] })));
  expect(await screen.findByTestId("import-preview-removed-p3")).toHaveTextContent(
    "Память об отзыве сохранится",
  );
  const broken = {
    ...original,
    permissions: [{ ...original.permissions[0], serviceId: "missing" }],
  };
  await selectFile(events, jsonFile(exportConfig(broken)));
  expect(await screen.findByTestId("import-error")).toHaveTextContent("нет сервиса «missing»");
  expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(exportText()).toBe(before);
  expect({ ...localStorage }).toEqual(saved);

  await selectFile(events, jsonFile(exportConfig(original)));
  const preview = within(await screen.findByTestId("import-preview"));
  expect(preview.getAllByTestId(/^import-preview-(added|removed|changed|kept)-/)).toEqual([
    preview.getByTestId("import-preview-kept-p3"),
  ]);
  expect(preview.getByTestId("import-preview-kept-p3")).toHaveTextContent(
    "выдача не восстановит доступ",
  );
  expect(screen.queryByTestId("import-preview-empty")).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  await confirm(events);
  expect(exportText()).toBe(before);
  expect(screen.getByTestId("import-status")).toHaveTextContent(
    "Ранее отозванные разрешения не восстановлены: 1",
  );
});

it("просит выбрать файл повторно при удалении разрешения во время предпросмотра", async () => {
  mount();
  const events = userEvent.setup();
  const file = jsonFile(exportText());
  await selectFile(events, file);
  expect(await screen.findByTestId("import-preview")).toBeVisible();
  await events.click(screen.getByTestId("permission-remove-p3"));
  expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
  expect(screen.getByText("Конфигурация изменилась, выберите файл повторно")).toBeVisible();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  const applied: Config = JSON.parse(exportText());
  expect(applied.permissions.map((p) => p.id)).toEqual(["p1", "p2", "p4", "p5"]);
  await selectFile(events, file);
  expect(await screen.findByTestId("import-preview-added-p3")).toBeVisible();
  expect(
    screen.queryByText("Конфигурация изменилась, выберите файл повторно"),
  ).not.toBeInTheDocument();
});

const delayedFile = () => {
  const file = jsonFile("");
  let resolve!: (text: string) => void;
  let reject!: (error: Error) => void;
  const reading = new Promise<string>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  vi.spyOn(file, "text").mockReturnValue(reading);
  return { file, resolve, reject };
};

it("игнорирует результат чтения, завершившегося после сохранённой правки", async () => {
  mount();
  const events = userEvent.setup();
  const oldText = exportText();
  const pending = delayedFile();
  await selectFile(events, pending.file);
  expect(screen.getByText("Читаем файл…")).toBeVisible();
  await events.click(screen.getByTestId("permission-remove-p3"));
  const saved = { ...localStorage };
  const edited = exportText();
  expect(JSON.parse(edited).permissions.map((p: { id: string }) => p.id)).toEqual([
    "p1",
    "p2",
    "p4",
    "p5",
  ]);
  await act(async () => {
    pending.resolve(oldText);
  });
  expect(screen.getByText("Конфигурация изменилась, выберите файл повторно")).toBeVisible();
  expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(exportText()).toBe(edited);
  expect({ ...localStorage }).toEqual(saved);
});

it.each(["успех", "ошибка"])(
  "оставляет предпросмотр B, когда у чтения A поздний %s",
  async (outcome) => {
    mount();
    const events = userEvent.setup();
    const before = exportText();
    const first = delayedFile();
    const second = delayedFile();
    await selectFile(events, first.file);
    await selectFile(events, second.file);
    const candidate = { ...seedConfig, permissions: seedConfig.permissions.slice(1) };
    await act(async () => {
      second.resolve(exportConfig(candidate));
    });
    expect(await screen.findByTestId("import-preview-removed-p1")).toBeVisible();
    await act(async () => {
      if (outcome === "успех") first.resolve(exportConfig({ ...seedConfig, permissions: [] }));
      else first.reject(new Error("Файл A повреждён"));
    });
    const preview = within(screen.getByTestId("import-preview"));
    expect(preview.getAllByTestId(/^import-preview-removed-/)).toEqual([
      preview.getByTestId("import-preview-removed-p1"),
    ]);
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
    expect(exportText()).toBe(before);
    await confirm(events);
    expect(JSON.parse(exportText())).toEqual({ version: 4, ...candidate });
  },
);

it("после правки учебных данных и перезагрузки выдаёт тот же текст экспорта", async () => {
  const view = mount();
  const events = userEvent.setup();
  await events.click(screen.getByTestId("permission-remove-p5"));
  const before = exportText();
  const saved = { ...localStorage };
  await selectFile(events, jsonFile(exportConfig(seedConfig)));
  expect(await screen.findByTestId("import-preview-added-p5")).toBeVisible();
  view.unmount();
  mount();
  expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
  expect(exportText()).toBe(before);
  expect({ ...localStorage }).toEqual(saved);
});

it("до подтверждения использует применённое членство в фильтре, расчёте и редакторе", async () => {
  const original = { ...seedConfig, permissions: seedConfig.permissions.slice(1) };
  localStorage.setItem(STORAGE_KEY, exportConfig(original));
  mount();
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("group-filter"), "accounting");
  await events.selectOptions(screen.getByTestId("user-select"), "anna");
  await events.selectOptions(screen.getByTestId("service-select"), "ledger");
  await events.click(screen.getByTestId("permission-edit-p2"));
  fireEvent.change(screen.getByTestId("permission-edit-starts-at"), {
    target: { value: "2026-03-05T00:00" },
  });
  const candidate = {
    ...original,
    users: original.users.map((user) => (user.id === "anna" ? { ...user, groupIds: [] } : user)),
  };
  await selectFile(events, jsonFile(exportConfig(candidate)));

  const preview = within(await screen.findByTestId("import-preview"));
  expect(preview.getByText("Группы — Бухгалтерия (accounting) → Нет групп")).toBeVisible();
  expect(preview.queryAllByTestId(/^import-preview-(added|removed|changed|kept)-/)).toHaveLength(0);
  expect(preview.queryByTestId("import-preview-empty")).not.toBeInTheDocument();
  await events.selectOptions(screen.getByTestId("group-filter"), "support");
  expect(screen.getByTestId("user-select")).toHaveValue("");
  await events.selectOptions(screen.getByTestId("user-select"), "boris");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  await events.selectOptions(screen.getByTestId("group-filter"), "accounting");
  await events.selectOptions(screen.getByTestId("user-select"), "anna");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-03-15T12:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  expect(screen.getByTestId("explanation-item-p2")).toHaveAttribute("data-status", "active");
  expect(screen.getByTestId("permission-editor")).toBeVisible();
  expect(screen.getByTestId("permission-edit-starts-at")).toHaveValue("2026-03-05T00:00");
  expect(screen.getByTestId("import-preview")).toBeVisible();

  await confirm(events);
  expect(screen.getByTestId("group-filter")).toHaveValue("accounting");
  expect(screen.getByTestId("user-select")).toHaveValue("");
  expect(screen.getByTestId("service-select")).toHaveValue("ledger");
  expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-15T12:00");
  expect(screen.queryByTestId("permission-editor")).not.toBeInTheDocument();
  expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
  await events.selectOptions(screen.getByTestId("group-filter"), "");
  await events.selectOptions(screen.getByTestId("user-select"), "anna");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("explanation-item-p2")).not.toBeInTheDocument();
  expect(JSON.parse(exportText())).toEqual({ version: 4, ...candidate });
});

it("в одной строке сохранённого отзыва объясняет смену получателя, сервиса и срока и применяет эти изменения", async () => {
  vi.stubEnv("TZ", "UTC");
  const revokedAt = "2026-03-05T00:00:00.000Z";
  const current = savedRepository(revokedAt);
  localStorage.setItem(STORAGE_KEY, exportConfig(current));
  mount();
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), "anna");
  await events.selectOptions(screen.getByTestId("service-select"), "mail");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-03-04T12:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  const original = savedRepository();
  const candidate = {
    ...original,
    permissions: original.permissions.map((p) =>
      p.id === "p3"
        ? {
            ...p,
            subject: { type: "user" as const, id: "anna" },
            serviceId: "mail",
            startsAt: "2026-03-02T00:00:00.000Z",
            expiresAt: "2026-03-29T00:00:00.000Z",
          }
        : p,
    ),
    services: original.services.map((s) =>
      s.id === "mail" ? { ...s, name: "Корреспонденция" } : s,
    ),
  };
  await selectFile(events, jsonFile(exportConfig(candidate)));
  const preview = within(await screen.findByTestId("import-preview"));
  const kept = preview.getByTestId("import-preview-kept-p3");
  expect(preview.getAllByTestId(/^import-preview-(added|removed|changed|kept)-/)).toEqual([kept]);
  expect(kept).toHaveTextContent("Сотрудник Борис Каримов (boris) → Сотрудник Анна Белова (anna)");
  expect(kept).toHaveTextContent("Репозиторий (repository) → Корреспонденция (mail)");
  expect(kept).toHaveTextContent(
    "2026-03-01 00:00 (UTC, UTC+00:00) → 2026-03-02 00:00 (UTC, UTC+00:00)",
  );
  expect(kept).toHaveTextContent(
    "2026-03-30 00:00 (UTC, UTC+00:00) → 2026-03-29 00:00 (UTC, UTC+00:00)",
  );
  expect(kept).toHaveTextContent("Сохранён отзыв с 2026-03-05 00:00");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");

  await confirm(events);
  expect(screen.getByTestId("import-status")).toHaveTextContent("не восстановлены: 1");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-03-05T00:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  const expected = {
    ...candidate,
    permissions: candidate.permissions.map((p) => (p.id === "p3" ? { ...p, revokedAt } : p)),
  };
  expect(JSON.parse(exportText())).toEqual({ version: 4, ...expected });
});

it.each(["успех", "ошибка"])(
  "игнорирует %s A, пока ещё читается выбранный после него файл B",
  async (outcome) => {
    mount();
    const events = userEvent.setup();
    const before = exportText();
    const saved = { ...localStorage };
    const first = delayedFile();
    const second = delayedFile();
    await selectFile(events, first.file);
    await selectFile(events, second.file);
    await act(async () => {
      if (outcome === "успех") first.resolve(exportConfig({ ...seedConfig, permissions: [] }));
      else first.reject(new Error("Файл A повреждён"));
    });
    expect(screen.getByText("Читаем файл…")).toBeVisible();
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
    expect(exportText()).toBe(before);
    expect({ ...localStorage }).toEqual(saved);

    const candidate = { ...seedConfig, permissions: seedConfig.permissions.slice(1) };
    await act(async () => second.resolve(exportConfig(candidate)));
    expect(await screen.findByTestId("import-preview-removed-p1")).toBeVisible();
    await confirm(events);
    expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(JSON.parse(exportText())).toEqual({ version: 4, ...candidate });
  },
);

it("подтверждает пустой предпросмотр с эквивалентными датами и принимает порядок файла", async () => {
  const original = savedRepository();
  const current = {
    ...original,
    users: original.users.map((user) =>
      user.id === "boris" ? { ...user, groupIds: ["support", "development"] } : user,
    ),
  };
  localStorage.setItem(STORAGE_KEY, exportConfig(current));
  mount();
  const events = userEvent.setup();
  await pickRepositoryAccess(events);
  const sources = screen.getByTestId("access-sources").textContent;
  const expected = {
    users: current.users
      .toReversed()
      .map((user) => ({ ...user, groupIds: user.groupIds.toReversed() })),
    groups: current.groups.toReversed(),
    services: current.services.toReversed(),
    permissions: current.permissions.toReversed(),
  };
  const file = JSON.stringify({
    version: 4,
    ...expected,
    unknown: "поле файла",
    permissions: expected.permissions.map((p) =>
      p.id === "p3"
        ? { ...p, startsAt: "2026-03-01T03:00:00+03:00", expiresAt: "2026-03-30T03:00:00+03:00" }
        : p,
    ),
  });
  await selectFile(events, jsonFile(file));
  expect(await screen.findByTestId("import-preview-empty")).toBeVisible();
  expect(screen.queryAllByTestId(/^import-preview-(added|removed|changed|kept)-/)).toHaveLength(0);
  expect(JSON.parse(exportText())).toEqual({ version: 4, ...current });
  await confirm(events);
  expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
  expect(JSON.parse(exportText())).toEqual({ version: 4, ...expected });
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).config).toEqual({
    version: 4,
    ...expected,
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  expect(screen.getByTestId("access-sources")).toHaveTextContent(sources?.trim() ?? "");
});
