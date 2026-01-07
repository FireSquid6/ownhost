export function dateOneMonthFromNow(): Date {
  const date = new Date();
  date.setMonth(date.getMonth() + 1);
  return date;
}

export function dateOneHourFromNow(): Date {
  const date = new Date();
  date.setHours(date.getHours() + 1);
  return date;
}
