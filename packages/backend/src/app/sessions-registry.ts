/**
 * SessionsRegistry - מאגר JSON מבוסס-דיסק של היסטוריית סשנים.
 *
 * למה בכלל: רשימת הסשנים לפני-חיבור הוסרה בסלייס `fe-fetch-sessions`
 * (`GET /api/sessions` ו-`GET /api/projects/:cwdHash/sessions`), כי היא דרשה
 * spawn חד-פעמי יקר של ה-CLI לכל cwd. הרג'יסטרי הזה פותר את אותה בעיה **מהצד
 * השני**: כותב בזמן שהמידע כבר ביד (יצירת סשן, עדכון כותרת), וקורא מהדיסק.
 * אפס spawn, אפס עבודה על נתיב-הבקשה.
 *
 * מחיר מודע: ההיסטוריה מתחילה מרגע שהסלייס הזה עולה לאוויר. סשנים קודמים לא
 * משוחזרים (זה היה דורש את אותו spawn-per-cwd שהוסר).
 *
 * נשמר אל `<baseDir>/sessions-registry.json`. דפוס: חיקוי projects-registry.ts.
 *
 * ─── slice home-redesign ───
 */

import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BridgeKind } from "@drive-coding/core"

export type SessionHistoryEntry = {
  readonly sessionId: string
  readonly cwd: string
  readonly kind: BridgeKind
  /** מחרוזת ריקה אם ה-CLI לא החזיר כותרת (זהה ל-SessionInfo.title ב-FE). */
  readonly title: string
  readonly updatedAt: string // ISO 8601
}

type RegistryFile = {
  readonly sessions: SessionHistoryEntry[]
}

/**
 * תקרת-שורות. הקובץ נכתב בשלמותו בכל record, ולכן חייב גבול עליון - בלעדיו
 * שרת ותיק משלם קריאה+כתיבה של קובץ שגדל בלי סוף על כל יצירת סשן.
 */
const MAX_ENTRIES = 200

export function createSessionsRegistry(baseDir: string) {
  const filePath = join(baseDir, "sessions-registry.json")

  async function load(): Promise<SessionHistoryEntry[]> {
    try {
      const text = await readFile(filePath, "utf8")
      const data = JSON.parse(text) as RegistryFile
      return Array.isArray(data.sessions) ? data.sessions : []
    } catch {
      return []
    }
  }

  async function persist(sessions: readonly SessionHistoryEntry[]): Promise<void> {
    await mkdir(baseDir, { recursive: true })
    // גוזם לפי updatedAt יורד - מה שנחתך הוא תמיד הישן ביותר.
    const trimmed = [...sessions]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, MAX_ENTRIES)
    const data: RegistryFile = { sessions: trimmed }
    await writeFile(filePath, JSON.stringify(data, null, 2), "utf8")
  }

  return {
    /**
     * מתעד סשן שנוצר. upsert לפי sessionId - חיבור-חוזר לאותו סשן רק מרענן
     * את updatedAt ואינו מוחק כותרת שכבר נשמרה.
     */
    async recordSession(sessionId: string, cwd: string, kind: BridgeKind): Promise<void> {
      if (!sessionId) return
      const sessions = await load()
      const idx = sessions.findIndex((s) => s.sessionId === sessionId)
      const updatedAt = new Date().toISOString()

      if (idx >= 0) {
        const updated = [...sessions]
        updated[idx] = { ...sessions[idx]!, cwd, kind, updatedAt }
        await persist(updated)
      } else {
        await persist([...sessions, { sessionId, cwd, kind, title: "", updatedAt }])
      }
    },

    /**
     * מעדכן כותרת לסשן קיים. no-op אם הסשן אינו מוכר - הכותרת מגיעה מה-FE
     * (PATCH /api/agents/:id) ועלולה להקדים או לאחר את רישום הסשן.
     */
    async recordTitle(sessionId: string, title: string): Promise<void> {
      if (!sessionId) return
      const sessions = await load()
      const idx = sessions.findIndex((s) => s.sessionId === sessionId)
      if (idx < 0) return

      const updated = [...sessions]
      updated[idx] = { ...sessions[idx]!, title, updatedAt: new Date().toISOString() }
      await persist(updated)
    },

    /** מוחק סשן מההיסטוריה. לא קיים → no-op. */
    async removeSession(sessionId: string): Promise<void> {
      const sessions = await load()
      const updated = sessions.filter((s) => s.sessionId !== sessionId)
      if (updated.length === sessions.length) return
      await persist(updated)
    },

    /** מחזיר את ההיסטוריה ממוינת לפי updatedAt יורד (החדש ביותר ראשון). */
    async getSessions(): Promise<readonly SessionHistoryEntry[]> {
      const sessions = await load()
      return [...sessions].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      )
    },
  }
}

export type SessionsRegistry = ReturnType<typeof createSessionsRegistry>
