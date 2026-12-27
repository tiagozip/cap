import { Elysia } from "elysia";
import { runtime } from "#platform";

const WORTH_IT = 2048;

const isJson = (value) =>
  Array.isArray(value) ||
  (!!value && Object.getPrototypeOf(value) === Object.prototype);

const answerOf = ({ path, responseValue, set }) => {
  if (path.startsWith("/server/"))
    return isJson(responseValue)
      ? { text: JSON.stringify(responseValue), type: "application/json" }
      : null;
  const type = set.headers["content-type"];
  return typeof responseValue === "string" && type?.startsWith("text/html")
    ? { text: responseValue, type }
    : null;
};

export const compressAnswers = new Elysia({
  name: "compress-answers",
}).mapResponse({ as: "global" }, (context) => {
  const { request, set } = context;
  if (request.method !== "GET" || runtime !== "bun") return;
  if (!request.headers.get("accept-encoding")?.includes("gzip")) return;
  const answer = answerOf(context);
  if (!answer || answer.text.length < WORTH_IT) return;
  set.headers["content-type"] = answer.type;
  set.headers["content-encoding"] = "gzip";
  set.headers.vary = "Accept-Encoding";
  return new Response(Bun.gzipSync(answer.text, { level: 1 }), {
    headers: set.headers,
    status: typeof set.status === "number" ? set.status : 200,
  });
});
