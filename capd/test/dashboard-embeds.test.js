import { describe, expect, test } from "bun:test";
import { frameworkComponent } from "../dashboard/src/polish/first-run/embeds.js";

describe("dashboard embed snippets", () => {
  test("point self-hosted snippets at capd's pako copy", () => {
    const snippet = frameworkComponent(
      "react",
      "https://cap.example/abc/",
      { selfHosted: true, widget: "0.1.69" },
      "https://cap.example",
    ).code;

    expect(snippet).toContain(
      'window.CAP_PAKO_URL = "https://cap.example/assets/pako_inflate.min.js";',
    );
  });

  test("leave pako unset when files come from jsDelivr", () => {
    const snippet = frameworkComponent(
      "react",
      "https://cap.example/abc/",
      { selfHosted: false, widget: "0.1.69" },
      "https://cap.example",
    ).code;

    expect(snippet).not.toContain("CAP_PAKO_URL");
  });
});
