export default () => [
  ...Object.getOwnPropertyNames(navigator).map((key) => `navigator.${key}`),
  ...Object.getOwnPropertyNames(screen).map((key) => `screen.${key}`),
];
