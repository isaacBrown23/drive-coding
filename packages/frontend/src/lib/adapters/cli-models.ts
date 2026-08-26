/**
 * cli-models.ts - אדפטר ל-GET /api/cli-models.
 *
 * מחזיר את רשימת המודלים שה-ModelProber גילה פר-CLI. הבדיקה עצמה רצה ברקע
 * בצד-השרת; כאן זו קריאת-מטמון בלבד, ולכן היא בטוחה לקרוא בטעינת דף-הבית.
 *
 * ─── slice home-redesign ───
 */

import { beUrl } from "$lib/util/be-url"

export type ProbedModel = {
  id: string
  name: string
}

export type CliModelsEntry = {
  kind: string
  models: ProbedModel[]
  probedAt: string // ISO 8601
  /** מלא רק כשה-probe נכשל עבור ה-CLI הזה. */
  error?: string
}

/** מפה kind → מודלים, לנוחות הצריכה ב-UI. */
export type ModelsByCli = Record<string, ProbedModel[]>

export async function fetchCliModels(signal?: AbortSignal): Promise<ModelsByCli> {
  const res = await fetch(beUrl("/api/cli-models"), signal ? { signal } : {})
  if (!res.ok) throw new Error(`/api/cli-models ${res.status}`)
  const data = (await res.json()) as { clis?: CliModelsEntry[] }
  const out: ModelsByCli = {}
  for (const entry of data.clis ?? []) {
    out[entry.kind] = entry.models ?? []
  }
  return out
}

/**
 * מבקש סבב-בדיקה חדש. ה-BE מחזיר 202 מיד ולא ממתין לסבב, ולכן הקורא
 * צריך למשוך שוב מאוחר יותר (או ברענון הבא) כדי לראות תוצאה.
 */
export async function refreshCliModels(): Promise<void> {
  await fetch(beUrl("/api/cli-models/refresh"), { method: "POST" })
}
