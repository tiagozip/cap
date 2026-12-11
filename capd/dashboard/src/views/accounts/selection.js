const cell = (v) => {
  const s = /^[=+\-@\t\r]/.test(v ?? "") ? `'${v}` : String(v ?? "");
  return /[",;\t\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export function downloadCsv(name, header, rows) {
  const text = [header, ...rows].map((r) => r.map(cell).join(",")).join("\n");
  const href = URL.createObjectURL(
    new Blob([`${text}\n`], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
