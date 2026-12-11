export default () => {
  const { process } = window;
  if (process === undefined) return null;
  return (
    typeof process?.versions?.node === "string" ||
    Object.prototype.toString.call(process) === "[object process]"
  );
};
