const build = async (opts) => {
  const { generateInstrumentation } = await import(
    new URL("../../../core/src/instrumentation.js", import.meta.url).href
  );
  const { instrumentation, ...meta } = await generateInstrumentation({
    blockAutomatedBrowsers: true,
    blockAutomatedInteractions: true,
    compress: false,
    ttlMs: 3650 * 86_400_000,
    ...opts,
  });
  return { instrumentation, meta };
};

export default {
  async load() {
    return {
      demo: await build({ behavior: true, behaviorEnforced: true }),
      check: await build({}),
    };
  },
};
