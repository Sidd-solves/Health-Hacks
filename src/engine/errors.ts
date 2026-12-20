/** Typed engine errors. Route handlers map these to HTTP status codes. */
export type EngineErrorCode =
  | "validation_error" // 400
  | "forbidden" // 403
  | "not_found" // 404
  | "conflict" // 409
  | "business_rule" // 422
  | "internal"; // 500

export const STATUS_FOR_CODE: Record<EngineErrorCode, number> = {
  validation_error: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  business_rule: 422,
  internal: 500,
};

export class EngineError extends Error {
  constructor(
    public readonly code: EngineErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "EngineError";
  }
}

export const notFound = (what: string, id: string) => new EngineError("not_found", `${what} ${id} was not found`);
export const forbidden = (reason: string) => new EngineError("forbidden", reason);
export const businessRule = (reason: string, details?: unknown) => new EngineError("business_rule", reason, details);
