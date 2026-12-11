export default () => {
  const { style } = document.createElement("div");
  style.width = "calc(1px * sin(31415926535.8979 * cos(-271828.182846)))";
  return style.width || null;
};
