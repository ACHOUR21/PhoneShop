import { describe, expect, it } from "vitest";
import ar from "@/locales/ar";
import en from "@/locales/en";
import fr from "@/locales/fr";

describe("Trilingual locale parity (ar / en / fr)", () => {
  const arKeys = Object.keys(ar).sort();
  const enKeys = Object.keys(en).sort();
  const frKeys = Object.keys(fr).sort();

  it("has identical keys across Arabic, English, and French dictionaries", () => {
    expect(arKeys).toEqual(enKeys);
    expect(frKeys).toEqual(enKeys);
  });

  it("has no empty translation strings", () => {
    for (const [lang, dict] of [
      ["ar", ar],
      ["en", en],
      ["fr", fr],
    ] as const) {
      for (const [k, v] of Object.entries(dict)) {
        expect(v.trim().length, `${lang}.${k} should not be empty`).toBeGreaterThan(0);
      }
    }
  });
});
