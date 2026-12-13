export default () => {
  const { plugins } = navigator;
  if (plugins === undefined) return null;
  const bad = [];
  if (typeof structuredClone === "function") {
    try {
      structuredClone(plugins);
      bad.push("clone");
    } catch (error) {
      if (error?.name !== "DataCloneError") bad.push("clone_error");
    }
  }
  if (plugins.length > 0) {
    try {
      const first = plugins[0];
      if (plugins.item(4294967296) !== first) bad.push("wrap");
      if (plugins.namedItem(first.name) !== first) bad.push("named");
      if (first.length > 0 && first[0].enabledPlugin !== first) {
        bad.push("back_ref");
      }
    } catch {
      bad.push("receiver");
    }
  }
  return bad;
};
