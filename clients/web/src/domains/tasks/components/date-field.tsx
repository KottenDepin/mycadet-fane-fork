import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useState } from "react";

import {
  formatDateInput,
  monthGrid,
  parseDateInput,
} from "@/domains/tasks/utils/date-input";
import { useTranslation } from "@/i18n";
import { Button, cn, Input, Popover } from "@mycadet/design-library";

const pad = (n: number) => String(n).padStart(2, "0");

/** Today as YYYY-MM-DD in the browser's timezone. */
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface DateFieldProps {
  /** YYYY-MM-DD, or null for no date. */
  value: string | null;
  onChange: (value: string | null) => void;
  label: string;
}

/**
 * A task date (no time of day) edited as one piece: type the whole date
 * (Enter or leaving the field saves it) or pick it on the calendar. With no
 * date the field is greyed out.
 */
export function DateField({ value, onChange, label }: DateFieldProps) {
  const { t } = useTranslation("tasks");
  const today = localToday();
  const shown = value ? formatDateInput(value) : "";
  const [draft, setDraft] = useState(shown);
  const [invalid, setInvalid] = useState(false);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => (value ?? today).slice(0, 7));

  useEffect(() => {
    setDraft(shown);
    setInvalid(false);
  }, [shown]);

  const commit = () => {
    const parsed = parseDateInput(draft, today);
    if (parsed === undefined) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (parsed !== value) {
      onChange(parsed);
    }
    setDraft(parsed ? formatDateInput(parsed) : "");
  };

  const pick = (iso: string | null) => {
    onChange(iso);
    setOpen(false);
  };

  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  };
  const monthTitle = new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(undefined, {
      weekday: "narrow",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(2026, 10, 30 + i))),
  );

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setMonth((value ?? today).slice(0, 7));
        }
      }}
    >
      <Popover.Anchor asChild>
        <div className="flex items-start gap-1">
          <Input
            fullWidth
            aria-label={label}
            value={draft}
            placeholder={t("detail.noDate")}
            errorText={invalid ? t("detail.dateInvalid") : undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              setInvalid(false);
            }}
            onFocus={(event) => event.target.select()}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                // Save and leave the field, so the saved date shows at once
                // (an invalid date keeps the focus and shows the error).
                event.preventDefault();
                if (parseDateInput(draft, today) !== undefined) {
                  event.currentTarget.blur();
                } else {
                  commit();
                }
              } else if (event.key === "Escape" && draft !== shown) {
                // Undo the edit without closing the card.
                event.preventDefault();
                setDraft(shown);
                setInvalid(false);
              }
            }}
            wrapperClassName={cn(
              !value && "opacity-60 focus-within:opacity-100",
            )}
          />
          <Popover.Trigger asChild>
            <Button
              variant="ghost"
              aria-label={t("detail.pickDate", { label })}
              title={t("detail.pickDate", { label })}
              className={cn("shrink-0", !value && "opacity-60")}
            >
              <CalendarDays size={16} aria-hidden />
            </Button>
          </Popover.Trigger>
        </div>
      </Popover.Anchor>
      <Popover.Content align="end" className="w-72 p-3">
        <div className="mb-2 flex items-center justify-between">
          <Button
            variant="ghost"
            aria-label={t("detail.previousMonth")}
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft size={16} aria-hidden />
          </Button>
          <span className="text-label-medium-default text-[var(--content-default)] capitalize">
            {monthTitle}
          </span>
          <Button
            variant="ghost"
            aria-label={t("detail.nextMonth")}
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight size={16} aria-hidden />
          </Button>
        </div>
        <div
          role="grid"
          aria-label={monthTitle}
          className="grid grid-cols-7 gap-1 text-center"
        >
          {weekdays.map((day, i) => (
            <span
              key={`wd-${i}`}
              className="text-body-small-default text-[var(--content-tertiary)]"
            >
              {day}
            </span>
          ))}
          {monthGrid(year, monthNumber)
            .flat()
            .map((iso, i) =>
              iso ? (
                <Button
                  key={iso}
                  variant="ghost"
                  aria-label={iso}
                  aria-pressed={iso === value}
                  onClick={() => pick(iso)}
                  className={cn(
                    "h-8 min-w-0 px-0 text-body-small-default",
                    iso === today && "ring-1 ring-[var(--border-active)]",
                    iso === value &&
                      "bg-[var(--content-default)] text-[var(--surface-base,var(--background))] hover:bg-[var(--content-default)]",
                  )}
                >
                  {Number(iso.slice(8))}
                </Button>
              ) : (
                <span key={`pad-${i}`} />
              ),
            )}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <Button variant="outlined" onClick={() => pick(today)}>
            {t("detail.today")}
          </Button>
          {value ? (
            <Button variant="ghost" onClick={() => pick(null)}>
              <X size={14} aria-hidden />
              {t("detail.clearDate")}
            </Button>
          ) : null}
        </div>
      </Popover.Content>
    </Popover.Root>
  );
}
