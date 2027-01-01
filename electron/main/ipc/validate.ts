import { isValidSearchTemplate } from '../../../shared/address';
import type { EngineInput } from '../../../shared/ipc';
import type { PanelBounds } from '../../../shared/ai-sites';
import type { ContentInsets } from '../../../shared/types';

/** Mọi tham số từ renderer đều là `unknown` cho tới khi qua các hàm này. */
export class InvalidPayload extends Error {}

export function asString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string' || value.length > maxLength) throw new InvalidPayload('Chuỗi không hợp lệ');
  return value;
}

export function asBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new InvalidPayload('Giá trị đúng/sai không hợp lệ');
  return value;
}

export function asInteger(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new InvalidPayload('Số không hợp lệ');
  }
  return value;
}

export function asOneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) throw new InvalidPayload('Lệnh không được hỗ trợ');
  return value as T;
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InvalidPayload('Dữ liệu không hợp lệ');
  return value as Record<string, unknown>;
}

export function asInsets(value: unknown): ContentInsets {
  const r = asRecord(value);
  const side = (v: unknown): number => asInteger(v, 0, 2000);
  return { top: side(r['top']), left: side(r['left']), right: side(r['right']), bottom: side(r['bottom']) };
}

export function asPanelBounds(value: unknown): PanelBounds {
  const r = asRecord(value);
  const side = (v: unknown): number => asInteger(v, 0, 20_000);
  return { x: side(r['x']), y: side(r['y']), width: side(r['width']), height: side(r['height']) };
}

export function asEngineInput(value: unknown): EngineInput {
  const r = asRecord(value);
  const name = asString(r['name'], 60).trim();
  const searchUrl = asString(r['searchUrl'], 2000).trim();
  if (!name) throw new InvalidPayload('Tên công cụ tìm kiếm đang trống');
  if (!isValidSearchTemplate(searchUrl)) throw new InvalidPayload('URL tìm kiếm phải bắt đầu bằng http(s):// và chứa %s');
  return { name, searchUrl, ...(r['id'] === undefined ? {} : { id: asString(r['id'], 64) }) };
}
