import { getContext, setContext } from "svelte";

const LOCKED = Symbol("locked");
const open = () => false;

export const lock = (locked) => setContext(LOCKED, locked);

export const lockState = () => getContext(LOCKED) ?? open;
