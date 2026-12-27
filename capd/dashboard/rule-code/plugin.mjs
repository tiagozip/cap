import { extractRuleCode } from "./extract.mjs";

const NAME = "virtual:cap-rule-code";
const RESOLVED = `\0${NAME}`;

export const ruleCode = () => ({
  name: "cap-rule-code",
  resolveId: (id) => (id === NAME ? RESOLVED : null),
  async load(id) {
    if (id !== RESOLVED) return null;
    const { files, ...found } = await extractRuleCode();
    for (const file of files) this.addWatchFile(file);
    return `export default JSON.parse(${JSON.stringify(JSON.stringify(found))});`;
  },
});
