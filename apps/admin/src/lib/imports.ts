"use client";

import {
  HEADERS,
  COOKIES,
  type DetailResponse,
  type ImportJobView,
  type ImportKind,
  type ImportPreview,
} from "@cartforge/types";
import { API_BASE, apiRequest, newRequestId, normalizeError, readCookie } from "./api-client";

/** Sends a CSV to be read (nothing is saved yet) and returns what's in it. */
export async function previewImport(
  kind: ImportKind,
  file: File,
  storeId: string,
): Promise<ImportPreview> {
  const body = new FormData();
  body.append("file", file);
  const requestId = newRequestId();
  const headers: Record<string, string> = {
    Accept: "application/json",
    [HEADERS.REQUEST_ID]: requestId,
    [HEADERS.STORE_ID]: storeId,
  };
  const csrf = readCookie(COOKIES.CSRF, document.cookie);
  if (csrf) headers[HEADERS.CSRF] = csrf;
  const res = await fetch(`${API_BASE}/imports/${kind}/preview`, {
    method: "POST",
    body,
    headers,
    credentials: "same-origin",
  });
  if (!res.ok) throw await normalizeError(res, requestId);
  return ((await res.json()) as DetailResponse<ImportPreview>).data;
}

export const startImport = (id: string, updateExisting: boolean, storeId: string) =>
  apiRequest<DetailResponse<ImportJobView>>(`/imports/${id}/start`, {
    method: "POST",
    body: { update_existing: updateExisting },
    storeId,
  }).then((r) => r.data);

export const stepImport = (id: string, storeId: string) =>
  apiRequest<DetailResponse<ImportJobView>>(`/imports/${id}/step`, {
    method: "POST",
    storeId,
  }).then((r) => r.data);

/** Downloads a CSV export (the browser saves it with the server's file name). */
export async function downloadExport(
  path: string,
  storeId: string,
  query: Record<string, string | undefined> = {},
): Promise<void> {
  const requestId = newRequestId();
  const qs = new URLSearchParams(
    Object.entries(query).filter((e): e is [string, string] => Boolean(e[1])),
  ).toString();
  const res = await fetch(`${API_BASE}${path}${qs ? `?${qs}` : ""}`, {
    headers: { [HEADERS.REQUEST_ID]: requestId, [HEADERS.STORE_ID]: storeId },
    credentials: "same-origin",
  });
  if (!res.ok) throw await normalizeError(res, requestId);
  const name =
    /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "export.csv";
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
