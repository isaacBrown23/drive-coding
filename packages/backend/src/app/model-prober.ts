/**
 * ModelProber - גילוי רשימת המודלים האמיתית של כל CLI מותקן, במטמון על הדיסק.
 *
 * למה הכרחי: ל-`CLI_SPECS` אין רשימת מודלים, ו-`/api/cli-availability` מחזיר רק
 * מי מותקן. שמות-מודלים מגיעים כ-ACP `configOptions` בקטגוריה `model` - כלומר
 * **רק אחרי** שסשן נפתח. כדי להציג אותם בדף-הבית (לפני-חיבור) חייבים לשאול את
 * ה-CLI עצמו, מראש.
 *
 * 🔴 למה לא על נתיב-הבקשה: הניסיון הקודם (`/api/options` שהחזיר models דרך
 * `execFileSync("opencode models")`) נמחק ב-2026-07-10 כי הוא **חסם את
 * ה-event-loop**. כאן: הבדיקה רצה ברקע, התוצאה נכתבת לדיסק, וה-endpoint רק
 * קורא קובץ. אף בקשת-HTTP לא ממתינה ל-spawn.
 *
 * מחיר מודע (ר' סיכון #3 בתוכנית): probe = spawn אמיתי של ה-CLI. CLI שמבקש
 * אימות, שורף מכסה, או מתעדכן-אוטומטית ב-`npx -y ...@latest` יעשה זאת גם כאן,
 * לפי טיימר, ולא רק כשאמה פותחת סשן ביודעין. לכן: סדרתי (לא במקביל), עם
 * timeout פר-CLI, ורק ל-CLIs שכבר זוהו כמותקנים.
 *
 * ─── slice home-redesign ───
 */

import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { SessionConfigOption } from "@agentclientprotocol/sdk"
import { createLogger } from "@drive-coding/core/log"
import type { ConnectionRegistry } from "../acp/connection-registry.js"
import { createSessionHostFromConnection } from "../session-host/session-host.js"

const log = createLogger("backend.model-prober")

/** timeout פר-CLI. spawn + initialize + session/new; מעבר לזה - מוותרים על ה-CLI הזה. */
const PROBE_TIMEOUT_MS = 45_000

/** מרווח ריענון ברירת-מחדל. שעתיים - רשימות מודלים משתנות בקצב של ימים, לא דקות. */
const DEFAULT_INTERVAL_MS = 2 * 60 * 60 * 1000

export type ProbedModel = {
  readonly id: string
  readonly name: string
}

export type CliModelsEntry = {
  readonly kind: string
  readonly models: readonly ProbedModel[]
  readonly probedAt: string // ISO 8601
  /** מלא רק כשה-probe נכשל. הרשומה נשמרת בכל מקרה, כדי לא לנסות שוב בלולאה. */
  readonly error?: string
}

type CacheFile = {
  readonly clis: CliModelsEntry[]
}

/**
 * שולף את רשימת המודלים מתוך configOptions.
 * הצורה: אפשרות מסוג `select` בקטגוריה `model`, שה-options שלה עשויים להיות
 * מקובצים (group → options). זהה ל-flattenSelectOptions ב-SessionOptionsPanel.
 */
export function extractModels(configOptions: readonly SessionConfigOption[]): ProbedModel[] {
  const modelOpt = configOptions.find((o) => o.category === "model")
  if (!modelOpt || modelOpt.type !== "select") return []

  const sel = modelOpt as Extract<SessionConfigOption, { type: "select" }>
  return sel.options
    .flatMap((item) => ("options" in item ? item.options : [item]))
    .map((o) => ({ id: o.value, name: o.name }))
}

