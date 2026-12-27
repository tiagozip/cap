export const reloadAfterUpgrade = (entry) => {
  const file = new URL(entry).pathname.split("/").at(-1);
  addEventListener("vite:preloadError", async () => {
    const page = await fetch(location.pathname, { cache: "no-store" })
      .then((r) => (r.ok ? r.text() : ""))
      .catch(() => "");
    if (page && !page.includes(file)) location.reload();
  });
};
