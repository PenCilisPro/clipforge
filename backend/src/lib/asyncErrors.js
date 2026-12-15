import { createRequire } from "node:module";

/**
 * Express 4 ignores the promise an async handler returns, so a rejected
 * `await` (for example a Firestore quota error) never reaches the error
 * middleware: the request hangs and Node logs an unhandledRejection.
 * Patch the router layer once so a rejected handler goes to next(err), the
 * same thing Express 5 does natively. Imported for its side effect.
 */
const require = createRequire(import.meta.url);
const Layer = require("express/lib/router/layer.js");

if (!Layer.prototype.__clipforgeAsyncPatched) {
  Layer.prototype.handle_request = function handleRequest(req, res, next) {
    const fn = this.handle;
    // Error-handling middleware (arity 4) is skipped here, as in Express.
    if (fn.length > 3) return next();
    try {
      const out = fn(req, res, next);
      if (out && typeof out.then === "function") out.then(undefined, (err) => next(err ?? new Error("Handler rejected")));
    } catch (err) {
      next(err);
    }
  };

  const origHandleError = Layer.prototype.handle_error;
  Layer.prototype.handle_error = function handleError(error, req, res, next) {
    const fn = this.handle;
    if (fn.length !== 4) return origHandleError.call(this, error, req, res, next);
    try {
      const out = fn(error, req, res, next);
      if (out && typeof out.then === "function") out.then(undefined, (err) => next(err ?? new Error("Handler rejected")));
    } catch (err) {
      next(err);
    }
  };

  Layer.prototype.__clipforgeAsyncPatched = true;
}
