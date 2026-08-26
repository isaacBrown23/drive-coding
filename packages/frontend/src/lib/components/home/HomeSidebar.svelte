<script lang="ts">
/**
 * HomeSidebar - סרגל-הצד של דף-הבית (`/`).
 *
 * המידות והצבעים מגיעים מה-export של המוקאפ (`html.html`, קנבס 1280x832):
 * רוחב 284, רקע לוונדר שקוף מעל החול, כותרות-מקטע 25.6px ב-#7A75A3, פריטים
 * 19.82px, כרטיס "Active Process" בצבע החול עם radius 7.
 *
 * ה-export הוא absolute-positioned; כאן זה נבנה כזרימה (flex) עם אותם ערכים,
 * כדי שהסרגל יתהפך לימין בעברית וישרוד רוחבי-מסך אחרים.
 *
 * לא נעשה שימוש ב-RecentProjectsPanel/ActiveProcessesPanel הקיימים: ה-chrome
 * שלהם (כותרות, כפתורי-קיפול, ידיות-גרירה) אינו במוקאפ. הנתונים מגיעים מאותם
 * view-models, רק התצוגה שונה.
 *
 * ─── slice home-redesign ───
 */
import type { AgentPublic, MachineStats } from "@drive-coding/core"
import ChevronDownIcon from "@lucide/svelte/icons/chevron-down"
import CpuIcon from "@lucide/svelte/icons/cpu"
import FolderIcon from "@lucide/svelte/icons/folder"
import GlobeIcon from "@lucide/svelte/icons/globe"
import MemoryStickIcon from "@lucide/svelte/icons/memory-stick"
import { onMount } from "svelte"
import type { RecentProject } from "$lib/adapters/recent-projects"
import type { SessionHistoryEntry } from "$lib/adapters/sessions-history"
import { listSessionHistory } from "$lib/adapters/sessions-history"
import { getMachineStats } from "$lib/adapters/system-api"
import LanguageSelect from "$lib/components/settings/LanguageSelect.svelte"
import CliBadge from "$lib/components/ui/CliBadge.svelte"
import { getActiveAgents, getCliAvailability, getI18n, getRecentProjects } from "$lib/context"
import { basename } from "$lib/util/path"

interface Props {
  onReconnect: (agent: AgentPublic) => void
  onSelect: (project: RecentProject) => void
  onSelectChat: (entry: SessionHistoryEntry) => void
}

const { onReconnect, onSelect, onSelectChat }: Props = $props()

const t = getI18n().t
const recent = getRecentProjects()
const activeAgents = getActiveAgents()
const cliAvailability = getCliAvailability()

let stats = $state<MachineStats | null>(null)
let chats = $state<SessionHistoryEntry[]>([])

/** אותו קצב-דגימה של ActiveProcessesPanel (12s) - לא פותחים poll שני מהיר יותר. */
const STATS_POLL_MS = 12_000

onMount(() => {
  const ac = new AbortController()

  const pullStats = () => {
    getMachineStats(ac.signal)
      .then((s) => {
        stats = s
      })
      .catch(() => {
        /* אין /api/diag → פשוט לא מציגים שורת-מדדים */
      })
  }

  pullStats()
  const timer = setInterval(pullStats, STATS_POLL_MS)

  void recent.refresh()
  void activeAgents.refresh()
  listSessionHistory(ac.signal)
    .then((rows) => {
      chats = rows
    })
    .catch(() => {
      /* פאנל משני - כשל לא שובר את דף-הבית */
    })

  return () => {
    clearInterval(timer)
    ac.abort()
  }
})

const memGb = $derived(stats ? (stats.totalMemMB / 1024).toFixed(1) : "")
const usedGb = $derived(stats ? (stats.usedMemMB / 1024).toFixed(1) : "")

/** כותרת צ'אט: מה שה-CLI נתן, ואם לא נתן - שם התיקייה. */
function chatLabel(entry: SessionHistoryEntry): string {
  return entry.title.trim() !== "" ? entry.title : basename(entry.cwd)
}

function agentLabel(agent: AgentPublic): string {
  return agent.title?.trim() ? agent.title : basename(agent.cwd)
}
</script>

