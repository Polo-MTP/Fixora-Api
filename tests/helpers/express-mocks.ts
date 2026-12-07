import type { NextFunction, Request, Response } from 'express';

export interface MockResponse {
  statusCode: number;
  body: any;
  headers: Record<string, string>;
  status(code: number): MockResponse;
  json(body: unknown): MockResponse;
  setHeader(name: string, value: string): MockResponse;
}

export function mockRes(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    body: undefined,
    headers: {},
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(body) {
      res.body = body;
      return res;
    },
    setHeader(name, value) {
      res.headers[name] = value;
      return res;
    },
  };
  return res;
}

export function mockReq(partial: Record<string, unknown> = {}): Request {
  return {
    headers: {},
    method: 'GET',
    originalUrl: '/',
    body: {},
    ...partial,
  } as unknown as Request;
}

export interface MiddlewareRun {
  res: MockResponse;
  req: Request;
  nextCalled: boolean;
  nextError: unknown;
}

/** Ejecuta un middleware (síncrono o asíncrono) y devuelve cómo terminó. */
export async function runMiddleware(
  middleware: (req: Request, res: Response, next: NextFunction) => unknown,
  req: Request,
): Promise<MiddlewareRun> {
  const res = mockRes();
  const outcome: MiddlewareRun = { res, req, nextCalled: false, nextError: undefined };
  await middleware(req, res as unknown as Response, (error?: unknown) => {
    outcome.nextCalled = true;
    outcome.nextError = error;
  });
  return outcome;
}
