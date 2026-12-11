export default () => {
  const { mimeTypes } = navigator;
  if (mimeTypes === undefined) return null;
  return (
    Object.getPrototypeOf(mimeTypes) === MimeTypeArray.prototype &&
    Array.from(mimeTypes).every(
      (type) => Object.getPrototypeOf(type) === MimeType.prototype,
    )
  );
};
