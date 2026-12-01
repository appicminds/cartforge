/** Country calling codes for numbers written the local way ("0300 1234567"). */
const CALLING: Record<string, string> = {
  PK: "92",
  IN: "91",
  BD: "880",
  LK: "94",
  AE: "971",
  SA: "966",
  QA: "974",
  GB: "44",
  US: "1",
  CA: "1",
};

/**
 * A phone number as WhatsApp wants it in a wa.me link: international digits only.
 * "0300 1234567" in Pakistan → "923001234567"; "+44 7700 900123" → "447700900123".
 */
export function whatsappNumber(phone: string, country?: string | null): string | null {
  const trimmed = phone.trim();
  let d = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) return d.length >= 8 ? d : null;
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) {
    const code = country ? CALLING[country.toUpperCase()] : undefined;
    if (!code) return null;
    d = code + d.slice(1);
  }
  return d.length >= 8 ? d : null;
}

export function whatsappLink(phone: string | null, text: string, country?: string | null): string {
  const n = phone ? whatsappNumber(phone, country) : null;
  return `https://wa.me/${n ?? ""}?text=${encodeURIComponent(text)}`;
}
