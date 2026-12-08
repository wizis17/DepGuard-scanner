/** Turns the API's `details: [{ field, message }]` (guide §15) into one message per field. */
export function byField(details: { field: string; message: string }[]): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const { field, message } of details) errors[field] ??= message
  return errors
}
