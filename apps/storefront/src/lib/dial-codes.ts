/** International dialling codes for the countries checkout offers. */
// prettier-ignore
export const DIAL_CODES: Record<string, string> = {
  AD:"376",AE:"971",AG:"1",AL:"355",AM:"374",AO:"244",AR:"54",AT:"43",AU:"61",AZ:"994",
  BA:"387",BB:"1",BD:"880",BE:"32",BG:"359",BH:"973",BN:"673",BO:"591",BR:"55",BS:"1",
  BW:"267",BY:"375",BZ:"501",CA:"1",CH:"41",CL:"56",CN:"86",CO:"57",CR:"506",CY:"357",
  CZ:"420",DE:"49",DK:"45",DO:"1",DZ:"213",EC:"593",EE:"372",EG:"20",ES:"34",FI:"358",
  FJ:"679",FR:"33",GB:"44",GE:"995",GH:"233",GR:"30",GT:"502",HK:"852",HN:"504",HR:"385",
  HU:"36",ID:"62",IE:"353",IL:"972",IN:"91",IS:"354",IT:"39",JM:"1",JO:"962",JP:"81",
  KE:"254",KH:"855",KR:"82",KW:"965",KZ:"7",LB:"961",LI:"423",LK:"94",LT:"370",LU:"352",
  LV:"371",MA:"212",MC:"377",MD:"373",ME:"382",MK:"389",MN:"976",MO:"853",MT:"356",MU:"230",
  MX:"52",MY:"60",NG:"234",NI:"505",NL:"31",NO:"47",NP:"977",NZ:"64",OM:"968",PA:"507",
  PE:"51",PH:"63",PK:"92",PL:"48",PR:"1",PT:"351",PY:"595",QA:"974",RO:"40",RS:"381",
  SA:"966",SE:"46",SG:"65",SI:"386",SK:"421",SN:"221",SV:"503",TH:"66",TN:"216",TR:"90",
  TT:"1",TW:"886",TZ:"255",UA:"380",UG:"256",US:"1",UY:"598",UZ:"998",VN:"84",ZA:"27",
  ZM:"260",
};

/** Every code once, shortest first: "+1", "+7", "+20" … */
export const DIAL_OPTIONS = [...new Set(Object.values(DIAL_CODES))]
  .sort((a, b) => Number(a) - Number(b))
  .map((c) => `+${c}`);

/** Splits "+971 50 123 4567" into its code and the rest; the code is "" when unknown. */
export function splitPhone(phone: string | null | undefined): { code: string; number: string } {
  const p = (phone ?? "").trim();
  if (!p.startsWith("+")) return { code: "", number: p };
  const digits = p.slice(1).replace(/\D/g, "");
  // Longest code first, so "+971…" isn't read as "+97…".
  for (const len of [3, 2, 1]) {
    const code = `+${digits.slice(0, len)}`;
    if (DIAL_OPTIONS.includes(code)) {
      let rest = p.slice(1);
      for (let n = len; n > 0; rest = rest.slice(1)) if (/\d/.test(rest[0]!)) n--;
      return { code, number: rest.trim() };
    }
  }
  return { code: "", number: p };
}

/** "+971" + "050 123 4567" → "+971 50 123 4567" (the leading trunk 0 is dropped). */
export function joinPhone(code: string, number: string): string {
  const n = number.trim();
  if (!n || n.startsWith("+") || !/^\+\d{1,4}$/.test(code)) return n;
  return `${code} ${n.replace(/^0+/, "")}`;
}
