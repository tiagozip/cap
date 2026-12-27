import { cn } from "./utils.js";

export const tv =
  ({ base, variants, compoundVariants = [], defaultVariants }) =>
  (props = {}) => {
    const pick = (name) =>
      props[name] === undefined ? defaultVariants?.[name] : props[name];
    return cn(
      base,
      Object.keys(variants).map((name) => variants[name][pick(name)]),
      compoundVariants.map(({ class: classes, ...when }) =>
        Object.keys(when).every((name) => pick(name) === when[name])
          ? classes
          : "",
      ),
      props.class,
    );
  };
