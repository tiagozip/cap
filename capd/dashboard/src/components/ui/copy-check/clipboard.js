export const writeClipboard = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {}
  const focused = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  (focused?.parentElement ?? document.body).append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  focused?.focus();
  if (!copied) throw new Error("Couldn't copy to the clipboard");
};
