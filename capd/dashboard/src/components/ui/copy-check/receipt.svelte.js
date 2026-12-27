export const createReceipt = () => {
  let copied = $state(false);
  let timer = 0;
  return {
    get copied() {
      return copied;
    },
    mark() {
      copied = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        copied = false;
      }, 1500);
    },
  };
};
