<script lang="ts">
import type { AgentPublic } from "@drive-coding/core"
import ChevronDownIcon from "@lucide/svelte/icons/chevron-down"
import FolderIcon from "@lucide/svelte/icons/folder"
import Loader2Icon from "@lucide/svelte/icons/loader-2"
import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw"
import { onMount, untrack } from "svelte"
import { goto } from "$app/navigation"
import { env } from "$env/dynamic/public"
import { connectAgent } from "$lib/actions/connect-agent"
import { postReloadConfig } from "$lib/adapters/cli-availability"
import { fetchCliModels, type ModelsByCli, refreshCliModels } from "$lib/adapters/cli-models"
import { fetchServerOptions } from "$lib/adapters/options"
import type { RecentProject } from "$lib/adapters/recent-projects"
import type { SessionHistoryEntry } from "$lib/adapters/sessions-history"
import AuthGuidance from "$lib/components/AuthGuidance.svelte"
import HomeSidebar from "$lib/components/home/HomeSidebar.svelte"
import ContentViewerDialog from "$lib/components/modals/ContentViewerDialog.svelte"
import FolderPickerDialog from "$lib/components/modals/FolderPickerDialog.svelte"
import LoadingModal from "$lib/components/modals/LoadingModal.svelte"
import CliBadge from "$lib/components/ui/CliBadge.svelte"
import Select from "$lib/components/ui/Select.svelte"
import {
  getActiveAgents,
  getCliAvailability,
  getI18n,
  getModals,
  getSession,
  getSettings,
} from "$lib/context"
import { readSessionTransport } from "$lib/session/session-transport-read"
import { cliDisplayName } from "$lib/util/cli-display"
import { resolveCliKind } from "$lib/util/resolve-cli-kind"

const settings = getSettings()
const session = getSession()
const modals = getModals()
const i18n = getI18n()
const t = i18n.t
const activeAgents = getActiveAgents()
// slice open-cli-registry-fe (Commit 2): מקור-האמת לאפשרויות הדרופדאון הוא
// cliAvailability.registry — הרג'יסטרי האפקטיבי מהשרת (מובנים + הרחבות-קונפ'), לא
// עוד קבוע זמן-קומפילציה. משבית (disabled) את מי שלא מותקן בפועל — לא מסתיר (§1).
// registry מאותחל ל-CLI_KINDS המלא (race-safe seed ב-VM) ונופל חזרה אליו אם
// ה-endpoint נכשל (§2, §6) — בשני המצבים (loading/error) זה שקול ל"הכל enabled" כי
// disabled נגזר מ-!available.includes(k).
// slice cli-branding (Commit 3): ה-VM עבר ל-+layout.svelte (כניסה ישירה ל-/chat חייבת
// גם היא רג'יסטרי מאוכלס) — כאן רק צורכים אותו דרך context, לא יוצרים מופע חדש.
const cliAvailability = getCliAvailability()

let cliKind = $state<string>(settings.cliKind)
let cwd = $state(settings.lastCwd)

// slice home-redesign: מודלים שהתגלו פר-CLI (מטמון-דיסק בצד השרת, אפס spawn כאן).
// ריק = ה-prober עוד לא סיים סבב, או שה-CLI לא חשף רשימה. הצ'יפ פשוט מציג
// את שם ה-CLI בלי מודל - לא ממציאים שמות.
let modelsByCli = $state<ModelsByCli>({})
let modelOverride = $state<string | null>(null)

const modelsForSelected = $derived(modelsByCli[cliKind] ?? [])

/** שם המודל להצגה על הצ'יפ: הבחירה הנוכחית, ואם אין - הראשון שה-CLI מדווח. */
function chipModelName(kind: string): string | null {
  const models = modelsByCli[kind] ?? []
  if (models.length === 0) return null
  if (kind === cliKind && modelOverride) {
    return models.find((m) => m.id === modelOverride)?.name ?? null
  }
  return models[0]?.name ?? null
}

