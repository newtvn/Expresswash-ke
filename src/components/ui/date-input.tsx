import * as React from "react";
import { format, isValid, parse, startOfToday } from "date-fns";

import { Calendar as CalendarIcon, ChevronRight, Clock } from "@/components/icons";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { WheelColumn, Wheels } from "@/components/ui/wheel-picker";
import { cn } from "@/lib/utils";

const DAY = "yyyy-MM-dd";
const read = (value: unknown, pattern = DAY) => {
  const date = typeof value === "string" && value ? parse(value, pattern, startOfToday()) : undefined;
  return date && isValid(date) ? date : undefined;
};
const readTime = (value: string) => read(value.slice(0, 5), "HH:mm");

/** An iPhone or iPad already opens Apple's own picker, so that one is left alone. */
const isIOS = () => typeof navigator !== "undefined"
  && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

const pad = (value: number) => String(value).padStart(2, "0");
const MONTHS = Array.from({ length: 12 }, (_, month) => ({ value: month, label: format(new Date(2024, month, 1), "MMMM") }));
const HOURS = Array.from({ length: 12 }, (_, hour) => ({ value: hour, label: String(hour || 12) }));
const MINUTES = Array.from({ length: 60 }, (_, minute) => ({ value: minute, label: pad(minute) }));
const HALVES = [{ value: 0, label: "AM" }, { value: 12, label: "PM" }];

function DatePane({ value, min, max, onPick }: { value: string; min?: Date; max?: Date; onPick: (value: string) => void }) {
  const selected = read(value);
  const today = startOfToday();
  const start = selected ?? (max && max < today ? max : min && min > today ? min : today);
  const [month, setMonth] = React.useState(start);
  const [wheels, setWheels] = React.useState(false);
  const firstYear = min?.getFullYear() ?? today.getFullYear() - 100;
  const lastYear = max?.getFullYear() ?? today.getFullYear() + 20;
  const years = Array.from({ length: Math.max(1, lastYear - firstYear + 1) }, (_, index) => ({ value: firstYear + index, label: String(firstYear + index) }));
  const title = (
    <button type="button" aria-expanded={wheels} aria-label={`${format(month, "MMMM yyyy")}, choose month and year`} onClick={() => setWheels(!wheels)} className="inline-flex items-center gap-1 rounded-md text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className={cn(wheels && "text-primary")}>{format(month, "MMMM yyyy")}</span>
      <ChevronRight className={cn("h-4 w-4 text-primary transition-transform", wheels && "rotate-90")} />
    </button>
  );
  if (wheels) return (
    <div className="w-[276px] p-3">
      <div className="flex h-8 items-center px-2">{title}</div>
      <Wheels className="my-5">
        <WheelColumn label="Month" className="flex-1" options={MONTHS} value={month.getMonth()} onValue={(next) => setMonth(new Date(month.getFullYear(), next, 1))} />
        <WheelColumn label="Year" className="flex-1" options={years} value={month.getFullYear()} onValue={(next) => setMonth(new Date(next, month.getMonth(), 1))} />
      </Wheels>
    </div>
  );
  return (
    <Calendar
      mode="single"
      fixedWeeks
      showOutsideDays={false}
      selected={selected}
      month={month}
      onMonthChange={setMonth}
      fromDate={min}
      toDate={max}
      onSelect={(day, clicked) => onPick(format(day ?? clicked, DAY))}
      components={{ CaptionLabel: () => title }}
    />
  );
}

function TimePane({ value, onPick }: { value: string; onPick: (value: string) => void }) {
  const time = readTime(value) ?? new Date(2024, 0, 1, 9, 0);
  const hours = time.getHours();
  const half = hours < 12 ? 0 : 12;
  const pick = (hour: number, minute: number) => onPick(`${pad(hour)}:${pad(minute)}`);
  return (
    <Wheels className="w-60 p-3 [&>div:first-child]:inset-x-3 [&>div:first-child]:top-[84px]">
      <WheelColumn label="Hour" className="flex-1" options={HOURS} value={hours % 12} onValue={(next) => pick(next + half, time.getMinutes())} />
      <WheelColumn label="Minute" className="flex-1" options={MINUTES} value={time.getMinutes()} onValue={(next) => pick(hours, next)} />
      <WheelColumn label="AM or PM" className="flex-1" options={HALVES} value={half} onValue={(next) => pick((hours % 12) + next, time.getMinutes())} />
    </Wheels>
  );
}

