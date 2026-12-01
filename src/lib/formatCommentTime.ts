const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number): string => String(n).padStart(2, '0');

export function parseStamp(stamp: string): Date {
  // SQLite CURRENT_TIMESTAMP has no zone and is UTC
  const hasZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(stamp);
  return new Date(hasZone ? stamp : `${stamp.replace(' ', 'T')}Z`);
}

export function formatCommentTime(stamp: string, now: Date = new Date()): string {
  const date = parseStamp(stamp);
  if (Number.isNaN(date.getTime())) return '';

  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const dayDiff = Math.round(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) /
      86_400_000
  );

  if (dayDiff === 0) return `${time} Today`;
  if (dayDiff === 1) return `${time} Yesterday`;
  const day = `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return date.getFullYear() === now.getFullYear() ? `${day}, ${time}` : `${day} ${date.getFullYear()}, ${time}`;
}
