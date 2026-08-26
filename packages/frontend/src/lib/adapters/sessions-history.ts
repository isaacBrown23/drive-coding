/**
 * sessions-history.ts - אדפטר ל-GET /api/sessions-history.
 *
 * מזין את רשימת "צ'אטים" בסרגל-הצד של דף-הבית. הנתונים נכתבים בצד-השרת בזמן
 * יצירת סשן/עדכון כותרת (app/sessions-registry.ts) - הקריאה כאן היא קריאת-קובץ
 * בלבד: אין spawn של CLI ואין ACP, בניגוד ל-listSessionsForCwd שהוסר.
 *
 * ─── slice home-redesign ───
 */

import { beUrl } from "$lib/util/be-url"

/** רשומה מ-GET /api/sessions-history (משקף את SessionHistoryEntry של ה-BE). */
export type SessionHistoryEntry = {
  sessionId: string
  cwd: string
  kind: string
  /** מחרוזת ריקה אם ה-CLI לא החזיר כותרת. */
  title: string
  updatedAt: string // ISO 8601
}

/** מחזיר את היסטוריית הסשנים (ממוין updatedAt יורד - ה-BE כבר ממיין). */
export async function listSessionHistory(signal?: AbortSignal): Promise<SessionHistoryEntry[]> {
  const res = await fetch(beUrl("/api/sessions-history"), signal ? { signal } : {})
  if (!res.ok) throw new Error(`/api/sessions-history ${res.status}`)
  const data = (await res.json()) as { sessions?: SessionHistoryEntry[] }
  return Array.isArray(data.sessions) ? data.sessions : []
}

/** מסיר שורה מההיסטוריה (DELETE /api/sessions-history). */
export async function removeSessionHistory(sessionId: string): Promise<void> {
  const res = await fetch(beUrl("/api/sessions-history"), {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId }),
  })
  if (!res.ok) throw new Error(`remove session failed: ${res.status}`)
}
