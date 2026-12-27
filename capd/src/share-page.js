import { servePage } from "#static";

const RANGES = {
  today: "today",
  yesterday: "yesterday",
  last7days: "in the last 7 days",
  last28days: "in the last 28 days",
  last91days: "in the last 3 months",
  alltime: "",
};

export const shareRange = (value) =>
  Object.hasOwn(RANGES, value ?? "") ? value : "last7days";

const nf = new Intl.NumberFormat("en-US");
const short = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const attempts = (n) => `${nf.format(n)} ${n === 1 ? "attempt" : "attempts"}`;
const sentence = (...parts) => `${parts.filter(Boolean).join(" ")}.`;

export const shareWords = ({ stats }, range) => {
  const passed = stats.verified;
  const stopped = stats.failed + stats.blocked;
  const all = passed + stopped;
  const when = RANGES[range];
  if (!all)
    return { title: "", description: sentence("No traffic", when || "yet") };
  if (!stopped)
    return {
      title: `${attempts(all)} passed`,
      description: sentence(
        all === 1 ? "1 attempt passed" : `All ${attempts(all)} passed`,
        when,
      ),
      number: all,
      text: [all === 1 ? "attempt passed" : "attempts passed", when]
        .filter(Boolean)
        .join(" "),
    };
  return {
    title: `${attempts(stopped)} stopped`,
    description: sentence(
      `Cap stopped ${nf.format(stopped)} of ${attempts(all)}`,
      when,
    ),
    number: stopped,
    text: [`of ${attempts(all)} stopped`, when].filter(Boolean).join(" "),
  };
};

export const shareNumber = (n) => (n < 1e7 ? nf.format(n) : short.format(n));

const encode = (text) =>
  String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const REPLACED =
  /[ \t]*(?:<title>[^<]*<\/title>|<meta (?:name="(?:robots|description)"|property="og:)[^>]*>)\n?/g;

export const sharePage = async (set, { base, title, meta, indexed, data }) => {
  const html = await servePage("share.html", set, undefined, base);
  if (!html.includes("</head>")) return html;
  const tags = Object.entries(meta)
    .filter(([, content]) => content)
    .map(
      ([name, content]) =>
        `<meta ${name.startsWith("og:") ? "property" : "name"}="${name}" content="${encode(content)}" />`,
    );
  const head = [
    `<title>${encode(title)}</title>`,
    ...(indexed ? [] : ['<meta name="robots" content="noindex" />']),
    ...tags,
    `<script type="application/json" id="share-data">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>`,
  ].join("\n    ");
  return html
    .replace(REPLACED, "")
    .replace("</head>", () => `  ${head}\n  </head>`);
};
