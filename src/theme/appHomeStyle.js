import { isAppHome } from '@/services/deviceService';
import { ROUTES } from '@/routes/manifest';

// [light, dark] iOS system colors; pages read them through CSS variables so the appearance switches without a re-render.
const iosColors = {
  background: ['#F2F2F7', '#000000'],
  card: ['#FFFFFF', '#1C1C1E'],
  label: ['#000000', '#FFFFFF'],
  strongLabel: ['rgba(60,60,67,0.85)', 'rgba(235,235,245,0.85)'],
  secondaryLabel: ['rgba(60,60,67,0.6)', 'rgba(235,235,245,0.6)'],
  tertiaryLabel: ['rgba(60,60,67,0.3)', 'rgba(235,235,245,0.3)'],
  separator: ['rgba(60,60,67,0.18)', 'rgba(84,84,88,0.6)'],
  fill: ['rgba(118,118,128,0.12)', 'rgba(118,118,128,0.24)'],
  pressed: ['rgba(0,0,0,0.04)', 'rgba(255,255,255,0.08)'],
  pressedCard: ['#E5E5EA', '#2C2C2E'],
  elevated: ['#FFFFFF', '#2C2C2E'],
  segment: ['#FFFFFF', '#636366'],
  switchTrack: ['#E9E9EA', '#39393D'],
  sidebar: ['#FAFAFC', '#1C1C1E'],
  bar: ['rgba(255,255,255,0.8)', 'rgba(28,28,30,0.8)'],
  groupedBar: ['rgba(242,242,247,0.8)', 'rgba(0,0,0,0.8)'],
  menu: ['rgba(250,250,250,0.86)', 'rgba(44,44,46,0.86)'],
  tabBar: ['rgba(255,255,255,0.72)', 'rgba(28,28,30,0.72)'],
  tabBarBorder: ['rgba(255,255,255,0.8)', 'rgba(255,255,255,0.12)'],
  tabSelected: ['rgba(0,0,0,0.05)', 'rgba(255,255,255,0.1)'],
  hover: ['#F9F9FB', '#2C2C2E'],
  field: ['#FAFAFA', '#2C2C2E'],
  line: ['#F1F1F1', '#2C2C2E'],
  batteryTrack: ['rgba(0,0,0,0.12)', 'rgba(255,255,255,0.2)'],
  batteryTip: ['rgba(0,0,0,0.2)', 'rgba(255,255,255,0.3)'],
  wheel: ['#ededed', '#2C2C2E'],
  wheelLine: ['#d5d5d5', '#48484A'],
};

const colorVars = (index) =>
  Object.fromEntries(Object.entries(iosColors).map(([name, values]) => [`--ios-${name}`, values[index]]));

export const iosColorStyles = { ':root': colorVars(0), ':root[data-theme="dark"]': colorVars(1) };

// iOS system colors for the APP home tabs (grouped background, labels, fills, separators).
export const ios = {
  ...Object.fromEntries(Object.keys(iosColors).map((name) => [name, `var(--ios-${name})`])),
  tint: '#28AEB1',
  tintFill: 'rgba(40,174,177,0.14)',
  red: '#CC4A44',
  redFill: 'rgba(204,74,68,0.12)',
  cardRadius: '22px',
  spring: 'cubic-bezier(0.32, 0.72, 0, 1)',
};

// The one separator line for every list and panel; a border (not a 0.5px-tall box) so it lands on a single device pixel.
// Its box needs a real height (1px, line at the bottom): a box no taller than the line can snap to zero height in WebKit and vanish.
export const hairline = `0.5px solid ${ios.separator}`;

// The round button for a page-level action in the header (add, stop): a raised circle with the glyph inside,
// so it reads as a button on any background. Home's "+" and every page header's "+" share it.
export const circleButtonSx = {
  flexShrink: 0,
  width: 36,
  height: 36,
  p: 0,
  borderRadius: '50%',
  bgcolor: ios.elevated,
  color: ios.label,
  boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
  transition: `transform 0.2s ${ios.spring}`,
  '& .MuiSvgIcon-root': { fontSize: 24 },
  '&:hover': { bgcolor: ios.elevated },
  '&:active': { transform: 'scale(0.9)' },
  '&.Mui-disabled': { bgcolor: ios.elevated, color: ios.tertiaryLabel },
};

// A toolbar action (a table's "+", export, delete): the same raised circle, one size down so a row of them fits.
export const toolButtonSx = {
  ...circleButtonSx,
  width: 32,
  height: 32,
  '& .MuiSvgIcon-root': { fontSize: 19 },
};

// The one pull-down menu: a small menu that drops from the control it belongs to (account switcher, language,
// a table's rows-per-page). Plain CSS values so it works both as sx and inside a theme's styleOverrides.
// Choosing what to do with an item, or confirming a delete, is not this: that is the bottom ActionMenu.
export const pullDownMenuSx = {
  marginTop: '6px',
  borderRadius: '14px',
  backgroundImage: 'none',
  boxShadow: '0 12px 40px rgba(0,0,0,0.14), 0 0 0 0.5px rgba(0,0,0,0.06)',
  '& .MuiList-root': { paddingTop: '6px', paddingBottom: '6px' },
  '& .MuiMenuItem-root': { margin: '0 6px', minHeight: 40, borderRadius: '8px', fontSize: 15, color: ios.label },
  '& .MuiMenuItem-root:hover': { backgroundColor: ios.pressed },
  '& .MuiDivider-root': { margin: '6px 16px', borderColor: ios.separator },
};

// A list with nothing in it (devices, vision, contacts): no search box, only its icon or one line, centred and grey.
export const listEmptySx = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: '60vh',
  px: '20px',
  color: 'text.disabled',
  fontSize: 17,
  fontWeight: 600,
  textAlign: 'center',
};

export const appSectionLabelSx = {
  pl: '32px',
  pr: '16px',
  pt: '10px',
  pb: '8px',
  fontSize: 13,
  color: ios.secondaryLabel,
};

// The APP home look also serves PC and phone browsers; pages opened by the old native APP (fromType=app) keep theirs.
export const homeCards = isAppHome || new URLSearchParams(window.location.search).get('fromType') !== 'app';

// Browser routes drawn as cards on the grouped background.
export const pcCardPaths = ROUTES.filter((route) => route.pcCard).map((route) => route.path);

export const darkSx = (sx) => ({ 'html[data-theme="dark"] &': sx });

// Line art drawn for a white page (dark lines on a transparent ground): in the dark appearance the lines turn light
// and the colours keep their hue, so the picture sits on the page like in the light one.
// (screen: a picture with a white ground of its own becomes black, which then lets the page show through)
export const illustrationSx = darkSx({ filter: 'invert(1) hue-rotate(180deg)', mixBlendMode: 'screen' });

// Pointer-only feedback; touch screens keep the pressed state alone.
export const hoverSx = (sx) => ({ '@media (hover: hover)': { '&:hover': sx } });
