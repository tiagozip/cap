export const VERIFY = `import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(header, rawBody, secret) {
  const { t, v1 = "" } = Object.fromEntries(
    header.split(",").map((part) => part.split("=")),
  );
  const age = Math.abs(Date.now() / 1000 - Number(t));
  if (age > 300) return false;
  const mac = createHmac("sha256", secret)
    .update(\`\${t}.\${rawBody}\`)
    .digest("hex");
  return (
    v1.length === mac.length &&
    timingSafeEqual(Buffer.from(v1), Buffer.from(mac))
  );
}
`;
