"use client";

import { useQuery } from "@tanstack/react-query";
import { Input, Label, Select } from "@/components/ui/input";

interface CustomFieldDef {
  id: string;
  fieldKey: string;
  label: string;
  fieldType: "text" | "number" | "date" | "select" | "boolean";
  optionsJson?: string | null;
  required: boolean;
}

export function parseCustomValues(json?: string | null): Record<string, string> {
  if (!json) return {};
  try {
    const obj = JSON.parse(json);
    if (!obj || typeof obj !== "object") return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      out[k] = v === null || v === undefined ? "" : String(v);
    }
    return out;
  } catch {
    return {};
  }
}

export function CustomFieldsInputs({
  entityType,
  values,
  onChange,
}: {
  entityType: "product" | "customer" | "sale" | "repair" | "supplier";
  values: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  const { data } = useQuery<{ data: CustomFieldDef[] }>({
    queryKey: ["tenant-custom-fields", entityType],
    queryFn: async () => {
      const res = await fetch(`/api/tenant/custom-fields?entityType=${entityType}`);
      return res.ok ? res.json() : { data: [] };
    },
    staleTime: 60_000,
  });

  const fields = data?.data ?? [];
  if (fields.length === 0) return null;

  function setField(key: string, val: string) {
    onChange({ ...values, [key]: val });
  }

  return (
    <div className="space-y-2.5 border-t border-border/70 pt-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => {
          const val = values[f.fieldKey] ?? "";
          let opts: string[] = [];
          if (f.optionsJson) {
            try {
              const parsed = JSON.parse(f.optionsJson);
              if (Array.isArray(parsed)) opts = parsed.map(String);
            } catch {
              opts = [];
            }
          }

          return (
            <div key={f.id} className="space-y-1">
              <Label className="text-xs">
                {f.label}
                {f.required ? " *" : ""}
              </Label>
              {f.fieldType === "select" ? (
                <Select value={val} onChange={(e) => setField(f.fieldKey, e.target.value)} required={f.required}>
                  <option value="">—</option>
                  {opts.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </Select>
              ) : f.fieldType === "boolean" ? (
                <Select value={val} onChange={(e) => setField(f.fieldKey, e.target.value)} required={f.required}>
                  <option value="">—</option>
                  <option value="true">نعم / Oui / Yes</option>
                  <option value="false">لا / Non / No</option>
                </Select>
              ) : (
                <Input
                  type={f.fieldType === "number" ? "number" : f.fieldType === "date" ? "date" : "text"}
                  value={val}
                  onChange={(e) => setField(f.fieldKey, e.target.value)}
                  required={f.required}
                  dir={f.fieldType === "number" || f.fieldType === "date" ? "ltr" : undefined}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
