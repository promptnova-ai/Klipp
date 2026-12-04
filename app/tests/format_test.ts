import { formatBusinessDate, formatDop } from "../src/lib/format.ts";

function assertEquals(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("formats Dominican pesos with up to two decimal places", () => {
  assertEquals(formatDop(1000), "RD$ 1,000", "whole DOP amount");
  assertEquals(formatDop(1234.5), "RD$ 1,234.5", "fractional DOP amount");
  assertEquals(formatDop(1234.567), "RD$ 1,234.57", "rounded DOP amount");
});

Deno.test("formats business dates using Santo Domingo time", () => {
  const formatted = formatBusinessDate("2026-01-15T12:00:00.000Z");
  if (!formatted.includes("15") || !formatted.includes("2026")) {
    throw new Error(`Expected Dominican-localized date, received: ${formatted}`);
  }
  if (!/a\.?\s*m\.?/i.test(formatted)) {
    throw new Error(`Expected 8:00 AM in America/Santo_Domingo, received: ${formatted}`);
  }
});
