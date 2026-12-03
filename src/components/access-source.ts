import type { AccessSource, Config } from "../app";

export const describeSource = (source: AccessSource, config: Config): string => {
  if (source.kind === "direct") return "Прямое разрешение";
  const group = config.groups.find((candidate) => candidate.id === source.groupId);
  return `Группа «${group?.name ?? source.groupId}»`;
};
