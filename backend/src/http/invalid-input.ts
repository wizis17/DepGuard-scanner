import type { Response } from "express";
import type { z } from "zod";

/** Sends 400 in the guide §15 format, with the first problem for each invalid field. */
export function invalidInput(res: Response, error: z.ZodError) {
  const details: { field: string; message: string }[] = [];
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "body");
    if (!details.some((d) => d.field === field)) details.push({ field, message: issue.message });
  }
  res.status(400).json({ error: "Invalid input", details });
}
