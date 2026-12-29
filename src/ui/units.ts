export const distance = (m: number) =>
  (m < 1000 ? `${Math.max(Math.round(m / 5) * 5, 0)} m` : `${(m / 1609.344).toFixed(1)} mi`);

/** 5:07 */
export const duration = (seconds: number) => {
  const s = Math.round(Math.abs(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Against the timetable; positive is late. */
export const lateness = (late: number) =>
  (Math.round(late) === 0 ? 'On time' : `${duration(late)} ${late > 0 ? 'late' : 'early'}`);

/** Against the stop mark; positive is short of it. */
export const offMark = (off: number) =>
  (Math.abs(off) < 0.05 ? 'On the mark' : `${Math.abs(off).toFixed(1)} m ${off > 0 ? 'short' : 'past'}`);
