export default async () => {
  const mod = await import("javascript-obfuscator");
  return mod.default ?? mod;
};
