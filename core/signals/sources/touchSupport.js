export default () => {
  let touchEvent = true;
  try {
    document.createEvent("TouchEvent");
  } catch {
    touchEvent = false;
  }
  return [
    Number(navigator.maxTouchPoints) || 0,
    touchEvent,
    "ontouchstart" in window,
  ];
};
