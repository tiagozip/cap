export default () => {
  const memory = Number(navigator.deviceMemory);
  return Number.isNaN(memory) ? null : memory;
};
