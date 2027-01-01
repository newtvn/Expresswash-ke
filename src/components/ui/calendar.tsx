import * as React from "react";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { DayPicker } from "react-day-picker";

import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

export type CalendarProps = React.ComponentProps<typeof DayPicker>;

function Calendar({ className, classNames, components, showOutsideDays = true, ...props }: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("p-3", className)}
      classNames={{
        months: "flex flex-col sm:flex-row space-y-4 sm:space-x-4 sm:space-y-0",
        month: "space-y-3",
        caption: "flex h-8 items-center justify-between pl-2",
        caption_label: "text-base font-semibold",
        nav: "flex items-center gap-1",
        nav_button: cn(buttonVariants({ variant: "ghost" }), "h-8 w-8 rounded-full p-0 text-primary hover:text-primary disabled:text-muted-foreground [&_svg]:size-5"),
        table: "w-full border-collapse space-y-1",
        head_row: "flex",
        head_cell: "w-9 text-[11px] font-semibold uppercase text-muted-foreground",
        row: "mt-1 flex w-full",
        cell: "relative h-9 w-9 p-0 text-center text-sm focus-within:z-20",
        day: cn(buttonVariants({ variant: "ghost" }), "h-9 w-9 rounded-full p-0 text-base font-normal tabular-nums aria-selected:opacity-100"),
        day_range_end: "day-range-end",
        day_selected:
          "!bg-primary font-semibold !text-primary-foreground",
        day_today: "font-semibold text-primary",
        day_outside:
          "day-outside text-muted-foreground opacity-50 aria-selected:opacity-30",
        day_disabled: "text-muted-foreground opacity-50",
        day_range_middle: "aria-selected:!bg-primary/10 aria-selected:!text-foreground",
        day_hidden: "invisible",
        ...classNames,
      }}
      components={{
        IconLeft: ({ ..._props }) => <ChevronLeft />,
        IconRight: ({ ..._props }) => <ChevronRight />,
        ...components,
      }}
      {...props}
    />
  );
}
Calendar.displayName = "Calendar";

export { Calendar };
