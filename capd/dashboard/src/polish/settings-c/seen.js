const seen = new Map();

export const recall = (path) => seen.get(path);

export const remember = (path, data) => {
  seen.set(path, data);
  return data;
};