// Slice 24: אכלס cwd מה-homeDir של השרת אם אין ערך שמור ולא הוקלד
// init-timing: cwd הוא $state מקומי שמועתק מ-settings.lastCwd ב-init.
// fetch חוזר אחרי init → מעדכן cwd ישירות (לא מסתמך על re-init).
// עדכן רק אם cwd עדיין ריק (המשתמש לא הקליד בינתיים).
onMount(() => {
  void activeAgents.refresh()
  // open-cli-registry-fe (Commit 4): אחרי שהרג'יסטרי נטען, נפילה ל-cliKind תקף אם
  // הערך השמור (localStorage, דרך settings.cliKind) מיושן — CLI שהוסר מהקונפ'.
  // לא נוגע ב-localStorage: רק ה-state המקומי מתוקן; אם המשתמש יתחבר, connectAgent
  // ישמור את הערך התקף החדש (§4 C4 — "אל תמחק את הערך מ-localStorage").
  // slice cli-branding (Commit 3): ה-load() עצמו רץ ב-+layout.svelte (בעלים יחיד) —
  // כאן רק ממתינים ל-ready (נפתר תמיד, גם בכשל — ר' cli-availability.svelte.ts).
  void cliAvailability.ready.then(() => {
    cliKind = resolveCliKind(cliKind, cliAvailability.registry, cliAvailability.available)
  })

  // slice home-redesign: משיכת המודלים שהתגלו. כשל → נשאר ריק, הצ'יפים עדיין עובדים.
  fetchCliModels()
    .then((m) => {
      modelsByCli = m
    })
    .catch(() => {
      /* אין מטמון עדיין (סבב ראשון) או BE ישן - לא שוברים את דף-הבית */
    })

  fetchServerOptions()
    .then((opts) => {
      if (cwd === "" || cwd === settings.lastCwd) {
        // localStorage ריק והמשתמש לא הקליד — הצב homeDir
        if (!settings.lastCwd && cwd === "") {
          cwd = opts.homeDir
        }
      }
    })
    .catch(() => {
      // fetch נכשל → cwd נשאר ריק, המשתמש יקליד ידנית. לא לשבור את מסך ה-connect.
    })
})

// C10: כפתור בחירת תיקייה פותח FolderPickerDialog (שכותב ל-settings.lastCwd).
// סנכרון: כשה-dialog נסגר, משוך את הבחירה ל-cwd המקומי (input מבוקר).
let folderWasOpen = $state(false)
$effect(() => {
  if (folderWasOpen && !modals.folderOpen) cwd = settings.lastCwd
  folderWasOpen = modals.folderOpen
})

// C14: ניקוי שגיאה reactive — כשה-cwd או cliKind משתנים (המשתמש תיקן) מנקה את השגיאה.
// untrack: session.error נקרא ונכתב בתוך untrack() כדי שהוא לא יהיה dependency של ה-effect.
// כך השגיאה נשארת מוצגת כל עוד המשתמש לא ערך את הטופס — ורק שינוי cwd/cliKind מנקה.
// slice home-redesign: מזהה-מודל שייך ל-CLI מסוים. החלפת CLI מאפסת את הבחירה,
// אחרת היינו שולחים --model של ספק אחד ל-CLI אחר.
$effect(() => {
  void cliKind
  untrack(() => {
    modelOverride = null
  })
})

$effect(() => {
  // track רק cwd + cliKind — שינוי בהם מנקה שגיאה ישנה
  void cwd
  void cliKind
  untrack(() => {
    if (session.error !== null) session.error = null
  })
})

// C15: dir מפורש לפי locale — כפתור תיקייה ב-order:-1 תמיד (ראשון בflex).
// RTL (dir="rtl"): flex מימין לשמאל → ראשון=ימין ויזואלי. ✓
// LTR (dir="ltr"): flex משמאל לימין → ראשון=שמאל ויזואלי. ✓
// dir="auto" הוסר: היה מושפע מתוכן הנתיב (LTR) ולא מה-locale.
const isRtl = $derived(settings.locale === "he")

async function handleReconnect(agent: AgentPublic) {
  // ─── slice remote-warm-reconnect C4 / transport-polish C2: ניתוב לפי דגל sessionTransport ───
  // פתירת הדגל דרך הפונקציה המשותפת — query ← override(sessionStorage) ←
  // stored(settings) ← env ← "ws". http → warm reconnect דרך SSE
  // (attachRemoteToLiveAgent, בלי WS); ws → הנתיב הקיים (attachToLiveAgent).
  const transport = readSessionTransport({
    env: env.PUBLIC_SESSION_TRANSPORT,
    stored: settings.sessionTransport,
  })

  if (transport === "http") {
    await session.attachRemoteToLiveAgent({
      agentId: agent.id,
      cwd: agent.cwd,
      cliKind: agent.cliKind,
    })
    if (session.status === "connected") {
      await goto("/chat?sessionTransport=http")
    }
    // if status==="error" — stay on /, VM set this.error
    return
  }
  await session.attachToLiveAgent({
    agentId: agent.id,
    sessionId: agent.acpSessionId,
    cwd: agent.cwd,
    cliKind: agent.cliKind,
  })
  if (session.status === "connected") {
    await goto("/chat")
  }
}

