export default () => {
  if (typeof Request !== "function" || typeof Proxy !== "function") {
    return null;
  }
  const reads = [];
  const init = new Proxy(
    {},
    {
      get(_target, key) {
        reads.push(typeof key === "symbol" ? "@" : key);
      },
      has(_target, key) {
        reads.push(`?${typeof key === "symbol" ? "@" : key}`);
        return false;
      },
    },
  );
  new Request("https://cap.invalid/", init);
  return reads.slice(0, 40);
};
