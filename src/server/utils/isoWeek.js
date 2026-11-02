/**
 * ISO 8601 week helpers: weeks start on Monday and week 1 is the week that
 * contains the first Thursday of the year.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Get the ISO week string in format YYYY-WXX (ISO week-year, not calendar year).
 * @param {Date} date
 * @returns {string} e.g. "2026-W03"
 */
export const getIsoWeekString = (date) => {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNumber = d.getUTCDay() || 7; // Monday = 1 ... Sunday = 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNumber); // Thursday of this ISO week
  const isoYear = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(((d - yearStart) / MS_PER_DAY + 1) / 7);
  return `${isoYear}-W${String(week).padStart(2, '0')}`;
};

/**
 * Get the Monday that starts ISO week `week` of ISO year `year`.
 * @param {number} year
 * @param {number} week
 * @returns {Date}
 */
export const getIsoWeekDate = (year, week) => {
  const jan4 = new Date(year, 0, 4);
  const week1Monday = new Date(jan4);
  week1Monday.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7));
  week1Monday.setHours(0, 0, 0, 0);

  const date = new Date(week1Monday);
  date.setDate(week1Monday.getDate() + (week - 1) * 7);
  return date;
};

/**
 * Get the Monday-to-Sunday range containing the given date.
 * @param {Date} date
 * @returns {{startDate: Date, endDate: Date}}
 */
export const getWeekRange = (date) => {
  const startDate = new Date(date);
  const daysSinceMonday = (startDate.getDay() + 6) % 7; // Monday = 0 ... Sunday = 6
  startDate.setDate(startDate.getDate() - daysSinceMonday);
  startDate.setHours(0, 0, 0, 0);

  const endDate = new Date(startDate);
  endDate.setDate(startDate.getDate() + 6);
  endDate.setHours(23, 59, 59, 999);

  return { startDate, endDate };
};
