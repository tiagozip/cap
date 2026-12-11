export default () =>
  Object.getOwnPropertyDescriptor(document, "createElement") !== undefined;
