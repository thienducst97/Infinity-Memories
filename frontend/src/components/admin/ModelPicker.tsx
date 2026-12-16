import { useEffect, useState } from "react";
import { CustomSelect, TextInput, type SelectOption } from "../ui/FormControls";
import type { AIModelOption } from "../../lib/types";

const CUSTOM = "__custom__";

interface ModelPickerProps {
  label: string;
  value: string;
  options: AIModelOption[];
  onChange: (value: string) => void;
  /** When set, adds an option with value "" meaning "use the platform default". */
  defaultLabel?: string;
  compact?: boolean;
}

/**
 * Dropdown of known models plus a "Custom model ID…" escape hatch, so admins can
 * adopt a newly released model without a code change. The server verifies the ID.
 */
export function ModelPicker({ label, value, options, onChange, defaultLabel, compact }: ModelPickerProps) {
  const known = value === "" ? defaultLabel !== undefined : options.some((o) => o.id === value);
  const [customMode, setCustomMode] = useState(!known);

  useEffect(() => {
    if (!known) setCustomMode(true);
  }, [known]);

  const selectOptions: SelectOption[] = [
    ...(defaultLabel !== undefined ? [{ value: "", label: defaultLabel, description: "Follows the AI Models tab" }] : []),
    ...options.map((o) => ({
      value: o.id,
      label: o.label,
      description: [o.description, o.price].filter(Boolean).join(" · "),
    })),
    { value: CUSTOM, label: "Custom model ID…", description: "Type any model ID; it is checked before saving" },
  ];

  return (
    <div className="space-y-2">
      <CustomSelect
        label={label}
        compact={compact}
        value={customMode ? CUSTOM : value}
        options={selectOptions}
        onChange={(v) => {
          if (v === CUSTOM) {
            setCustomMode(true);
            return;
          }
          setCustomMode(false);
          onChange(v);
        }}
      />
      {customMode && (
        <TextInput
          compact
          mono
          value={value}
          placeholder="e.g. claude-sonnet-5-5"
          onChange={(e) => onChange(e.target.value.trim())}
        />
      )}
    </div>
  );
}
