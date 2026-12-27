export const popdown = () => {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    duration: 80,
    css: (t) => `opacity:${t};scale:${calm ? 1 : 0.99 + t * 0.01}`,
  };
};
