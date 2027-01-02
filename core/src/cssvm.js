import { prngFromHash } from "./prng.js";

export function makeCssProgram(seed) {
  const bytes = prngFromHash(seed, 36)
    .match(/../g)
    .map((b) => parseInt(b, 16));
  return { registers: bytes.slice(0, 3), code: bytes.slice(3) };
}

export function evaluateCssProgram({ registers, code }) {
  let [a, b, c] = registers;
  for (const byte of code) {
    const operand = byte & 127;
    const value = byte & 128 ? a * (2 * operand + 1) + c : a - b + operand;
    [a, b, c] = [b, c, value & 255];
  }
  return a + 256 * b + 65536 * c;
}

/*
* NOTE Firefox 157 rounds odd positive calc() results above 2^23
 * up by one when converting them to an integer z-index
 */
const SIGNED_24_OFFSET = 1 << 23;

export function clientCssProgram({ registers, code }) {
  const ref = (i) => `var(--r${i})`;
  const rules = registers.map((n, i) => `--r${i}:${n}`);
  for (const [i, byte] of code.entries()) {
    const operand = byte & 127;
    const expr =
      byte & 128
        ? `${ref(i)} * ${2 * operand + 1} + ${ref(i + 2)}`
        : `${ref(i)} - ${ref(i + 1)} + ${operand}`;
    rules.push(`--r${i + 3}:mod(${expr},256)`);
  }
  const n = code.length;
  rules.push(
    `z-index:calc(${ref(n)} + 256 * ${ref(n + 1)} + 65536 * (${ref(n + 2)} - 128))`,
  );
  return `function(){
    if(typeof document==="undefined"||typeof getComputedStyle!=="function")return -1;
    if(typeof CSS!=="undefined"&&typeof CSS.supports==="function"&&!CSS.supports("z-index","mod(-1,256)"))return null;
    var el=document.createElement("div");
    el.style.cssText="position:absolute;visibility:hidden;${rules.join(";")}";
    document.body.appendChild(el);
    try{
      var z=getComputedStyle(el).zIndex;
      return z&&Number.isInteger(+z)?+z+${SIGNED_24_OFFSET}:-1;
    }finally{el.remove()}
  }`;
}
