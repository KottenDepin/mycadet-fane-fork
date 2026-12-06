/** Whether `value` is one of `list`, narrowing it to the list's member type. */
export function isOneOf<T extends string>(
  list: readonly T[],
  value: string,
): value is T {
  return list.some((item) => item === value);
}
