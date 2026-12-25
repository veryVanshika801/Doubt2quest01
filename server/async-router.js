import { Router } from "express";

export function asyncHandler(fn) {
  if (typeof fn !== "function" || fn.length === 4) return fn;
  return function wrappedAsyncHandler(req, res, next) {
    try {
      const maybePromise = fn(req, res, next);
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.catch(next);
      }
    } catch (err) {
      next(err);
    }
  };
}

function wrapArg(arg) {
  if (Array.isArray(arg)) return arg.map(wrapArg);
  if (typeof arg === "function" && arg.length < 4 && !arg.handle) {
    return asyncHandler(arg);
  }
  return arg;
}

export function createAsyncRouter() {
  const router = Router();
  for (const method of ["get", "post", "put", "patch", "delete", "all"]) {
    const orig = router[method].bind(router);
    router[method] = (...args) => orig(...args.map(wrapArg));
  }
  return router;
}
