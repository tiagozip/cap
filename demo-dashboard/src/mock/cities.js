import { COUNTRY_ZONES } from "../../../capd/src/policy/zones.js";

export const CITIES = {
  US: [
    ["New York", 40.71, -74.01, 8],
    ["Los Angeles", 34.05, -118.24, 6],
    ["Chicago", 41.88, -87.63, 4],
    ["Dallas", 32.78, -96.8, 3],
    ["Seattle", 47.61, -122.33, 3],
    ["Ashburn", 39.04, -77.49, 2],
    ["Miami", 25.76, -80.19, 2],
    ["Atlanta", 33.75, -84.39, 2],
  ],
  DE: [
    ["Berlin", 52.52, 13.4, 4],
    ["Frankfurt am Main", 50.11, 8.68, 4],
    ["Munich", 48.14, 11.58, 3],
    ["Hamburg", 53.55, 9.99, 2],
    ["Falkenstein", 50.48, 12.37, 1],
  ],
  GB: [
    ["London", 51.51, -0.13, 7],
    ["Manchester", 53.48, -2.24, 2],
    ["Birmingham", 52.49, -1.9, 2],
    ["Edinburgh", 55.95, -3.19, 1],
  ],
  IN: [
    ["Mumbai", 19.08, 72.88, 4],
    ["Bengaluru", 12.97, 77.59, 4],
    ["Delhi", 28.7, 77.1, 4],
    ["Chennai", 13.08, 80.27, 2],
    ["Hyderabad", 17.39, 78.49, 2],
  ],
  BR: [
    ["São Paulo", -23.55, -46.63, 5],
    ["Rio de Janeiro", -22.91, -43.17, 3],
    ["Belo Horizonte", -19.92, -43.94, 1],
    ["Brasília", -15.79, -47.88, 1],
  ],
  FR: [
    ["Paris", 48.86, 2.35, 6],
    ["Lyon", 45.76, 4.84, 2],
    ["Marseille", 43.3, 5.37, 2],
    ["Roubaix", 50.69, 3.18, 1],
  ],
  CA: [
    ["Toronto", 43.65, -79.38, 4],
    ["Montreal", 45.5, -73.57, 3],
    ["Vancouver", 49.28, -123.12, 2],
    ["Beauharnois", 45.31, -73.87, 1],
  ],
  JP: [
    ["Tokyo", 35.68, 139.69, 7],
    ["Osaka", 34.69, 135.5, 3],
    ["Nagoya", 35.18, 136.91, 1],
  ],
  ES: [
    ["Madrid", 40.42, -3.7, 4],
    ["Barcelona", 41.39, 2.17, 3],
    ["Valencia", 39.47, -0.38, 1],
  ],
  IT: [
    ["Milan", 45.46, 9.19, 4],
    ["Rome", 41.9, 12.5, 3],
    ["Turin", 45.07, 7.69, 1],
  ],
  NL: [
    ["Amsterdam", 52.37, 4.9, 6],
    ["Rotterdam", 51.92, 4.48, 2],
    ["Eemshaven", 53.44, 6.83, 1],
  ],
  MX: [
    ["Mexico City", 19.43, -99.13, 5],
    ["Guadalajara", 20.66, -103.35, 2],
    ["Monterrey", 25.69, -100.32, 2],
  ],
  AU: [
    ["Sydney", -33.87, 151.21, 5],
    ["Melbourne", -37.81, 144.96, 4],
    ["Brisbane", -27.47, 153.03, 2],
    ["Perth", -31.95, 115.86, 1],
  ],
  PL: [
    ["Warsaw", 52.23, 21.01, 4],
    ["Kraków", 50.06, 19.94, 2],
    ["Wrocław", 51.11, 17.03, 1],
  ],
  ID: [
    ["Jakarta", -6.21, 106.85, 5],
    ["Surabaya", -7.25, 112.75, 2],
    ["Bandung", -6.92, 107.62, 1],
  ],
  KR: [
    ["Seoul", 37.57, 126.98, 6],
    ["Busan", 35.18, 129.08, 2],
  ],
  PT: [
    ["Lisbon", 38.72, -9.14, 5],
    ["Porto", 41.15, -8.61, 3],
    ["Braga", 41.55, -8.43, 1],
  ],
  TR: [
    ["Istanbul", 41.01, 28.98, 5],
    ["Ankara", 39.93, 32.86, 2],
    ["Izmir", 38.42, 27.14, 1],
  ],
  SE: [
    ["Stockholm", 59.33, 18.07, 4],
    ["Gothenburg", 57.71, 11.97, 2],
  ],
  PH: [
    ["Manila", 14.6, 120.98, 4],
    ["Cebu City", 10.32, 123.89, 1],
  ],
  VN: [
    ["Ho Chi Minh City", 10.82, 106.63, 4],
    ["Hanoi", 21.03, 105.85, 3],
  ],
  AR: [
    ["Buenos Aires", -34.6, -58.38, 5],
    ["Córdoba", -31.42, -64.18, 1],
  ],
  CH: [
    ["Zurich", 47.38, 8.54, 4],
    ["Geneva", 46.2, 6.14, 2],
  ],
  BE: [
    ["Brussels", 50.85, 4.35, 4],
    ["Antwerp", 51.22, 4.4, 2],
    ["Saint-Ghislain", 50.45, 3.82, 1],
  ],
  NG: [
    ["Lagos", 6.52, 3.38, 5],
    ["Abuja", 9.08, 7.4, 2],
  ],
  ZA: [
    ["Johannesburg", -26.2, 28.05, 4],
    ["Cape Town", -33.92, 18.42, 3],
  ],
  UA: [
    ["Kyiv", 50.45, 30.52, 4],
    ["Lviv", 49.84, 24.03, 2],
  ],
  AT: [
    ["Vienna", 48.21, 16.37, 4],
    ["Graz", 47.07, 15.44, 1],
  ],
  SG: [["Singapore", 1.35, 103.82, 1]],
  IE: [
    ["Dublin", 53.35, -6.26, 5],
    ["Cork", 51.9, -8.47, 1],
  ],
  XK: [
    ["Pristina", 42.66, 21.17, 3],
    ["Prizren", 42.21, 20.74, 1],
  ],
  TW: [
    ["Taipei", 25.03, 121.57, 4],
    ["Kaohsiung", 22.63, 120.3, 1],
  ],
  RU: [
    ["Moscow", 55.76, 37.62, 5],
    ["Saint Petersburg", 59.93, 30.36, 2],
  ],
  NZ: [
    ["Auckland", -36.85, 174.76, 3],
    ["Wellington", -41.29, 174.78, 1],
  ],
  EG: [
    ["Cairo", 30.04, 31.24, 4],
    ["Alexandria", 31.2, 29.92, 1],
  ],
  CN: [
    ["Shanghai", 31.23, 121.47, 3],
    ["Beijing", 39.9, 116.41, 3],
    ["Shenzhen", 22.54, 114.06, 2],
  ],
  FI: [
    ["Helsinki", 60.17, 24.94, 3],
    ["Tuusula", 60.4, 25.03, 1],
  ],
  RO: [
    ["Bucharest", 44.43, 26.1, 3],
    ["Cluj-Napoca", 46.77, 23.6, 1],
  ],
  KP: [["Pyongyang", 39.04, 125.76, 1]],
};

