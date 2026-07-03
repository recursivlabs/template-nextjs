// Session cookie name, in its own import-free module so middleware.ts can
// use it without dragging the SDK (or server-only) into the edge bundle.
export const SESSION_COOKIE = 'recursiv_session';
