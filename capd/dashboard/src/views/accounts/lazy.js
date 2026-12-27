export const lazy = (load) => {
  let retry = null;
  return async () => {
    try {
      return (await (retry ? import(retry) : load())).default;
    } catch (error) {
      const failed = /https?:\/\/\S+/.exec(error?.message)?.[0];
      if (failed) {
        const next = new URL(failed);
        next.searchParams.set("retry", Date.now());
        retry = next.href;
      }
      throw error;
    }
  };
};
