export default () => {
  const { plugins } = navigator;
  if (plugins === undefined) return null;
  return (
    Object.getPrototypeOf(plugins) === PluginArray.prototype &&
    Array.from(plugins).every(
      (plugin) => Object.getPrototypeOf(plugin) === Plugin.prototype,
    )
  );
};
