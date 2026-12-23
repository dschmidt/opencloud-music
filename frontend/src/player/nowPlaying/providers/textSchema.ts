import { z } from 'zod'

/** the text without spaces around it, `undefined` for an empty one or anything else */
export const textSchema = z.string().trim().min(1).optional().catch(undefined)
