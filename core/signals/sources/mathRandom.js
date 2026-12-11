export default () =>
  Array.from({ length: 6 }, () => Math.floor(Math.random() * 2 ** 31));
