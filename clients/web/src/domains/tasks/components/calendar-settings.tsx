import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { useTranslation } from "@/i18n";
import {
  Button,
  Checkbox,
  Input,
  Notice,
  Select,
} from "@mycadet/design-library";

import type {
  CalendarChoice,
  CalendarSettings,
  TimeMap,
  TimeWindow,
} from "@/domains/tasks/types";

/** The "use the default" choice in the menus (an empty value reads as unset). */
const NONE = "default";

/** ISO weekdays, Monday first. */
const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const DAY_KEYS = {
  1: "calendars.days.mon",
  2: "calendars.days.tue",
  3: "calendars.days.wed",
  4: "calendars.days.thu",
  5: "calendars.days.fri",
  6: "calendars.days.sat",
  7: "calendars.days.sun",
} as const;

interface DayHours {
  on: boolean;
  start: string;
  end: string;
}

/** One window per day, as the simple form edits it. */
export function windowsToDays(windows: TimeWindow[]): DayHours[] {
  return DAYS.map((d) => {
    const w = windows.find((x) => x.days.includes(d));
    return w
      ? { on: true, start: w.start, end: w.end }
      : { on: false, start: "09:00", end: "18:00" };
  });
}

/** Back to windows: days with the same hours share one window. */
export function daysToWindows(days: DayHours[]): TimeWindow[] {
  const out: TimeWindow[] = [];
  days.forEach((d, i) => {
    if (!d.on) {
      return;
    }
    const same = out.find((w) => w.start === d.start && w.end === d.end);
    if (same) {
      same.days.push(i + 1);
    } else {
      out.push({ days: [i + 1], start: d.start, end: d.end });
    }
  });
  return out;
}

const calendarKey = (c: CalendarChoice) =>
  `${c.provider}:${c.account}:${c.externalId}`;

export interface CalendarSettingsViewProps {
  settings: CalendarSettings;
  saving?: boolean;
  onSaveCalendars: (calendars: CalendarChoice[]) => void;
  onSaveTimeMap: (map: {
    id?: string;
    name: string;
    windows: TimeWindow[];
    isDefault?: boolean;
  }) => void;
  onDeleteTimeMap: (id: string) => void;
  onSetProject: (args: {
    projectId: string;
    targetCalendarId?: string | null;
    timeMapId?: string | null;
    blockShowAs?: "busy" | "free";
  }) => void;
}

/**
 * Tasks › Calendars & hours: which calendars of the connected accounts Tasks
 * shows in Today and counts as busy, which may receive time blocks, the
 * hours blocks may take, and per project where its blocks go. Nothing here
 * writes to a calendar.
 */
