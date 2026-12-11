export default () => {
  const { languages } = navigator;
  return Array.isArray(languages) ? !Object.isFrozen(languages) : null;
};
