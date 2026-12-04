export const COUNTRIES = [
  { code: '+1', flag: '🇺🇸', name: 'US/CA' },
  { code: '+63', flag: '🇵🇭', name: 'PH' },
  { code: '+44', flag: '🇬🇧', name: 'UK' },
  { code: '+61', flag: '🇦🇺', name: 'AU' },
  { code: '+64', flag: '🇳🇿', name: 'NZ' },
  { code: '+65', flag: '🇸🇬', name: 'SG' },
  { code: '+91', flag: '🇮🇳', name: 'IN' },
  { code: '+52', flag: '🇲🇽', name: 'MX' },
  { code: '+49', flag: '🇩🇪', name: 'DE' },
  { code: '+33', flag: '🇫🇷', name: 'FR' },
  { code: '+34', flag: '🇪🇸', name: 'ES' },
  { code: '+81', flag: '🇯🇵', name: 'JP' },
  { code: '+82', flag: '🇰🇷', name: 'KR' },
  { code: '+971', flag: '🇦🇪', name: 'AE' },
];

export const getCountry = () => localStorage.getItem('ss-cc') || '+1';
export const saveCountry = (c) => localStorage.setItem('ss-cc', c);

// Turns "(555) 123-4567" + "+1" into "+15551234567". Numbers typed with a leading + keep their own code.
export function toE164(raw, cc) {
  const s = String(raw || '').trim();
  if (!s) return null;
  let digits = s.replace(/[^\d]/g, '');
  let out;
  if (s.startsWith('+')) out = '+' + digits;
  else {
    if (cc !== '+1' && digits.startsWith('0')) digits = digits.slice(1); // drop trunk 0 (e.g. PH 09xx)
    if (cc === '+1' && digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
    out = cc + digits;
  }
  return /^\+[1-9]\d{7,14}$/.test(out) ? out : null;
}

export function prettyPhone(e164) {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164 || '');
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

// Opens the device's Messages app pre-filled (fallback when server SMS isn't configured).
export function smsLink(phones, body) {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const b = encodeURIComponent(body);
  if (ios) return phones.length > 1 ? `sms:/open?addresses=${phones.join(',')}&body=${b}` : `sms:${phones[0]}&body=${b}`;
  return `sms:${phones.join(';')}?body=${b}`;
}
