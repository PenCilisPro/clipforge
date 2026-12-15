import { createRequire } from "node:module";

/**
 * Express 4 ignores the promise an async handler returns, so a rejected
 * `await` (for example a Firestore quota error) never reaches the error
 * middleware: the request hangs and Node logs an unhandledRejection.
 * Patch the router layer once so a rejected handler goes to next(err), the
 * same thing Express 5 does natively. Imported for its side effect.
 */
const require = createRequire(import.meta.url);

let Layer = null;
try {
  Layer = require("express/lib/router/layer.js");
} catch {
  // Express 5 has no such file and already forwards rejected handlers.
}

/**
 * Call `invoke(next)` and forward a sync throw or a rejected promise to
 * next(err). A rejection that lands after the handler already responded or
 * called next() is only logged: the request has moved on, and a second
 * pass through the error middleware would act on it twice.
 */
function runHandler(invoke, res, next) {
  let handedOff = false;
  const trackedNext = (...args) => {
    handedOff = true;
    return next(...args);
  };
  try {
    const out = invoke(trackedNext);
    if (out && typeof out.then === "function") {
      out.then(undefined, (err) => {
        if (handedOff || res.headersSent) {
          console.error("[async] handler failed after it had already responded:", err);
          return;
        }
        next(err ?? new Error("Handler rejected"));
      });
    }
  } catch (err) {
    next(err);
  }
}

if (Layer && !Layer.prototype.__clipforgeAsyncPatched) {
  Layer.prototype.handle_request = function handleRequest(req, res, next) {
    const fn = this.handle;
    // Error-handling middleware (arity 4) is skipped here, as in Express.
    if (fn.length > 3) return next();
    runHandler((n) => fn(req, res, n), res, next);
  };

  Layer.prototype.handle_error = function handleError(error, req, res, next) {
    const fn = this.handle;
    // Not an error handler: pass the error along, as in Express.
    if (fn.length !== 4) return next(error);
    runHandler((n) => fn(error, req, res, n), res, next);
  };

  Layer.prototype.__clipforgeAsyncPatched = true;
}
