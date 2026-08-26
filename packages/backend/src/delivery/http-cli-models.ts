/**
 * http-cli-models.ts - נקודות-קצה לרשימת המודלים שהתגלתה פר-CLI.
 *
 *   GET  /api/cli-models          - קריאת המטמון מהדיסק (cli-models.json)
 *   POST /api/cli-models/refresh  - מפעיל סבב-בדיקה ברקע
 *
 * 🔴 שתי הפעולות אינן חוסמות: ה-GET קורא קובץ, וה-POST **לא ממתין** לסבב.
 * זו כל הנקודה - הגרסה הקודמת של "רשימת מודלים" (`/api/options`) נמחקה
 * ב-2026-07-10 כי היא הריצה `execFileSync` על נתיב-הבקשה וחסמה את ה-event-loop.
 *
 * ─── slice home-redesign ───
 */

import type { Hono } from "hono"
import type { ModelProber } from "../app/model-prober.js"

export function registerCliModelsHttp(
  app: Hono,
  deps: {
    modelProber: ModelProber
  },
): void {
  // GET /api/cli-models - { clis: CliModelsEntry[] }
  app.get("/api/cli-models", async (c) => {
    const clis = await deps.modelProber.getModels()
    return c.json({ clis })
  })

  // POST /api/cli-models/refresh - 202: התקבל, רץ ברקע.
  // ה-void מכוון: המתנה כאן הייתה מחזירה בדיוק את חסימת-הבקשה שנמחקה.
  app.post("/api/cli-models/refresh", (c) => {
    void deps.modelProber.refresh()
    return c.json({ ok: true }, 202)
  })
}
