export default () => {
  if (!matchMedia("(monochrome)").matches) return 0;
  for (let bits = 1; bits <= 32; bits++) {
    if (matchMedia(`(monochrome: ${bits})`).matches) return bits;
  }
  return null;
};
