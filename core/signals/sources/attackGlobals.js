const NAMES = ["beef", "BeefJS", "beef_init", "CoinHive"];

export default () => NAMES.filter((name) => name in window);