export function createModelProber(deps: {
  connectionRegistry: ConnectionRegistry
  /** ספריית המטמון (אותה ספרייה של projects/sessions-registry). */
  cacheDir: string
  /** cwd לפתיחת סשן-הבדיקה. ה-homeDir של השרת - קיים תמיד. */
  probeCwd: string
  /** מחזיר את ה-CLIs המותקנים כרגע. נקרא בכל סבב, כדי לכבד config-reload. */
  getInstalledClis: () => Promise<readonly string[]> | readonly string[]
  intervalMs?: number
}) {
  const filePath = join(deps.cacheDir, "cli-models.json")
  const intervalMs = deps.intervalMs ?? DEFAULT_INTERVAL_MS

  let timer: NodeJS.Timeout | null = null
  let running = false
  let probeSeq = 0

  async function load(): Promise<CliModelsEntry[]> {
    try {
      const text = await readFile(filePath, "utf8")
      const data = JSON.parse(text) as CacheFile
      return Array.isArray(data.clis) ? data.clis : []
    } catch {
      return []
    }
  }

  async function persist(clis: readonly CliModelsEntry[]): Promise<void> {
    await mkdir(deps.cacheDir, { recursive: true })
    await writeFile(filePath, JSON.stringify({ clis: [...clis] }, null, 2), "utf8")
  }

  /**
   * probeOne - spawn → initialize → session/new → קריאת configOptions → teardown.
   * לעולם לא זורק: כשל מוחזר כרשומה עם `error`, כדי שסבב אחד לא יפיל את השאר.
   */
  async function probeOne(kind: string): Promise<CliModelsEntry> {
    const agentId = `model-probe:${kind}:${++probeSeq}`
    const probedAt = new Date().toISOString()

    let host: Awaited<ReturnType<typeof createSessionHostFromConnection>> | null = null
    try {
      const models = await withTimeout(
        (async () => {
          const conn = await deps.connectionRegistry.connect(agentId, kind as never, {
            cwd: deps.probeCwd,
          })
          host = await createSessionHostFromConnection(conn)
          await host.newSession({ cwd: deps.probeCwd })
          return extractModels(host.state.configOptions)
        })(),
        PROBE_TIMEOUT_MS,
        `probe ${kind} timed out after ${PROBE_TIMEOUT_MS}ms`,
      )

      log.info({ kind, count: models.length }, "model probe ok")
      return { kind, models, probedAt }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.warn({ kind, err: message }, "model probe failed")
      return { kind, models: [], probedAt, error: message }
    } finally {
      // teardown תמיד - גם ב-timeout, אחרת נשאר ילד תלוי.
      try {
        await (host as { dispose?: () => Promise<void> } | null)?.dispose?.()
      } catch {
        /* dispose הוא best-effort */
      }
      try {
        await deps.connectionRegistry.close(agentId)
      } catch {
        /* ה-agent אולי מעולם לא נרשם (כשל connect) */
      }
    }
  }

  /**
   * probeAll - סדרתי במכוון. שבעה spawn במקביל זה שיא-עומס מיותר על מכונה
   * שרק הדליקו בה שרת; הסבב כולו רץ ברקע ואף אחד לא ממתין לו.
   */
  async function probeAll(): Promise<CliModelsEntry[]> {
    if (running) {
      log.debug({}, "probe round already running - skipped")
      return load()
    }
    running = true
    try {
      const installed = await deps.getInstalledClis()
      const results: CliModelsEntry[] = []
      for (const kind of installed) {
        results.push(await probeOne(kind))
      }
      await persist(results)
      return results
    } finally {
      running = false
    }
  }

  return {
    /** קריאת המטמון בלבד - זה מה שה-endpoint קורא. אפס spawn. */
    getModels: load,

    /** ריענון ידני (POST /api/cli-models/refresh). לא ממתינים לו ב-handler. */
    refresh: probeAll,

    /**
     * start - סבב ראשון ברקע + טיימר. ה-unref חשוב: הטיימר לא אמור להחזיק
     * את התהליך בחיים בכיבוי מסודר.
     */
    start(): void {
      if (timer) return
      void probeAll().catch((err) => log.warn({ err }, "initial model probe round failed"))
      timer = setInterval(() => {
        void probeAll().catch((err) => log.warn({ err }, "model probe round failed"))
      }, intervalMs)
      timer.unref?.()
    },

    stop(): void {
      if (!timer) return
      clearInterval(timer)
      timer = null
    },
  }
}

export type ModelProber = ReturnType<typeof createModelProber>

/** מריץ promise עם תקרת-זמן. ה-promise המקורי ממשיך לרוץ - ה-teardown ב-finally מנקה. */
async function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let handle: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        handle = setTimeout(() => reject(new Error(message)), ms)
      }),
    ])
  } finally {
    if (handle) clearTimeout(handle)
  }
}
