// Options controls shared by the desktop dropdown and the phone full view:
// the three display switches plus the column checkboxes. Persisted by App
// in the server session snapshot (`fe-session-v1`, cols folded in).

import { Separator } from "./ui/separator";
import { Switch } from "./ui/switch";
import type { ColumnOptions, FeOptions } from "../lib/browser-types";

function OptionRow({
  label,
  checked,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-2 text-small">
      <span>{label}</span>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={label}
      />
    </label>
  );
}

export function OptionsControls({
  options,
  onChange,
}: {
  options: FeOptions;
  onChange: (next: FeOptions) => void;
}) {
  const set = (patch: Partial<FeOptions>) => onChange({ ...options, ...patch });
  const setCol = (patch: Partial<ColumnOptions>) =>
    set({ cols: { ...options.cols, ...patch } });
  return (
    <div className="flex flex-col">
      <OptionRow
        label="Show hidden files"
        checked={options.showHidden}
        onCheckedChange={(v) => set({ showHidden: v })}
      />
      <OptionRow
        label="Show extensions"
        checked={options.showExtensions}
        onCheckedChange={(v) => set({ showExtensions: v })}
      />
      <OptionRow
        label="Folders first"
        checked={options.foldersFirst}
        onCheckedChange={(v) => set({ foldersFirst: v })}
      />
      <Separator className="my-1" />
      <p className="px-2 pt-1 text-caption font-semibold text-muted-foreground">
        Columns
      </p>
      <OptionRow
        label="Date Modified"
        checked={options.cols.modified}
        onCheckedChange={(v) => setCol({ modified: v })}
      />
      <OptionRow
        label="Size"
        checked={options.cols.size}
        onCheckedChange={(v) => setCol({ size: v })}
      />
      <OptionRow
        label="Kind"
        checked={options.cols.kind}
        onCheckedChange={(v) => setCol({ kind: v })}
      />
      <OptionRow
        label="Date Added"
        checked={options.cols.added}
        onCheckedChange={(v) => setCol({ added: v })}
      />
    </div>
  );
}
