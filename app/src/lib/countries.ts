/**
 * ISO 3166-1 alpha-2 country codes (subset used for validation + display).
 * Geography is stored normalized as ISO codes, never hard-coded to Africa.
 */
export const COUNTRIES: Record<string, string> = {
  DZ: "Algeria", AO: "Angola", BJ: "Benin", BW: "Botswana", BF: "Burkina Faso",
  BI: "Burundi", CM: "Cameroon", CV: "Cape Verde", CF: "Central African Republic",
  TD: "Chad", KM: "Comoros", CD: "DR Congo", CG: "Congo", CI: "Côte d'Ivoire",
  DJ: "Djibouti", EG: "Egypt", GQ: "Equatorial Guinea", ER: "Eritrea", SZ: "Eswatini",
  ET: "Ethiopia", GA: "Gabon", GM: "Gambia", GH: "Ghana", GN: "Guinea",
  GW: "Guinea-Bissau", KE: "Kenya", LS: "Lesotho", LR: "Liberia", LY: "Libya",
  MG: "Madagascar", MW: "Malawi", ML: "Mali", MR: "Mauritania", MU: "Mauritius",
  MA: "Morocco", MZ: "Mozambique", NA: "Namibia", NE: "Niger", NG: "Nigeria",
  RW: "Rwanda", ST: "São Tomé & Príncipe", SN: "Senegal", SC: "Seychelles",
  SL: "Sierra Leone", SO: "Somalia", ZA: "South Africa", SS: "South Sudan",
  SD: "Sudan", TZ: "Tanzania", TG: "Togo", TN: "Tunisia", UG: "Uganda",
  ZM: "Zambia", ZW: "Zimbabwe",
  GB: "United Kingdom", IE: "Ireland", FR: "France", DE: "Germany", NL: "Netherlands",
  BE: "Belgium", ES: "Spain", PT: "Portugal", IT: "Italy", AT: "Austria",
  SE: "Sweden", NO: "Norway", DK: "Denmark", FI: "Finland", PL: "Poland",
  CZ: "Czechia", HU: "Hungary", RO: "Romania", GR: "Greece", CH: "Switzerland",
  LU: "Luxembourg", SK: "Slovakia", SI: "Slovenia", HR: "Croatia", BG: "Bulgaria",
  EE: "Estonia", LV: "Latvia", LT: "Lithuania", MT: "Malta", CY: "Cyprus",
  IS: "Iceland", AL: "Albania", RS: "Serbia", UA: "Ukraine", TR: "Türkiye",
  US: "United States", CA: "Canada", MX: "Mexico", BR: "Brazil", AR: "Argentina",
  CL: "Chile", CO: "Colombia", PE: "Peru", CN: "China", JP: "Japan", KR: "South Korea",
  IN: "India", PK: "Pakistan", BD: "Bangladesh", VN: "Vietnam", TH: "Thailand",
  MY: "Malaysia", SG: "Singapore", ID: "Indonesia", PH: "Philippines", HK: "Hong Kong",
  TW: "Taiwan", AE: "UAE", SA: "Saudi Arabia", QA: "Qatar", KW: "Kuwait",
  IL: "Israel", AU: "Australia", NZ: "New Zealand",
};

export function isValidCountryCode(code: string): boolean {
  return /^[A-Z]{2}$/.test(code) && code in COUNTRIES;
}

export function countryName(code: string | null | undefined): string {
  if (!code) return "—";
  return COUNTRIES[code.toUpperCase()] ?? code;
}

/** Regional-indicator flag for an ISO 3166 alpha-2 code, "" for unknown. */
export function countryFlag(code: string | null | undefined): string {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return "";
  const u = code.toUpperCase();
  return String.fromCodePoint(0x1f1e6 + u.charCodeAt(0) - 65, 0x1f1e6 + u.charCodeAt(1) - 65);
}
