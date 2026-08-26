/**
 * טסטים ל-SessionsRegistry - ההתנהגויות שאינן מובנות-מאליהן:
 * upsert ששומר כותרת קיימת, recordTitle על סשן לא-מוכר, וגיזום לפי MAX_ENTRIES.
 *
 * ─── slice home-redesign ───
 */

import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createSessionsRegistry } from "./sessions-registry.js"

describe("sessions-registry", () => {
  let baseDir: string

  beforeEach(async () => {
    baseDir = await mkdtemp(join(tmpdir(), "dc-sessions-"))
  })

  afterEach(async () => {
    await rm(baseDir, { recursive: true, force: true })
  })

  it("קובץ חסר → רשימה ריקה, בלי לזרוק", async () => {
    const reg = createSessionsRegistry(baseDir)
    expect(await reg.getSessions()).toEqual([])
  })

  it("recordSession חוזר על אותו sessionId אינו מוחק כותרת שנשמרה", async () => {
    const reg = createSessionsRegistry(baseDir)
    await reg.recordSession("s1", "/home/emma/a", "claude")
    await reg.recordTitle("s1", "לתקן את הבאג")
    // חיבור-חוזר לאותו סשן - cwd/kind מתרעננים, הכותרת שורדת
    await reg.recordSession("s1", "/home/emma/b", "codex")

    const [entry] = await reg.getSessions()
    expect(entry?.title).toBe("לתקן את הבאג")
    expect(entry?.cwd).toBe("/home/emma/b")
    expect(entry?.kind).toBe("codex")
  })

  it("recordTitle על סשן לא-מוכר הוא no-op (לא יוצר רשומה)", async () => {
    const reg = createSessionsRegistry(baseDir)
    await reg.recordTitle("ghost", "כותרת")
    expect(await reg.getSessions()).toEqual([])
  })

  it("sessionId ריק אינו נרשם", async () => {
    const reg = createSessionsRegistry(baseDir)
    await reg.recordSession("", "/home/emma/a", "claude")
    expect(await reg.getSessions()).toEqual([])
  })

  it("getSessions ממוין updatedAt יורד", async () => {
    const reg = createSessionsRegistry(baseDir)
    await reg.recordSession("old", "/a", "claude")
    await new Promise((r) => setTimeout(r, 5))
    await reg.recordSession("new", "/b", "claude")

    const ids = (await reg.getSessions()).map((s) => s.sessionId)
    expect(ids).toEqual(["new", "old"])
  })

  it("גוזם ל-200 רשומות ומשאיר את החדשות", async () => {
    const reg = createSessionsRegistry(baseDir)
    for (let i = 0; i < 205; i++) {
      await reg.recordSession(`s${i}`, "/a", "claude")
      // חותמות-זמן חייבות להיות מובחנות כדי שהגיזום יהיה דטרמיניסטי
      await new Promise((r) => setTimeout(r, 1))
    }

    const sessions = await reg.getSessions()
    expect(sessions).toHaveLength(200)
    expect(sessions[0]?.sessionId).toBe("s204")
    expect(sessions.some((s) => s.sessionId === "s0")).toBe(false)
  })

  it("removeSession מסיר שורה; לא-קיים הוא no-op", async () => {
    const reg = createSessionsRegistry(baseDir)
    await reg.recordSession("s1", "/a", "claude")
    await reg.removeSession("nope")
    expect(await reg.getSessions()).toHaveLength(1)

    await reg.removeSession("s1")
    expect(await reg.getSessions()).toEqual([])
  })

  it("JSON פגום → רשימה ריקה במקום קריסה", async () => {
    const reg = createSessionsRegistry(baseDir)
    await reg.recordSession("s1", "/a", "claude")
    const { writeFile } = await import("node:fs/promises")
    await writeFile(join(baseDir, "sessions-registry.json"), "{ not json", "utf8")
    expect(await reg.getSessions()).toEqual([])
  })

  it("נכתב אל sessions-registry.json (לא דורס את projects-registry.json)", async () => {
    const reg = createSessionsRegistry(baseDir)
    await reg.recordSession("s1", "/a", "claude")
    const raw = await readFile(join(baseDir, "sessions-registry.json"), "utf8")
    expect(JSON.parse(raw)).toHaveProperty("sessions")
  })
})