export function CalendarSettingsView({
  settings,
  saving = false,
  onSaveCalendars,
  onSaveTimeMap,
  onDeleteTimeMap,
  onSetProject,
}: CalendarSettingsViewProps) {
  const { t } = useTranslation("tasks");
  const [draft, setDraft] = useState(settings.calendars);
  useEffect(() => setDraft(settings.calendars), [settings.calendars]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings.calendars);

  const change = (key: string, patch: Partial<CalendarChoice>) =>
    setDraft((list) =>
      list.map((c) => {
        if (calendarKey(c) !== key) {
          // Only one default calendar for blocks.
          return patch.isDefaultTarget ? { ...c, isDefaultTarget: false } : c;
        }
        const next = { ...c, ...patch };
        if (!next.useForBlocks) {
          next.isDefaultTarget = false;
        }
        return next;
      }),
    );

  const accounts = [
    ...new Map(
      draft.map((c) => [`${c.provider}:${c.account}`, c] as const),
    ).values(),
  ];
  const blockTargets = settings.calendars.filter((c) => c.id && c.useForBlocks);
  const mapOptions = settings.timeMaps.map((m) => ({
    value: m.id,
    label: m.name,
  }));

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <section className="flex flex-col gap-3">
        <h2 className="text-body-large-default text-[var(--content-default)]">
          {t("calendars.calendarsTitle")}
        </h2>
        <p className="text-body-small-default text-[var(--content-tertiary)]">
          {settings.configured
            ? t("calendars.calendarsHelp")
            : t("calendars.notConfigured")}
        </p>
        {settings.errors.map((e) => (
          <Notice key={`${e.provider}:${e.account}`} tone="warning">
            {t("calendars.accountError", {
              account: e.account,
              message: e.message,
            })}
          </Notice>
        ))}
        {!settings.accounts.length ? (
          <Notice tone="info">{t("calendars.noAccounts")}</Notice>
        ) : null}
        {accounts.map((a) => (
          <div
            key={`${a.provider}:${a.account}`}
            className="flex flex-col gap-1 rounded-lg border border-[var(--border-subtle)] p-3"
          >
            <div className="text-body-small-default text-[var(--content-secondary)]">
              {a.account} ·{" "}
              {t(
                a.provider === "google"
                  ? "calendars.google"
                  : "calendars.outlook",
              )}
            </div>
            {draft
              .filter(
                (c) => c.provider === a.provider && c.account === a.account,
              )
              .map((c) => {
                const key = calendarKey(c);
                return (
                  <div
                    key={key}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1"
                  >
                    <span className="flex min-w-48 flex-1 items-center gap-2 text-body-medium-default text-[var(--content-default)]">
                      <span
                        aria-hidden
                        className="size-2.5 shrink-0 rounded-full"
                        style={{
                          background: c.color ?? "var(--content-tertiary)",
                        }}
                      />
                      {c.name}
                      {c.primary ? (
                        <span className="text-body-small-default text-[var(--content-tertiary)]">
                          {t("calendars.primary")}
                        </span>
                      ) : null}
                      {c.missing ? (
                        <span className="text-body-small-default text-[var(--content-warning,var(--content-tertiary))]">
                          {t("calendars.missing")}
                        </span>
                      ) : null}
                    </span>
                    <Checkbox
                      checked={c.useForBusy}
                      label={t("calendars.useForBusy")}
                      onCheckedChange={(v) =>
                        change(key, { useForBusy: v === true })
                      }
                    />
                    <Checkbox
                      checked={c.useForBlocks}
                      disabled={!c.canWrite}
                      label={t("calendars.useForBlocks")}
                      onCheckedChange={(v) =>
                        change(key, { useForBlocks: v === true })
                      }
                    />
                    <Checkbox
                      checked={c.isDefaultTarget}
                      disabled={!c.useForBlocks}
                      label={t("calendars.defaultTarget")}
                      onCheckedChange={(v) =>
                        change(key, { isDefaultTarget: v === true })
                      }
                    />
                    {c.useForBlocks ? (
                      <Select
                        aria-label={t("calendars.calendarHours", {
                          name: c.name,
                        })}
                        size="compact"
                        fullWidth={false}
                        className="w-40"
                        options={[
                          { value: NONE, label: t("calendars.defaultHours") },
                          ...mapOptions,
                        ]}
                        value={c.timeMapId ?? NONE}
                        onChange={(v) =>
                          change(key, { timeMapId: v === NONE ? null : v })
                        }
                      />
                    ) : null}
                  </div>
                );
              })}
          </div>
        ))}
        <div className="flex gap-2">
          <Button
            disabled={
              !draft.length || (!dirty && settings.configured) || saving
            }
            onClick={() => onSaveCalendars(draft)}
          >
            {t("calendars.save")}
          </Button>
          {dirty ? (
            <Button
              variant="ghost"
              onClick={() => setDraft(settings.calendars)}
            >
              {t("calendars.discard")}
            </Button>
          ) : null}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-body-large-default text-[var(--content-default)]">
          {t("calendars.hoursTitle")}
        </h2>
        <p className="text-body-small-default text-[var(--content-tertiary)]">
          {t("calendars.hoursHelp")}
        </p>
        {settings.timeMaps.map((m) => (
          <TimeMapEditor
            key={`${m.id}:${JSON.stringify(m.windows)}:${m.isDefault}`}
            map={m}
            saving={saving}
            onSave={onSaveTimeMap}
            onDelete={onDeleteTimeMap}
          />
        ))}
        <div>
          <Button
            variant="ghost"
            leftIcon={<Plus size={14} />}
            disabled={saving}
            onClick={() =>
              onSaveTimeMap({
                name: t("calendars.newHoursName"),
                windows: [
                  { days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" },
                ],
              })
            }
          >
            {t("calendars.addHours")}
          </Button>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-body-large-default text-[var(--content-default)]">
          {t("calendars.projectsTitle")}
        </h2>
        <p className="text-body-small-default text-[var(--content-tertiary)]">
          {t("calendars.projectsHelp")}
        </p>
        <div className="flex flex-col divide-y divide-[var(--border-subtle)]">
          {settings.projects.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-40 flex-1 text-body-medium-default text-[var(--content-default)]">
                {p.isInbox ? t("nav.inbox") : p.name}
              </span>
              <Select
                aria-label={t("calendars.projectCalendar", { name: p.name })}
                size="compact"
                fullWidth={false}
                className="w-52"
                options={[
                  { value: NONE, label: t("calendars.useDefaultCalendar") },
                  ...blockTargets.map((c) => ({
                    value: c.id!,
                    label: `${c.name} (${c.account})`,
                  })),
                ]}
                value={p.targetCalendarId ?? NONE}
                onChange={(v) =>
                  onSetProject({
                    projectId: p.id,
                    targetCalendarId: v === NONE ? null : v,
                  })
                }
              />
              <Select
                aria-label={t("calendars.projectHours", { name: p.name })}
                size="compact"
                fullWidth={false}
                className="w-40"
                options={[
                  { value: NONE, label: t("calendars.inheritHours") },
                  ...mapOptions,
                ]}
                value={p.timeMapId ?? NONE}
                onChange={(v) =>
                  onSetProject({
                    projectId: p.id,
                    timeMapId: v === NONE ? null : v,
                  })
                }
              />
              <Select
                aria-label={t("calendars.projectShowAs", { name: p.name })}
                size="compact"
                fullWidth={false}
                className="w-28"
                options={[
                  { value: "busy", label: t("calendars.busy") },
                  { value: "free", label: t("calendars.free") },
                ]}
                value={p.blockShowAs}
                onChange={(v) =>
                  onSetProject({ projectId: p.id, blockShowAs: v })
                }
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function TimeMapEditor({
  map,
  saving,
  onSave,
  onDelete,
}: {
  map: TimeMap;
  saving: boolean;
  onSave: CalendarSettingsViewProps["onSaveTimeMap"];
  onDelete: (id: string) => void;
}) {
  const { t } = useTranslation("tasks");
  const [name, setName] = useState(map.name);
  const [days, setDays] = useState(() => windowsToDays(map.windows));
  const windows = daysToWindows(days);
  const dirty =
    name !== map.name ||
    JSON.stringify(windows) !==
      JSON.stringify(daysToWindows(windowsToDays(map.windows)));
  const invalid = days.some((d) => d.on && d.start >= d.end);
  const setDay = (i: number, patch: Partial<DayHours>) =>
    setDays((list) => list.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[var(--border-subtle)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t("calendars.hoursName")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          fullWidth={false}
          wrapperClassName="w-56"
        />
        {map.isDefault ? (
          <span className="text-body-small-default text-[var(--content-tertiary)]">
            {t("calendars.isDefault")}
          </span>
        ) : (
          <>
            <Button
              variant="ghost"
              size="compact"
              disabled={saving}
              onClick={() =>
                onSave({ id: map.id, name, windows, isDefault: true })
              }
            >
              {t("calendars.makeDefault")}
            </Button>
            <Button
              variant="ghost"
              size="compact"
              iconOnly={<Trash2 />}
              aria-label={t("calendars.removeHours", { name: map.name })}
              disabled={saving}
              onClick={() => onDelete(map.id)}
            />
          </>
        )}
      </div>
      {/* On a phone the day column narrows and the two times share the rest. */}
      <div className="grid w-fit grid-cols-[8rem_auto_auto] items-center gap-x-3 gap-y-1 max-md:w-full max-md:grid-cols-[6.75rem_minmax(0,1fr)_minmax(0,1fr)] max-md:gap-x-2">
        {days.map((d, i) => (
          <div key={DAYS[i]} className="contents">
            <Checkbox
              checked={d.on}
              label={t(DAY_KEYS[DAYS[i]])}
              onCheckedChange={(v) => setDay(i, { on: v === true })}
            />
            <Input
              type="time"
              aria-label={t("calendars.from", { day: t(DAY_KEYS[DAYS[i]]) })}
              value={d.start}
              disabled={!d.on}
              onChange={(e) => setDay(i, { start: e.target.value })}
              fullWidth={false}
              wrapperClassName="w-32 max-md:w-full"
            />
            <Input
              type="time"
              aria-label={t("calendars.to", { day: t(DAY_KEYS[DAYS[i]]) })}
              value={d.end}
              disabled={!d.on}
              onChange={(e) => setDay(i, { end: e.target.value })}
              fullWidth={false}
              wrapperClassName="w-32 max-md:w-full"
            />
          </div>
        ))}
      </div>
      {invalid ? (
        <Notice tone="error">{t("calendars.hoursInvalid")}</Notice>
      ) : null}
      {dirty ? (
        <div>
          <Button
            size="compact"
            disabled={saving || invalid || !name.trim()}
            onClick={() => onSave({ id: map.id, name, windows })}
          >
            {t("calendars.saveHours")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
