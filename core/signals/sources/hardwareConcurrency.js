export default () => {
  const cores = Number(navigator.hardwareConcurrency);
  return Number.isInteger(cores) ? cores : null;
};