<aside class="home-sidebar">
  <!-- ── מדדי-מכונה ──
       המוקאפ מראה גם אחוז-סוללה ושתי טמפרטורות (14c / 87c). ל-MachineStats אין
       שדות כאלה (memPct/loadPct/מגה-בייטים בלבד), ולכן הם לא מוצגים - לא ממציאים
       מספרים. יידרש איסוף חדש ב-BE אם אמה רוצה אותם. -->
  {#if stats}
    <div class="stats" dir="ltr">
      <span class="stat">
        <CpuIcon size={20} strokeWidth={2} aria-hidden="true" />
        <span class="stat-main">~{stats.loadPct}%</span>
      </span>
      <span class="stat">
        <MemoryStickIcon size={20} strokeWidth={2} aria-hidden="true" />
        <span class="stat-main">{stats.memPct}%</span>
        <span class="stat-sub">{usedGb}/{memGb}GB</span>
      </span>
    </div>
  {/if}

  <div class="sidebar-scroll chat-scroll">
    <!-- ── Folders ── -->
    <h2 class="section">{t("home.folders.title")}</h2>
    <ul class="list">
      {#each recent.projects as project (project.cwd)}
        <li>
          <button type="button" class="row" onclick={() => onSelect(project)}>
            <FolderIcon size={24} strokeWidth={2} aria-hidden="true" />
            <span class="row-label">{basename(project.cwd)}</span>
          </button>
        </li>
      {/each}
    </ul>

    <!-- ── Chats ── -->
    <h2 class="section">{t("home.chats.title")}</h2>
    {#if chats.length === 0}
      <p class="empty">{t("home.chats.empty")}</p>
    {:else}
      <ul class="list">
        {#each chats as entry (entry.sessionId)}
          <li>
            <button type="button" class="row" onclick={() => onSelectChat(entry)}>
              <CliBadge
                id={entry.kind}
                logo={cliAvailability.details[entry.kind]?.logo}
                variant="icon"
              />
              <span class="row-label">{chatLabel(entry)}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  <!-- ── כרטיס "Active Process" ──
       במוקאפ זה כרטיס בצבע החול (#E3D2BD) על גבי הלוונדר, radius 7. -->
  <section class="active-card">
    <span class="active-title">{t("connect.agents.title")}</span>
    {#if activeAgents.agents.length === 0}
      <p class="empty">{t("connect.agents.empty")}</p>
    {:else}
      <ul class="list">
        {#each activeAgents.agents as agent (agent.id)}
          <li>
            <button type="button" class="active-row" onclick={() => onReconnect(agent)}>
              <CliBadge
                id={agent.cliKind}
                logo={cliAvailability.details[agent.cliKind]?.logo}
                variant="icon"
              />
              <span class="row-label">{agentLabel(agent)}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <!-- ── שפה ── -->
  <div class="lang-row">
    <GlobeIcon size={24} strokeWidth={2} aria-hidden="true" />
    <LanguageSelect />
    <ChevronDownIcon size={19} strokeWidth={2} aria-hidden="true" />
  </div>
</aside>

<style>
  /* רוחב 284 ורקע לוונדר-שקוף - שניהם מה-export. השקיפות מכוונת: הערך האטום
     (#d2c1c2) הוא רק תוצאת ההרכבה מעל החול. */
  .home-sidebar {
    flex-shrink: 0;
    width: 284px;
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 7px 11px 10px;
    background: var(--home-sidebar);
    overflow: hidden;
  }

  .stats {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .stat {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--fg);
  }

  .stat-main {
    font-size: 17px;
  }

  .stat-sub {
    font-size: 10.67px;
    color: var(--fg);
    opacity: 0.75;
  }

  .sidebar-scroll {
    flex: 1 1 auto;
    min-height: 0; /* בלי זה flex-child לא מתכווץ ולא נגלל */
    overflow-y: auto;
  }

  /* כותרות-מקטע: 25.6px ב-#7A75A3, ישירות מה-export. */
  .section {
    margin: 6px 0 4px;
    padding-inline-start: 8px;
    font-size: 25.6px;
    font-weight: 400;
    line-height: 1.2;
    color: var(--home-section);
  }

  .list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .row {
    margin-top: 0; /* מאפס את margin-top של כלל ה-button הגלובלי */
    width: 100%;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 2px 4px;
    background: transparent;
    border: none;
    border-radius: 6px;
    color: var(--fg);
    font-size: 19.82px;
    font-weight: 400;
    text-align: start;
  }

  .row:hover {
    background: rgba(255, 255, 255, 0.25);
  }

  .row-label {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .empty {
    margin: 0;
    padding: 2px 6px;
    font-size: 13px;
    color: var(--fg-dim);
  }

  .active-card {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 127px;
    overflow-y: auto;
    padding: 6px 12px 10px;
    background: var(--bg);
    border-radius: 7px;
  }

  .active-title {
    font-size: 12.27px;
    color: var(--fg);
  }

  .active-row {
    margin-top: 0;
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2px 4px;
    background: transparent;
    border: none;
    border-radius: 5px;
    color: var(--fg);
    font-size: 13.83px;
    font-weight: 400;
    text-align: start;
  }

  .active-row:hover {
    background: rgba(0, 0, 0, 0.05);
  }

  .lang-row {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 19.82px;
    color: var(--fg);
    padding-bottom: max(0px, env(safe-area-inset-bottom));
  }

  /* מובייל: הסרגל יורד מהמסך; דף-הבית חוזר לעמודה יחידה (ר' +page.svelte) */
  @media (max-width: 48rem) {
    .home-sidebar {
      display: none;
    }
  }
</style>
