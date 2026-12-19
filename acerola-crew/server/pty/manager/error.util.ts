/** Error with an HTTP status code, returned to the client as the response status. */
export class PtyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
