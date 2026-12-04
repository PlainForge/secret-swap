// Picks a holiday look based on today's date. Override with ?theme=christmas|newyear|valentine|halloween|default
const THEMES = {
  christmas: { particles: 'snow', emoji: '🎄', gift: '🎁', tagline: 'Ho ho ho — who did you get?' },
  newyear: { particles: 'confetti', emoji: '🎆', gift: '🎁', tagline: 'New year, new surprises' },
  valentine: { particles: 'hearts', emoji: '💝', gift: '💌', tagline: 'Spread some secret love' },
  halloween: { particles: 'leaves', emoji: '🎃', gift: '🍬', tagline: 'Trick or treat… or gift?' },
  default: { particles: 'sparkles', emoji: '✨', gift: '🎁', tagline: 'Secret gifts for any occasion' },
};

function pick(d = new Date()) {
  const m = d.getMonth() + 1, day = d.getDate();
  if (m === 12 && day <= 26) return 'christmas';
  if ((m === 12 && day >= 27) || (m === 1 && day <= 2)) return 'newyear';
  if (m === 2 && day >= 6 && day <= 14) return 'valentine';
  if (m === 10 && day >= 20) return 'halloween';
  return 'default';
}

// index.html picks the theme before first paint (same rules); fall back to pick() if it's missing.
const fromPage = document.documentElement.dataset.theme;
const override = new URLSearchParams(location.search).get('theme');
export const themeName = THEMES[fromPage] ? fromPage : THEMES[override] ? override : pick();
export const theme = { name: themeName, ...THEMES[themeName] };
