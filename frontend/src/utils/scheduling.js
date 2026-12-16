// All meetings, including labs and secondary days, must fit the same constraints.
export function fitsLimits(section, limits = {}) {
  return section.time_slots.every(
    ({ day, start, end }) =>
      !limits.avoid?.includes(day) &&
      (!limits.only?.length || limits.only.includes(day)) &&
      (!limits.start || start >= limits.start) &&
      (!limits.end || end <= limits.end),
  );
}
