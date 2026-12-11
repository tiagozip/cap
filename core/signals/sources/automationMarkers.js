const MARKERS = [
  ["cefsharp", /^(CefSharp|cefSharp)$/],
  ["headless_chrome", /^domAutomation(Controller)?$/],
  ["nightmarejs", /^__nightmare$/],
  ["phantomjs", /^(callPhantom|_phantom)$/],
  [
    "selenium",
    /^(_selenium|callSelenium|_Selenium_IDE_Recorder)$/,
    /^__selenium_(evaluate|unwrapped)$/,
  ],
  [
    "webdriver",
    /^(__webdriverFunc|[a-z]{3}_[a-zA-Z0-9]{22}_(Array|JSON|Object|Promise|Proxy|Symbol))$/,
    /^(__(webdriver|fxdriver|driver)_(evaluate|unwrapped|script_fn|script_func|script_function)|\$[a-z]{3}_[a-zA-Z0-9]{22}_?)$/,
  ],
];

export default () => {
  const windowNames = Object.getOwnPropertyNames(window);
  const documentNames = Object.getOwnPropertyNames(document);
  return MARKERS.filter(
    ([, onWindow, onDocument]) =>
      windowNames.some((name) => onWindow.test(name)) ||
      documentNames.some((name) => onDocument?.test(name)),
  ).map(([tool]) => tool);
};
