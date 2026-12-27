const hashId = () => {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return "";
  }
};

export const markRow = () => {
  for (const row of document.querySelectorAll(".vp-doc tr.is-target")) row.classList.remove("is-target");
  const row = document.getElementById(hashId())?.closest(".vp-doc tr");
  if (!row) return;
  row.getBoundingClientRect();
  row.classList.add("is-target");
};

export const placeRowLinks = () => {
  for (const target of document.querySelectorAll(".vp-doc tr[id], .vp-doc td > code[id]")) {
    const row = target.matches("tr");
    const host = row ? target.cells[0] : target;
    if (host.querySelector(":scope > .row-link")) continue;
    const link = document.createElement("a");
    link.className = "row-link";
    link.href = `#${encodeURIComponent(target.id)}`;
    link.setAttribute("aria-label", `# ${(host.querySelector("code") ?? host).textContent.trim()}`);
    host.append(link);
  }
};
