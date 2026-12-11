export default () => {
  const value = new Float32Array([Number.POSITIVE_INFINITY]);
  value[0] -= value[0];
  return new Uint8Array(value.buffer)[3];
};
