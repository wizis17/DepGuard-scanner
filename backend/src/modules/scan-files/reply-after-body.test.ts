import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { replyAfterBody } from "./reply-after-body.js";

const MB = 1024 * 1024;

/** An app that rejects every upload at once, without reading it, like requireAuth does. */
function rejectingApp(maxBytes: number) {
  const app = express();
  app.post("/upload", replyAfterBody(maxBytes), (_req, res) => {
    res.status(401).json({ error: "Sign in required" });
  });
  return app;
}

describe("replyAfterBody", () => {
  it("lets an early answer reach the client although the upload was not read", async () => {
    const res = await request(rejectingApp(12 * MB)).post("/upload").attach("lockfile", Buffer.alloc(3 * MB, 32), "a.json");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Sign in required" });
  });

  it("stops waiting once the body is over the cap, so a huge upload can't hold the request open", async () => {
    // Over the cap the connection may be dropped: what matters is that the request ends.
    const outcome = await request(rejectingApp(64 * 1024))
      .post("/upload")
      .attach("lockfile", Buffer.alloc(8 * MB, 32), "a.json")
      .then(
        (res) => res.status,
        (err: Error) => err.message,
      );
    expect([401, "write ECONNRESET", "read ECONNRESET", "write EPIPE", "socket hang up"]).toContain(outcome);
  });

  it("does not delay answers to requests whose body was already read", async () => {
    const app = express();
    app.use(express.json());
    app.post("/json", replyAfterBody(MB), (req, res) => {
      res.json({ echo: req.body });
    });
    const res = await request(app).post("/json").send({ a: 1 });
    expect(res.body).toEqual({ echo: { a: 1 } });
  });
});
