import i18n from '@/i18n';

const format = (options) => (value) => new Intl.DateTimeFormat(i18n.language, options).format(new Date(value));

// Dates and times on screen follow the interface language's own conventions (CLDR), not the browser's or a fixed pattern.
export const formatDateTime = format({ dateStyle: 'medium', timeStyle: 'medium' });
export const formatTime = format({ timeStyle: 'medium' });
export const formatWeekdayDate = format({ year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' });
export const formatMonthDayTime = format({ month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
// Chart axes have no room for the medium form.
export const formatNumericDate = format({ year: 'numeric', month: 'numeric', day: 'numeric' });
