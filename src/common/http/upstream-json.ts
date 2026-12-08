import { BadGatewayException } from '@nestjs/common';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function readUpstreamJson<T>(
  response: Response,
  isPayload: (value: unknown) => value is T,
  message: string,
): Promise<T> {
  const payload: unknown = await response.json().catch((cause: unknown) => {
    throw new BadGatewayException(message, { cause });
  });
  if (!isPayload(payload)) throw new BadGatewayException(message);
  return payload;
}