const memo = (fn) => {
  const known = new Map();
  return (key) => {
    if (!known.has(key)) known.set(key, fn(key));
    return known.get(key);
  };
};

const offset = memo((zone) => {
  const name =
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "longOffset",
    })
      .formatToParts(0)
      .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const [, sign, h = "0", m = "0"] =
    /GMT([+-])?(\d+)?:?(\d+)?/.exec(name) ?? [];
  return (sign === "-" ? -1 : 1) * (Number(h) + Number(m) / 60);
});

const totalOf = memo((country) =>
  CITIES[country].reduce((s, c) => s + c[3], 0),
);

const zoneOf = memo((place) => {
  const [country, city, lon] = place.split("|");
  const zones = COUNTRY_ZONES[country] ?? [];
  const named = zones.find((z) => z.endsWith(`/${city.replaceAll(" ", "_")}`));
  if (named || zones.length < 2) return named ?? zones[0] ?? null;
  return zones.reduce((best, z) =>
    Math.abs(offset(z) - lon / 15) < Math.abs(offset(best) - lon / 15)
      ? z
      : best,
  );
});

export const zoneFor = ({ country, city, lon }) =>
  city ? zoneOf(`${country}|${city}|${lon}`) : null;

export const cityFor = (country, seed) => {
  const list = CITIES[country];
  if (!list) return null;
  let at =
    ((Math.imul(seed + 1, 2654435761) >>> 0) / 2 ** 32) * totalOf(country);
  for (const [city, lat, lon, w] of list) {
    at -= w;
    if (at >= 0) continue;
    return { city, lat, lon };
  }
  return null;
};
