// Form inputs submit "" for a blank field; zod's .optional() only accepts
// undefined, so schemas map "" to undefined first. Generic (not `unknown`) so
// a `.transform(emptyToUndefined)` keeps the field's type (e.g. string | undefined).
export const emptyToUndefined = <T>(val: T): T | undefined => (val === "" ? undefined : val);

// For a nullable column a form can clear: "" becomes null, so an update writes
// null instead of leaving the old value in place (as undefined would).
export const emptyToNull = (val: unknown): unknown => (val === "" ? null : val);
