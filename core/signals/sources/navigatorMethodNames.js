export default () => {
  const proto = Object.getPrototypeOf(navigator);
  return Object.getOwnPropertyNames(proto).flatMap((key) => {
    if (key === "constructor") return [];
    const { value } =
      Object.getOwnPropertyDescriptor(navigator, key) ??
      Object.getOwnPropertyDescriptor(proto, key);
    return typeof value === "function" && value.name !== key
      ? [[key, String(value.name)]]
      : [];
  });
};
