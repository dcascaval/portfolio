// Last-call caching for pipeline stages: a wrapped function returns its previous result, the very
// same object, when called again with equal arguments. Scenes chain stages, so an unchanged stage
// hands an unchanged reference to the next one, which then also hits its cache, and React
// memoization downstream sees stable props.
//
// Arguments are equal when Object.is says so, or when both are plain objects or arrays whose
// entries are Object.is-equal one level deep (so option bags like `{ offset, winding }` built
// fresh on every call still match). Typed arrays and other objects compare by reference, which is
// cheap and exact as long as outputs are never mutated: treat cached results as read-only.

/** Wraps `fn` so a call with the same arguments as the previous call returns the previous result. */
export function lastCall<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
    let lastArgs: A | undefined;
    let lastResult: R;
    return (...args: A): R => {
        if (lastArgs && sameArgs(lastArgs, args)) return lastResult;
        lastResult = fn(...args);
        lastArgs = args;
        return lastResult;
    };
}

function sameArgs(a: readonly unknown[], b: readonly unknown[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!shallowEqual(a[i], b[i])) return false;
    return true;
}

/** Object.is, or plain objects / arrays with Object.is-equal entries (one level deep). */
export function shallowEqual(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;
    if (Array.isArray(a)) {
        if (!Array.isArray(b) || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
        return true;
    }
    if (!isPlainObject(a) || !isPlainObject(b)) return false;
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    for (const k of ka) if (!Object.hasOwn(b, k) || !Object.is(a[k], b[k])) return false;
    return true;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
    if (typeof v !== 'object' || v === null) return false;
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
}
