export const canExport = () => false;
export const exportFile = () => {
  throw new Error("Not available on Workers");
};
