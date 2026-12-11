import { describe, expect, test } from "bun:test";
import { zoneMismatch } from "../src/policy/timezone.js";

describe("timezone against IP country", () => {
  const july = Date.UTC(2026, 6, 1);

  test("a zone of the country or one with the same offset fits", () => {
    expect(zoneMismatch("Europe/Lisbon", "PT", july)).toBe(false);
    expect(zoneMismatch("Europe/Paris", "DE", july)).toBe(false);
    expect(zoneMismatch("Asia/Calcutta", "IN", july)).toBe(false);
  });

  test("a zone with an offset the country never uses is flagged", () => {
    expect(zoneMismatch("Europe/Berlin", "PT", july)).toBe(true);
    expect(zoneMismatch("Asia/Shanghai", "US", july)).toBe(true);
  });

  test("UTC, unknown zones and missing data are never flagged", () => {
    expect(zoneMismatch("UTC", "BR", july)).toBe(false);
    expect(zoneMismatch("Etc/GMT", "BR", july)).toBe(false);
    expect(zoneMismatch("Nope/Zone", "BR", july)).toBe(false);
    expect(zoneMismatch(null, "BR", july)).toBe(false);
    expect(zoneMismatch("Europe/Berlin", null, july)).toBe(false);
    expect(zoneMismatch("Europe/Berlin", "XX", july)).toBe(false);
  });
});
