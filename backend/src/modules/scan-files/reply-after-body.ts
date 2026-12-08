import type { RequestHandler, Response } from "express";

/**
 * Makes an early answer to an upload (401, 404 before the files were read) reach the client.
 *
 * If a response ends while the request body is still arriving and the client sent
 * "Connection: close" (the Vite proxy and many other proxies do), Node closes the socket with
 * unread data in it. The client then sees a reset ("Failed to fetch", or 502 from the proxy)
 * instead of the status. So when the body hasn't been read, this reads it, keeps nothing,
 * and sends the answer at the end. Past `maxBytes` it stops waiting and answers at once.
 *
 * Bodies that were read (multer, express.json) are complete by then, so nothing changes.
 */
export function replyAfterBody(maxBytes: number): RequestHandler {
  return (req, res, next) => {
    const end = res.end.bind(res) as (...args: unknown[]) => Response;

    res.end = ((...args: unknown[]) => {
      res.end = end as Response["end"]; // only the first call is deferred
      if (req.complete || req.readableEnded || req.destroyed) return end(...args);

      let received = 0;
      let sent = false;
      const send = () => {
        if (sent) return;
        sent = true;
        req.off("data", count);
        end(...args);
      };
      const count = (chunk: Buffer) => {
        received += chunk.length;
        if (received > maxBytes) send(); // too much: stop waiting, let Node close the socket
      };
      req.on("data", count);
      req.once("end", send);
      req.once("error", send);
      req.once("close", send);
      req.resume();
      return res;
    }) as Response["end"];

    next();
  };
}
