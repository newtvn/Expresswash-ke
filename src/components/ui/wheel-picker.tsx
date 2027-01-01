import { useEffect, useRef, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";

const ROW = 36;

/** One column of an Apple-style wheel: scroll, tap a row, or use the arrow keys. */
function WheelColumn<T extends string | number>({ label, options, value, onValue, className }: {
  label: string; options: { value: T; label: string }[]; value: T; onValue: (value: T) => void; className?: string;
}) {
  const column = useRef<HTMLDivElement>(null);
  const settle = useRef<ReturnType<typeof setTimeout>>();
  const index = Math.max(0, options.findIndex((option) => option.value === value));

  useEffect(() => {
    const element = column.current;
    if (element && Math.round(element.scrollTop / ROW) !== index) element.scrollTop = index * ROW;
  }, [index]);
  useEffect(() => () => clearTimeout(settle.current), []);

  const choose = (next: number) => {
    const option = options[Math.min(options.length - 1, Math.max(0, next))];
    if (option && option.value !== value) onValue(option.value);
  };
  const onScroll = () => {
    clearTimeout(settle.current);
    settle.current = setTimeout(() => choose(Math.round((column.current?.scrollTop ?? 0) / ROW)), 90);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[event.key];
    if (!step) return;
    event.preventDefault();
    choose(index + step);
  };

  return (
    <div
      ref={column}
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuenow={index}
      aria-valuemin={0}
      aria-valuemax={options.length - 1}
      aria-valuetext={options[index]?.label}
      onScroll={onScroll}
      onKeyDown={onKeyDown}
      className={cn("relative h-[180px] snap-y snap-mandatory overflow-y-auto overscroll-contain rounded-lg outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-scrollbar]:hidden", className)}
    >
      <div style={{ height: ROW * 2 }} />
      {options.map((option, position) => (
        <div
          key={option.value}
          onClick={() => choose(position)}
          style={{ height: ROW }}
          className={cn("flex cursor-pointer snap-center select-none items-center justify-center whitespace-nowrap px-3 text-xl tabular-nums transition-colors", position === index ? "text-foreground" : "text-muted-foreground/60")}
        >
          {option.label}
        </div>
      ))}
      <div style={{ height: ROW * 2 }} />
    </div>
  );
}

/** The columns side by side, with the grey band that marks the chosen row. */
function Wheels({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("relative flex justify-center [mask-image:linear-gradient(transparent,#000_30%,#000_70%,transparent)]", className)}>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-[72px] h-9 rounded-lg bg-foreground/[0.07]" />
      {children}
    </div>
  );
}

export { WheelColumn, Wheels };
