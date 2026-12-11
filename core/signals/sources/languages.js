export default () => {
  const { language, languages } = navigator;
  return Array.isArray(languages) && languages.length
    ? [...languages]
    : [language];
};
