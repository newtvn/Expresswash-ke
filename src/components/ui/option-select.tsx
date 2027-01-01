import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

/** Stands for "nothing chosen", because a menu row may not have an empty value. */
const NONE = "__none__";

interface OptionSelectProps {
  id?: string;
  name?: string;
  value: string;
  onValue: (value: string) => void;
  options: { value: string; label: string }[];
  /** Shown while nothing is chosen. It can be chosen again unless the field is required. */
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}

/** A plain list of choices in the app's own menu, in place of the browser's. */
export function OptionSelect({ id, name, value, onValue, options, placeholder, required, disabled, className, ...aria }: OptionSelectProps) {
  const blank = options.find((option) => option.value === "")?.label ?? placeholder;
  const rows = options.filter((option) => option.value !== "");
  return (
    <Select name={name} value={value} required={required} disabled={disabled} onValueChange={(next) => onValue(next === NONE ? "" : next)}>
      <SelectTrigger id={id} className={cn(className)} {...aria}><SelectValue placeholder={blank} /></SelectTrigger>
      <SelectContent>
        {blank !== undefined && !required && <SelectItem value={NONE}>{blank}</SelectItem>}
        {rows.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
