const SPELLING = {
  asn: "ASN",
  cors: "CORS",
  hashwx: "HashWX",
  ip: "IP",
  ips: "IPs",
  sha256: "SHA-256",
  ua: "UA",
};

export const settingWords = (key) =>
  key
    .replace(/\./g, " ")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/\w+/g, (word) => SPELLING[word] ?? word);
