/** the text without spaces around it, `undefined` for an empty one or anything else */
export const toText = (value: unknown) =>
  typeof value === 'string' ? value.trim() || undefined : undefined
