const UNREACHABLE = /failed to fetch|load failed|networkerror|err_network/i;
const UNREADABLE = /json|unexpected (token|end)|unrecognized token/i;

export const reason = (error, title = "") => {
  const text = String(error ?? "").trim();
  if (UNREACHABLE.test(text))
    return navigator.onLine
      ? "Cap's server isn't answering. Check that it's running."
      : "You're offline.";
  if (UNREADABLE.test(text))
    return "Something between you and Cap's server answered instead of it, like a proxy or a login page.";
  if (!text) return "";
  const said = text.replace(/[.!]+$/, "");
  if (said.toLowerCase() === title.toLowerCase()) return "";
  return /[.!?]$/.test(text) ? text : `${text}.`;
};
