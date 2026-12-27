import "node:http";

// The id the API's request logger (pino-http) gives each request, used in audit entries.
declare module "http" {
  interface IncomingMessage {
    id: string | number | object;
  }
}
