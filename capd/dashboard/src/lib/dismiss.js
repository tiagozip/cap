export const dismissMenus = () => dispatchEvent(new Event("cap:dismiss"));

export const onDismiss = (close) => {
  const events = ["popstate", "cap:dismiss"];
  for (const name of events) addEventListener(name, close);
  return () => {
    for (const name of events) removeEventListener(name, close);
  };
};
