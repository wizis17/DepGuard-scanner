import type { Response } from "express";
import type { z } from "zod";

export interface FieldProblem {
  field: string;
  message: string;
}

/** Sends 400 in the guide §15 format, with the first problem for each invalid field. */
export function invalidInput(res: Response, error: z.ZodError) {
  const details: FieldProblem[] = [];
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "body");
    if (!details.some((d) => d.field === field)) details.push({ field, message: issue.message });
  }
  sendInvalid(res, details);
}

/** Guide §15 error format with field details; 400 "Invalid input" unless told otherwise. */
export function sendInvalid(res: Response, details: FieldProblem[], status = 400, error = "Invalid input") {
  res.status(status).json({ error, details });
}