async function onSubmit(e: SubmitEvent) {
  e.preventDefault()
  if (!cwd.trim()) return
  await connectAgent({ cliKind, cwd: cwd.trim(), session, settings, modelOverride })
}

// connect-recent-projects: לחיצה על תיקייה אחרונה → חיבור ישיר (סשן חדש).
// connectAgent מבצע setCliKind/setLastCwd ו-goto("/chat") פנימית.
// open-cli-registry-fe (Commit 5): project.kind עלול להיות ריק (recent-projects.ts:47,
// כש-BE לא החזיר kind) או CLI שהוסר מהקונפ' — אסור להשמות אותו ישירות ל-cliKind
// (בדיוק התבנית ש-C4 טיפל בה ב-onMount, ש-calev שיחזר כאן: טריגר ה-Select נשאר
// ריק חזותית אחרי כשל 400). מעביר דרך אותו resolveCliKind ומשתמש בערך התקף גם
// לתצוגה המקומית וגם ל-connectAgent — כדי שלא ננסה להתחבר עם kind שכבר ידוע כלא-תקף.
async function handleRecentSelect(project: RecentProject) {
  const resolvedKind = resolveCliKind(
    project.kind,
    cliAvailability.registry,
    cliAvailability.available,
  )
  cliKind = resolvedKind
  cwd = project.cwd
  await connectAgent({ cliKind: resolvedKind, cwd: project.cwd, session, settings })
}

// slice home-redesign: בחירת צ'אט מההיסטוריה. switchSession נופל ל-loadSession
// הכבד כשאין חיבור (וב-`/` אף פעם אין) — בדיוק הדגם של selectSession
// ב-SessionOptionsPanel, רק שכאן ה-cliKind מגיע מהרשומה עצמה ולא מההגדרות.
async function handleChatSelect(entry: SessionHistoryEntry) {
  const resolvedKind = resolveCliKind(
    entry.kind,
    cliAvailability.registry,
    cliAvailability.available,
  )
  cliKind = resolvedKind
  cwd = entry.cwd
  await session.switchSession({
    sessionId: entry.sessionId,
    cwd: entry.cwd,
    cliKind: resolvedKind,
    title: entry.title,
  })
  if (session.status === "connected") {
    await goto("/chat")
  }
}

// slice cli-specs-hot-reload: manual refresh backup — POST reload + immediate re-fetch.
async function refreshCliAvailability() {
  await postReloadConfig()
  await cliAvailability.reload()
  // slice home-redesign: מבקש גם סבב-מודלים חדש. ה-BE מחזיר 202 מיד ולא ממתין,
  // לכן מושכים את המטמון שוב רק בטעינה הבאה - כאן אין מה לחכות לו.
  await refreshCliModels().catch(() => {})
}
</script>

<!-- slice home-redesign: דף-הבית עבר משדה-חיבור צר לקונכייה עם סרגל-צד.
     AppShell לא נגוע — הוא קונכיית-הצ'אט (virtua/בועות/BottomSheet) ו-/chat לא משתנה. -->
