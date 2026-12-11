export default ({ frame }) => {
  if (typeof window.mozInnerScreenX !== "number") return null;
  const win = frame();
  const radio = win.document.createElement("input");
  radio.type = "radio";
  win.document.body.appendChild(radio);
  const family = win.getComputedStyle(radio).fontFamily;
  radio.remove();
  return family;
};
