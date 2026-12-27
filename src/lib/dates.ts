/** For example "Sat, Jan 9, 7:00 PM", in the phone's own time zone and style. */
export function formatSlot(date: Date): string {
  return date.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    // Only show the year when it isn't this one.
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}

/** Tomorrow at 7 pm: a sensible starting point for the time picker. */
export function tomorrowEvening(): Date {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(19, 0, 0, 0);
  return date;
}