/**
 * A date or time field with an Apple-style picker. The real input stays underneath, so typing,
 * labels, `name`, `required`, `min`, `max` and `onChange` work as on any other input.
 */
const DateInput = React.forwardRef<HTMLInputElement, React.ComponentProps<"input"> & { type: "date" | "time" }>(
  ({ className, type, ...props }, ref) => {
    const input = React.useRef<HTMLInputElement>(null);
    React.useImperativeHandle(ref, () => input.current as HTMLInputElement);
    const [open, setOpen] = React.useState(false);
    const [shown, setShown] = React.useState(String(props.value ?? props.defaultValue ?? ""));
    const [native] = React.useState(isIOS);
    // The input holds the value, also when the page sets it.
    React.useLayoutEffect(() => setShown(input.current?.value ?? ""), [props.value]);

    const save = (next: string) => {
      const element = input.current;
      if (!element) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(element, next);
      element.dispatchEvent(new Event("input", { bubbles: true }));
      setShown(next);
    };
    const date = type === "date" ? read(shown) : readTime(shown);
    const min = read(props.min);
    const max = read(props.max);
    const today = startOfToday();
    const todayAllowed = (!min || min <= today) && (!max || max >= today);
    const Icon = type === "date" ? CalendarIcon : Clock;
    const face = (
      <>
        <span className={cn("truncate", !date && "text-muted-foreground")}>{date ? format(date, type === "date" ? "d MMM yyyy" : "h:mm a") : type === "date" ? "Choose a date" : "Choose a time"}</span>
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
      </>
    );
    const faceStyle = "absolute inset-0 flex items-center justify-between gap-2 rounded-[inherit] bg-background px-3 text-left peer-focus:[&>span]:invisible peer-focus:bg-transparent disabled:cursor-not-allowed";

    return (
      <div className={cn("relative flex h-10 w-full rounded-md border border-input bg-background text-base transition-shadow focus-within:border-ring focus-within:ring-4 focus-within:ring-ring/20 has-[:disabled]:opacity-50 md:text-sm", className)}>
        <input
          {...props}
          ref={input}
          type={type}
          onInput={(event) => { setShown(event.currentTarget.value); props.onInput?.(event); }}
          onKeyDown={(event) => {
            props.onKeyDown?.(event);
            if (!native && (event.key === " " || event.key === "F4" || (event.altKey && event.key === "ArrowDown"))) { event.preventDefault(); setOpen(true); }
          }}
          className="peer h-full w-full min-w-0 rounded-[inherit] bg-transparent px-3 outline-none [&::-webkit-calendar-picker-indicator]:opacity-0"
        />
        {native ? <span className={cn(faceStyle, "pointer-events-none")}>{face}</span> : (
          <Popover modal open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <button type="button" tabIndex={-1} disabled={props.disabled || props.readOnly} aria-label={type === "date" ? "Open the calendar" : "Open the time picker"} className={faceStyle}>{face}</button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-auto p-0">
              {type === "date"
                ? <DatePane value={shown} min={min} max={max} onPick={(next) => { save(next); setOpen(false); }} />
                : <TimePane value={shown} onPick={save} />}
              {(type === "date" || !props.required) && (
                <div className="flex justify-between border-t border-foreground/10 px-2 py-1 text-sm font-medium text-primary empty:hidden">
                  {!props.required && shown ? <button type="button" className="rounded-md px-3 py-2 hover:bg-foreground/[0.06]" onClick={() => { save(""); setOpen(false); }}>Clear</button> : <span />}
                  {type === "date" && todayAllowed && <button type="button" className="rounded-md px-3 py-2 hover:bg-foreground/[0.06]" onClick={() => { save(format(today, DAY)); setOpen(false); }}>Today</button>}
                  {type === "time" && <button type="button" className="rounded-md px-3 py-2 hover:bg-foreground/[0.06]" onClick={() => { if (!shown) save("09:00"); setOpen(false); }}>Done</button>}
                </div>
              )}
            </PopoverContent>
          </Popover>
        )}
      </div>
    );
  },
);
DateInput.displayName = "DateInput";

export { DateInput };
