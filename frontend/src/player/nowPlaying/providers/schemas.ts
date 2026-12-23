import { z } from 'zod'

/** the text without spaces around it, `undefined` for an empty one or anything else */
export const textSchema = z.string().trim().min(1).optional().catch(undefined)

export const secondsSchema = z.number().positive().optional().catch(undefined)

export const pictureUrlSchema = z
  .url({ protocol: /^https$/ })
  .optional()
  .catch(undefined)
