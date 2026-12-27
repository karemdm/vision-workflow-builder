/** Prefix of every API route. */
export const API_PREFIX = "/api/v1";

/** Error envelope the server sends: `{code, detail, params}`. */
interface ErrorEnvelope {
  code: string;
  detail: string;
  params: Record<string, unknown>;
}

/** An API call that answered with an error status, or that could not reach the server (`status` 0). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly params: Record<string, unknown>;

  /**
   * @param status - HTTP status, 0 when the server could not be reached.
   * @param code - Stable error code.
   * @param detail - English description.
   * @param params - Values for the translated message.
   */
  constructor(status: number, code: string, detail: string, params: Record<string, unknown> = {}) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.params = params;
  }
}

/**
 * Tells whether a parsed body is the server's error envelope.
 * @param body - Parsed JSON body.
 * @returns True when it has a string `code` and `detail`.
 */
function isErrorEnvelope(body: unknown): body is ErrorEnvelope {
  if (typeof body !== "object" || body === null) {
    return false;
  }
  const candidate = body as Partial<ErrorEnvelope>;
  return typeof candidate.code === "string" && typeof candidate.detail === "string";
}

/**
 * Builds the error of a failed response from its envelope, or from the status when the body is not one.
 * @param response - The failed response.
 * @returns The error.
 */
async function errorOf(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  if (isErrorEnvelope(body)) {
    return new ApiError(response.status, body.code, body.detail, body.params);
  }
  return new ApiError(response.status, `http_${response.status}`, response.statusText);
}

/** A successful answer: its status (such as 200 or 201) and its parsed JSON body. */
export interface ApiAnswer<T> {
  status: number;
  body: T;
}

/**
 * Calls an API route and returns its status with its JSON body, for routes whose success status means something
 * (such as 201 "created" against 200 "unchanged"). A JSON `body` is sent with its content type.
 * @param path - Route below {@link API_PREFIX}, e.g. `/activities`.
 * @param init - Method and other fetch options.
 * @param json - Body to send as JSON, if any.
 * @returns The status and the parsed response body.
 * @throws ApiError when the server answers with an error status or cannot be reached.
 */
export async function apiAnswer<T>(path: string, init: RequestInit = {}, json?: unknown): Promise<ApiAnswer<T>> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  let body = init.body;
  if (json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(json);
  }
  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, { ...init, headers, body });
  } catch (error) {
    throw new ApiError(0, "network_error", error instanceof Error ? error.message : String(error));
  }
  if (!response.ok) {
    throw await errorOf(response);
  }
  if (response.status === 204) {
    return { status: 204, body: undefined as T };
  }
  return { status: response.status, body: (await response.json()) as T };
}

/**
 * Calls an API route and returns its JSON body. A JSON `body` is sent with its content type.
 * @param path - Route below {@link API_PREFIX}, e.g. `/activities`.
 * @param init - Method and other fetch options.
 * @param json - Body to send as JSON, if any.
 * @returns The parsed response body.
 * @throws ApiError when the server answers with an error status or cannot be reached.
 */
export async function apiRequest<T>(path: string, init: RequestInit = {}, json?: unknown): Promise<T> {
  return (await apiAnswer<T>(path, init, json)).body;
}
