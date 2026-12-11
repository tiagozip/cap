export default () => {
  const { platform, maxTouchPoints } = navigator;
  return platform === "MacIntel" && maxTouchPoints > 1 ? "iPad" : platform;
};