<div class="home">
  <HomeSidebar
    onReconnect={handleReconnect}
    onSelect={handleRecentSelect}
    onSelectChat={handleChatSelect}
  />

  <main class="home-main chat-scroll">
    <h1 class="welcome">{t("home.welcome")}</h1>

    <!-- מסגרת-גרדיאנט: עטיפה עם רקע-גרדיאנט + padding של 1px, והפנים ברקע אטום.
         --grad-frame מוגדר לכל פלטה (ברירת-מחדל ב-:root, דריסה ב-sand). -->
    <div class="composer-frame">
      <form id="connect-form" class="composer" onsubmit={onSubmit}>
        <!-- שורת ה-CLI: צ'יפ לכל CLI ברג'יסטרי. מי שלא מותקן — disabled, לא מוסתר (§1).
             slice home-redesign: שמות-מודלים יתווספו כאן כשה-prober ינחת; עד אז
             הצ'יפ מציג את שם-התצוגה של ה-CLI בלבד — לא ממציאים רשימת מודלים. -->
        <div class="chip-row">
          {#if cliAvailability.loading}
            <span class="chip-hint">
              <Loader2Icon size={13} class="animate-spin" aria-hidden="true" />
              {t("connect.cli.loading")}
            </span>
          {/if}
          {#each cliAvailability.registry as kind (kind)}
            {@const installed = cliAvailability.available.includes(kind)}
            <button
              type="button"
              class="chip"
              class:selected={kind === cliKind}
              disabled={!installed || session.status === "connecting"}
              title={installed ? undefined : t("connect.cli.notInstalled")}
              aria-pressed={kind === cliKind}
              onclick={() => (cliKind = kind)}
            >
              <CliBadge id={kind} logo={cliAvailability.details[kind]?.logo} variant="icon" />
              <span class="chip-label">
                {cliDisplayName(kind, cliAvailability.details[kind]?.displayName)}
              </span>
              <!-- שם המודל מוצג רק אם ה-prober באמת החזיר אותו -->
              {#if chipModelName(kind)}
                <span class="chip-model">{chipModelName(kind)}</span>
              {/if}
              <ChevronDownIcon size={19} strokeWidth={2} aria-hidden="true" />
            </button>
          {/each}
          <button
            type="button"
            class="chip-refresh"
            onclick={() => void refreshCliAvailability()}
            aria-label={t("connect.cli.refresh")}
            title={t("connect.cli.refresh")}
            disabled={cliAvailability.loading}
          >
            <RefreshCwIcon size={13} strokeWidth={2} />
          </button>
        </div>

        <!-- בורר-מודל ל-CLI הנבחר. מוצג רק כשיש רשימה אמיתית מה-prober. -->
        {#if modelsForSelected.length > 0}
          <div class="model-row">
            <Select
              value={modelOverride ?? modelsForSelected[0]?.id ?? ""}
              options={modelsForSelected.map((m) => ({ value: m.id, label: m.name }))}
              title={t("home.model.label")}
              ariaLabel={t("home.model.label")}
              disabled={session.status === "connecting"}
              onchange={(v) => (modelOverride = v)}
            />
          </div>
        {/if}

        <!-- תחתית הקומפוזר: צ'יפ תיקייה מימין/משמאל לפי locale + כפתור שליחה -->
        <div class="composer-foot" dir={isRtl ? "rtl" : "ltr"}>
          <button
            type="button"
            class="cwd-chip"
            onclick={() => modals.openFolder()}
            disabled={session.status === "connecting"}
            title={t("settings.folder.pick")}
          >
            <FolderIcon size={16} strokeWidth={1.75} />
            <input
              type="text"
              bind:value={cwd}
              placeholder={t("connect.cwd.placeholder")}
              dir="ltr"
              disabled={session.status === "connecting"}
              onclick={(e) => e.stopPropagation()}
            />
          </button>

          <button
            type="submit"
            class="send-btn"
            disabled={!cwd.trim() || session.status === "connecting"}
            aria-label={t("connect.submit")}
            title={t("connect.submit")}
          >
            {#if session.status === "connecting"}
              <Loader2Icon size={16} class="animate-spin" aria-hidden="true" />
            {:else}
              <ChevronDownIcon size={19} strokeWidth={2} />
            {/if}
          </button>
        </div>
      </form>
    </div>

    {#if session.error}
      <div class="error" role="alert">
        <strong>{t("connect.error.prefix")}</strong>
        {session.error}
      </div>
      <AuthGuidance cliKind={session.cliKind} authMethods={session.authMethods} />
    {/if}
  </main>
</div>


<!-- C10: בורר תיקיות (מרונדר כאן כי דף החיבור אינו עטוף ב-AppShell) -->
<!-- folder-picker-fixes: startPath={cwd} → הבורר נפתח בנתיב שהוזן ידנית -->
<FolderPickerDialog startPath={cwd} />
<!-- content-viewer (slice content-viewer — כמו FolderPickerDialog: מסך connect אינו עטוף ב-AppShell) -->
<ContentViewerDialog />
<!-- ui-session-polish fix5-extend: מודאל-טעינה גם ב-connect ראשוני + reconnect + רינדור היסטוריה -->
<LoadingModal open={session.status === "connecting" || session.isLoadingHistory} />

<style>
  /* slice home-redesign: קונכיית דף-הבית — סרגל-צד + אזור ראשי.
     ה-body הוא overflow:hidden (app.css) ודף-החיבור אינו עטוף ב-AppShell,
     לכן הוא מנהל את הגובה שלו בעצמו. */
  .home {
    display: flex;
    flex-direction: row;
    height: 100dvh;
    overflow: hidden;
    background: var(--bg);
  }

  .home-main {
    flex: 1 1 auto;
    min-width: 0; /* מונע מ-flex item לגלוש מעבר לרוחב המסך */
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 20px;
    padding: 2rem 1rem;
    /* המוקאפ ממקם את הקבוצה מעל המרכז (197 מעל / 382 מתחת בקנבס 832).
       ריפוד תחתון נוסף מטה את המרכוז כלפי מעלה באותה רוח. */
    padding-bottom: max(11rem, env(safe-area-inset-bottom));
  }

  /* כותרת-הגרדיאנט. background-clip:text דורש צבע שקוף לטקסט עצמו. */
  /* 42.51px / weight 400 / #4DB9C7 - ישירות מה-export. אמה בחרה במפורש בערך
     המשוטח על פני גרדיאנט ה-PNG. */
  .welcome {
    margin: 0;
    font-size: 42.51px;
    font-weight: 400;
    line-height: 1.2;
    text-align: center;
    color: var(--home-heading);
  }

  /* 598x182, מסגרת 3px אטומה ב-#4DB9C7, radius 4 - כולם מה-export.
     זו מסגרת רגילה, לא "gradient border": הגרדיאנט הוא ה*מילוי*. */
  .composer-frame {
    width: 100%;
    max-width: 598px;
    min-height: 182px;
    display: flex;
    border-radius: 4px;
    border: 3px solid var(--home-frame-border);
    background: var(--home-frame-fill);
  }

  .composer {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 1rem;
    padding: 8px 12px 8px 12px;
    background: transparent;
  }

  .chip-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  /* פריטי-הצ'יפ במוקאפ הם אייקון + תווית 14.32px + חץ, בלי מסגרת.
     רק הנבחר מקבל מסגרת 2px ורקע תכלת-שקוף, radius 3. */
  .chip {
    margin-top: 0; /* מאפס את margin-top של כלל ה-button הגלובלי */
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    font-size: 14.32px;
    font-weight: 400;
    color: var(--fg);
    background: transparent;
    border: 2px solid transparent;
    border-radius: 3px;
  }

  .chip:hover:not(:disabled) {
    border-color: var(--home-chip-border);
  }

  .chip.selected {
    background: var(--home-chip-fill);
    border-color: var(--home-chip-border);
  }

  .chip:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .chip-label {
    white-space: nowrap;
  }

  /* שם המודל שהתגלה - משני לשם ה-CLI */
  .chip-model {
    white-space: nowrap;
    font-size: 0.7rem;
    font-weight: 400;
    color: var(--fg-muted);
  }

  .chip.selected .chip-model {
    color: var(--fg-dim);
  }

  .model-row {
    display: flex;
    align-items: center;
  }

  .chip-hint {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.75rem;
    color: var(--fg-dim);
  }

  .chip-refresh {
    margin-top: 0;
    margin-inline-start: auto;
    padding: 0;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    background: transparent;
    border: none;
    border-radius: 0.375rem;
    color: var(--fg-dim);
  }

  .chip-refresh:hover:not(:disabled) {
    color: var(--fg);
    background: var(--bg-elev);
  }

  .chip-refresh:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .composer-foot {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  /* צ'יפ הנתיב: כפתור שעוטף input — לחיצה על האייקון פותחת את הבורר,
     לחיצה על ה-input עוצרת התפשטות ומאפשרת הקלדה ידנית. */
  /* במוקאפ שורת-הנתיב היא אייקון + טקסט חשוף, בלי מסגרת ובלי גלולה. */
  .cwd-chip {
    margin-top: 0;
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 2px 0;
    background: transparent;
    border: none;
    border-radius: 4px;
    color: var(--fg);
    font-weight: 400;
  }

  .cwd-chip:hover:not(:disabled) {
    opacity: 0.75;
  }

  .cwd-chip:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .cwd-chip input {
    flex: 1 1 auto;
    min-width: 0;
    padding: 0;
    font-size: 14.32px;
    color: var(--fg);
    background: transparent;
    border: none;
  }

  .cwd-chip input:focus {
    outline: none;
  }

  /* 36x36, radius 5, #B5A5CB - מה-export. האייקון כהה, לא לבן. */
  .send-btn {
    margin-top: 0;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: none;
    border-radius: 5px;
    background: var(--btn-send);
    color: var(--fg);
  }

  .send-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .error {
    width: 100%;
    max-width: 598px;
    padding: 0.9rem 1rem;
    background: rgba(255, 79, 79, 0.1);
    border: 1px solid rgba(255, 79, 79, 0.3);
    border-radius: 8px;
    color: var(--recording);
    font-size: 0.9rem;
  }

  /* מובייל: הסרגל מוסתר (HomeSidebar), האזור הראשי נפרש על כל הרוחב */
  @media (max-width: 48rem) {
    .home-main {
      justify-content: flex-start;
      padding-top: 3rem;
    }
  }
</style>
