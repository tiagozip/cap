const TELLS = [
  ["geometry_quantized", "Camoufox"],
  ["juggler_package", "Playwright's Firefox"],
  ["document_intercepted", "Patchright"],
  ["stealth_patches", "stealth plugin"],
  ["stealth_descriptors", "stealth plugin"],
  ["automation_globals", "automation variables in the page"],
  ["html_automation_attr", "automation attribute in the page"],
  ["webdriver_true", "webdriver flag is on"],
  ["webdriver_stripped", "webdriver flag was hidden"],
  ["headless_token", "headless browser"],
  ["chrome_object_missing", "window.chrome is missing"],
  ["signals_bot", "failed browser checks"],
];

export const tell = (marks) => {
  const line = [
    ...new Set(
      TELLS.filter(([m]) => marks.includes(m)).map(([, words]) => words),
    ),
  ]
    .slice(0, 3)
    .join(", ");
  return line && line[0].toUpperCase() + line.slice(1);
};
