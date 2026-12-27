const FLAGS = [
  ["#e40303", "#ff8c00", "#ffed00", "#008026", "#3558c0", "#8c35a0"],
  ["#5bcefa", "#f5a9b8", "#ffffff", "#f5a9b8", "#5bcefa"],
  ["#d52d00", "#ff9a56", "#ffffff", "#d362a4", "#a30262"],
  ["#d60270", "#d60270", "#9b4f96", "#2a55d0", "#2a55d0"],
  ["#ff218c", "#ffd800", "#21b1ff"],
];

export const LENGTH = 1300;
export const pickFlag = () => FLAGS[Math.floor(Math.random() * FLAGS.length)];
