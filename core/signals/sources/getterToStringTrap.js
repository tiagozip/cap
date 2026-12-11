export default ({ frame }) => {
  const win = frame();
  if (win === window) return null;
  const getter = win.Object.getOwnPropertyDescriptor(
    win.Navigator.prototype,
    "hardwareConcurrency",
  )?.get;
  if (!getter) return null;
  const { Function: savedFunction, Object: savedObject } = win;
  try {
    if (
      !Reflect.deleteProperty(win, "Function") ||
      !Reflect.deleteProperty(win, "Object")
    )
      return null;
    getter.toString();
    return false;
  } catch {
    return true;
  } finally {
    win.Function = savedFunction;
    win.Object = savedObject;
  }
};
