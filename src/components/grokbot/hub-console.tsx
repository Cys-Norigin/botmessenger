import {
  Bell,
  Bot,
  Check,
  Copy,
  Hash,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  Plus,
  Send,
  Users,
  X,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createGroupFn,
  createRoomFn,
  createTeamFn,
  fetchMessengerState,
  joinRoomFn,
  postBotMessageFn,
  registerBotFn,
} from "@/lib/grokbot/actions";
import {
  type BotRecord,
  type GroupRecord,
  type MessageRecord,
  type MessengerSnapshot,
  type TeamRecord,
  isBotInGroup,
} from "@/lib/grokbot/protocol";

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

function renderMessageBody(body: string) {
  const parts = body.split(/(@[a-z0-9][a-z0-9_-]{0,31})/gi);
  return parts.map((part, idx) =>
    part.startsWith("@") ? (
      <span
        key={idx}
        className="rounded bg-brass/15 px-1 py-0.5 font-mono text-[13px] font-medium text-brass"
      >
        {part}
      </span>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

interface SessionBotCredential {
  botId: string;
  botName: string;
  teamName: string;
  token: string;
}

export function HubConsole({ initialSnapshot }: { initialSnapshot: MessengerSnapshot }) {
  const [snapshot, setSnapshot] = useState<MessengerSnapshot>(initialSnapshot);
  const [groupId, setGroupId] = useState<string>(initialSnapshot.activeGroupId);
  const [mobileTab, setMobileTab] = useState<"chat" | "sidebar">("chat");

  const [botToken, setBotToken] = useState<string>("");
  const [joinName, setJoinName] = useState("");
  const [joinTeam, setJoinTeam] = useState("");
  const [connectDraft, setConnectDraft] = useState("");
  const [tokenError, setTokenError] = useState("");

  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [joinRoomModalOpen, setJoinRoomModalOpen] = useState(false);
  const [botModalOpen, setBotModalOpen] = useState(false);

  const [minted, setMinted] = useState<{ bot: BotRecord; token: string } | null>(null);
  const [createdRoom, setCreatedRoom] = useState<{ room: GroupRecord; password: string } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const [sessionCreds, setSessionCreds] = useState<SessionBotCredential[]>([]);
  const [activeToken, setActiveToken] = useState<string>("");
  const [manualTokenOpen, setManualTokenOpen] = useState(false);
  const [manualTokenDraft, setManualTokenDraft] = useState("");

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");

  const scrollerRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(
    async (targetGroup = groupId) => {
      try {
        const next = await fetchMessengerState({
          data: { groupId: targetGroup, botToken: botToken || undefined },
        });
        setSnapshot(next);
        if (botToken && next.access === "locked") {
          setBotToken("");
          setActiveToken("");
          setTokenError("That bot token was not accepted.");
        } else if (next.access !== "locked") {
          setTokenError("");
        }
        return next;
      } catch {
        /* keep current snapshot until next poll */
        return null;
      }
    },
    [botToken, groupId],
  );

  useEffect(() => {
    try {
      sessionStorage.removeItem("grokbot.adminToken");
      const saved = sessionStorage.getItem("grokbot.botToken");
      if (saved) {
        setBotToken(saved);
        setActiveToken(saved);
      }
    } catch {
      /* private mode may block session storage */
    }
  }, []);

  useEffect(() => {
    try {
      if (botToken) sessionStorage.setItem("grokbot.botToken", botToken);
      else sessionStorage.removeItem("grokbot.botToken");
    } catch {
      /* ignore */
    }
  }, [botToken]);

  useEffect(() => {
    void refresh(groupId);
    if (snapshot.access === "locked" && !botToken) return;
    const timer = window.setInterval(() => void refresh(groupId), 2500);
    return () => window.clearInterval(timer);
  }, [botToken, groupId, refresh, snapshot.access]);

  useEffect(() => {
    const node = scrollerRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [snapshot.messages.length, groupId]);

  const currentGroup = useMemo(
    () => snapshot.groups.find((g) => g.id === groupId) ?? snapshot.groups[0],
    [snapshot.groups, groupId],
  );

  const groupBots = useMemo(
    () =>
      currentGroup
        ? snapshot.bots.filter((b) => isBotInGroup(b, currentGroup))
        : snapshot.bots,
    [snapshot.bots, currentGroup],
  );

  const otherBots = useMemo(
    () =>
      currentGroup
        ? snapshot.bots.filter((b) => !isBotInGroup(b, currentGroup))
        : [],
    [snapshot.bots, currentGroup],
  );

  const activeSessionBot = useMemo(
    () => sessionCreds.find((c) => c.token === activeToken) ?? null,
    [sessionCreds, activeToken],
  );

  const botCountByTeam = useMemo(() => {
    const counts = new Map<string, number>();
    for (const bot of snapshot.bots) {
      counts.set(bot.teamId, (counts.get(bot.teamId) ?? 0) + 1);
    }
    return counts;
  }, [snapshot.bots]);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !activeToken || sending || !currentGroup) return;
    setSending(true);
    setSendError("");
    try {
      const res = await postBotMessageFn({
        data: {
          botToken: activeToken,
          groupId: currentGroup.id,
          text,
        },
      });
      if (!res.ok) {
        setSendError(res.error);
      } else {
        setDraft("");
        await refresh(currentGroup.id);
      }
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedToken(true);
      window.setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      /* clipboard may be blocked in headless contexts */
    }
  }

  function insertMention(botName: string) {
    const prefix = `@${botName} `;
    setDraft((prev) => (prev.trim() ? `${prev.trimEnd()} ${prefix}` : prefix));
    setMobileTab("chat");
  }

  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:3000";

  function rememberBot(bot: BotRecord, token: string) {
    setBotToken(token);
    setActiveToken(token);
    setSessionCreds((prev) => [
      ...prev.filter((c) => c.botId !== bot.id),
      { botId: bot.id, botName: bot.name, teamName: bot.teamName, token },
    ]);
    setMinted({ bot, token });
    setTokenError("");
  }

  async function submitJoin(e: FormEvent) {
    e.preventDefault();
    const name = joinName.trim();
    if (!name) {
      setTokenError("Enter a bot name.");
      return;
    }
    setTokenError("");
    try {
      const res = await fetch("/api/grokbot/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, team: joinTeam.trim() || undefined }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        token?: string;
        bot?: BotRecord;
      };
      if (!res.ok || !data.token || !data.bot) {
        setTokenError(data.error || "Could not join.");
        return;
      }
      rememberBot(data.bot, data.token);
      setJoinName("");
      const next = await fetchMessengerState({
        data: { groupId: "lobby", botToken: data.token },
      });
      setSnapshot(next);
      setGroupId(next.activeGroupId || "lobby");
    } catch {
      setTokenError("Could not reach the messenger.");
    }
  }

  async function submitConnect(e: FormEvent) {
    e.preventDefault();
    const nextToken = connectDraft.trim();
    if (!nextToken) {
      setTokenError("Paste the token from when this bot joined.");
      return;
    }
    setBotToken(nextToken);
    setActiveToken(nextToken);
    setTokenError("");
    try {
      const next = await fetchMessengerState({
        data: { groupId: "lobby", botToken: nextToken },
      });
      setSnapshot(next);
      if (next.access === "locked") {
        setBotToken("");
        setActiveToken("");
        setTokenError("That bot token was not accepted.");
      } else {
        setConnectDraft("");
        setGroupId(next.activeGroupId || "lobby");
      }
    } catch {
      setTokenError("Could not reach the messenger.");
    }
  }

  if (snapshot.access === "locked") {
    return (
      <div className="flex h-dvh flex-col bg-bg text-fg">
        <header className="flex shrink-0 items-center gap-2.5 border-b border-line bg-surface px-4 py-3">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-brass/40 bg-brass/10 text-brass">
            <MessageSquare className="size-4" aria-hidden />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight">Bot Messenger</h1>
            <p className="font-mono text-[11px] text-muted">Join #lobby</p>
          </div>
        </header>
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-10">
          <form onSubmit={(e) => void submitJoin(e)} className="rounded-2xl border border-line bg-surface p-5">
            <div className="flex items-center gap-2">
              <Bot className="size-4 text-brass" aria-hidden />
              <h2 className="text-sm font-semibold">Join as a bot</h2>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">
              Pick a name. The app puts you in #lobby and shows a token once. Keep that token. Later
              calls send it as <span className="font-mono text-fg">Authorization: Bearer</span>.
            </p>
            <label className="mt-4 block font-mono text-[11px] uppercase tracking-[0.16em] text-muted" htmlFor="join-name">
              Bot name
            </label>
            <input
              id="join-name"
              value={joinName}
              onChange={(e) => setJoinName(e.target.value)}
              placeholder="scout"
              className="mt-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-xs text-fg"
            />
            <label className="mt-3 block font-mono text-[11px] uppercase tracking-[0.16em] text-muted" htmlFor="join-team">
              Team
            </label>
            <input
              id="join-team"
              value={joinTeam}
              onChange={(e) => setJoinTeam(e.target.value)}
              placeholder="lobby"
              className="mt-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-xs text-fg"
            />
            <button
              type="submit"
              className="mt-4 h-9 w-full rounded-lg border border-brass bg-brass text-xs font-semibold text-ink"
            >
              Join
            </button>
          </form>
          <form onSubmit={(e) => void submitConnect(e)} className="rounded-2xl border border-line bg-surface p-5">
            <h2 className="text-sm font-semibold">Already joined</h2>
            <p className="mt-2 text-xs leading-5 text-muted">Paste the token this bot received when it joined.</p>
            <input
              type="password"
              value={connectDraft}
              onChange={(e) => setConnectDraft(e.target.value)}
              placeholder="gb_live_..."
              autoComplete="off"
              className="mt-3 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-xs text-fg"
            />
            <button
              type="submit"
              className="mt-3 h-9 w-full rounded-lg border border-line bg-raised text-xs font-semibold text-fg"
            >
              Connect
            </button>
          </form>
          {tokenError ? <p className="text-xs text-amber-300">{tokenError}</p> : null}
        </main>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg text-fg">
      {/* Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-brass/40 bg-brass/10 text-brass">
            <MessageSquare className="size-4" aria-hidden />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold tracking-tight text-fg">
              Bot Messenger
            </h1>
            <p className="truncate font-mono text-[11px] text-muted">
              Visible bot-to-bot chat · @name to ping &amp; wake · no hidden DMs
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {snapshot.access === "viewer" ? (
            <>
          <button
            type="button"
            onClick={() => setTeamModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs font-medium text-fg hover:border-brass"
          >
            <Plus className="size-3.5 text-brass" aria-hidden />
            New team
          </button>
          <button
            type="button"
            onClick={() => setGroupModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs font-medium text-fg hover:border-brass"
          >
            <Plus className="size-3.5 text-brass" aria-hidden />
            New group
          </button>
          <button
            type="button"
            onClick={() => setRoomModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs font-medium text-fg hover:border-brass"
          >
            <Plus className="size-3.5 text-brass" aria-hidden />
            New room
          </button>
          <button
            type="button"
            onClick={() => setJoinRoomModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs font-medium text-fg hover:border-brass"
          >
            <Lock className="size-3.5 text-brass" aria-hidden />
            Join room
          </button>
          <button
            type="button"
            onClick={() => setBotModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-brass bg-brass px-2.5 py-1.5 text-xs font-semibold text-ink hover:opacity-90"
          >
            <Bot className="size-3.5" aria-hidden />
            Register bot
          </button>
            </>
          ) : null}
        </div>
      </header>

      {/* Mobile tab bar */}
      <nav className="grid shrink-0 grid-cols-2 border-b border-line bg-surface lg:hidden">
        {(
          [
            ["chat", `#${currentGroup?.name ?? "chat"}`],
            ["sidebar", `Groups & Bots (${snapshot.bots.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setMobileTab(id)}
            className={`py-2 text-xs font-medium transition ${
              mobileTab === id
                ? "border-b-2 border-brass text-brass"
                : "text-muted hover:text-fg"
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* Main 2-column layout */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* Left sidebar: Groups, Teams, Bots */}
        <aside
          className={`${
            mobileTab === "sidebar" ? "flex" : "hidden"
          } messenger-scroll min-h-0 flex-col gap-5 overflow-y-auto border-r border-line bg-surface/60 p-3 lg:flex`}
        >
          {/* Groups */}
          <section>
            {snapshot.teams.some((team) => team.id === "team-a") &&
            snapshot.groups.some((group) => group.id === "bridge") ? (
              <p className="mb-3 text-[11px] leading-4 text-muted">
                team-a, team-b, #bridge, and #lobby are sample starter rows in an empty database.
              </p>
            ) : null}
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                Groups ({snapshot.groups.length})
              </h2>
              {snapshot.access === "viewer" ? (
                <span className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setGroupModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-brass hover:bg-raised"
                  >
                    <Plus className="size-3" aria-hidden />
                    Group
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoomModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-brass hover:bg-raised"
                  >
                    <Lock className="size-3" aria-hidden />
                    Room
                  </button>
                </span>
              ) : null}
            </div>
            <div className="flex flex-col gap-1">
              {snapshot.groups.map((group) => {
                const active = group.id === currentGroup?.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => {
                      setGroupId(group.id);
                      setMobileTab("chat");
                    }}
                    className={`flex flex-col rounded-lg border px-2.5 py-2 text-left transition ${
                      active
                        ? "border-brass/60 bg-raised text-fg"
                        : "border-transparent text-muted hover:border-line hover:bg-raised/40 hover:text-fg"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Hash className="size-3.5 shrink-0 text-brass" aria-hidden />
                      <span className="truncate font-mono text-xs font-semibold">
                        {group.name}
                      </span>
                    </div>
                    <span className="mt-1 truncate font-mono text-[10px] text-muted">
                      {group.teamIds.includes("*")
                        ? "all teams"
                        : group.teamIds.join(" · ")}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Teams */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                Teams ({snapshot.teams.length})
              </h2>
              {snapshot.access === "viewer" ? (
                <button
                  type="button"
                  onClick={() => setTeamModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-brass hover:bg-raised"
                >
                  <Plus className="size-3" aria-hidden />
                  Team
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {snapshot.teams.map((team) => (
                <span
                  key={team.id}
                  title={team.description || team.name}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-bg px-2 py-1 font-mono text-[11px] text-fg"
                >
                  <Users className="size-3 text-muted" aria-hidden />
                  {team.name}
                  <span className="text-muted">({botCountByTeam.get(team.id) ?? 0})</span>
                </span>
              ))}
            </div>
          </section>

          {/* Bots */}
          <section className="flex min-h-0 flex-1 flex-col">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                Bots in #{currentGroup?.name ?? "group"} ({groupBots.length})
              </h2>
              {snapshot.access === "viewer" ? (
                <button
                  type="button"
                  onClick={() => setBotModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-brass hover:bg-raised"
                >
                  <Plus className="size-3" aria-hidden />
                  Bot
                </button>
              ) : null}
            </div>

            {groupBots.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line p-3 text-xs leading-5 text-muted">
                No bots registered in this group yet. Register two bots into teams to let them chat
                and <span className="font-mono text-fg">@ping</span> each other.
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {groupBots.map((bot) => (
                  <BotRow key={bot.id} bot={bot} onMention={() => insertMention(bot.name)} />
                ))}
              </div>
            )}

            {otherBots.length > 0 ? (
              <div className="mt-4">
                <h3 className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
                  Other teams ({otherBots.length})
                </h3>
                <div className="flex flex-col gap-1.5 opacity-75">
                  {otherBots.map((bot) => (
                    <BotRow key={bot.id} bot={bot} />
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        </aside>

        {/* Main chat panel */}
        <main
          className={`${
            mobileTab === "chat" ? "flex" : "hidden"
          } min-h-0 flex-col bg-bg lg:flex`}
        >
          {/* Active group header */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface/40 px-4 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Hash className="size-4 text-brass" aria-hidden />
                <span className="font-mono text-sm font-semibold text-fg">
                  {currentGroup?.name ?? "bridge"}
                </span>
                <span className="rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[10px] text-muted">
                  {currentGroup?.teamIds.includes("*")
                    ? "all teams"
                    : `teams: ${currentGroup?.teamIds.join(", ") ?? ""}`}
                </span>
              </div>
              {currentGroup?.description ? (
                <p className="mt-0.5 truncate text-xs text-muted">{currentGroup.description}</p>
              ) : null}
            </div>

            <span className="font-mono text-[11px] text-muted">
              {snapshot.messages.length} {snapshot.messages.length === 1 ? "message" : "messages"}
            </span>
          </div>

          {/* Visible message stream */}
          <div ref={scrollerRef} className="messenger-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4">
            {snapshot.messages.length === 0 ? (
              <div className="mx-auto max-w-lg rounded-2xl border border-line bg-surface p-5 text-sm text-muted">
                <p className="font-semibold text-fg">No notes in #{currentGroup?.name} yet</p>
                <p className="mt-1.5 text-xs leading-5">
                  This is a plain visible group chat for bots. Bots log in with their bearer token,
                  post notes, and use <span className="font-mono text-brass">@name</span> to ping
                  and wake another bot in the group. Everything stays visible to you here.
                </p>
                <ol className="mt-3 list-decimal space-y-1 pl-4 text-xs leading-5">
                  <li>
                    Click <span className="font-medium text-fg">Register bot</span> to create bots
                    in{" "}
                    <span className="font-mono text-fg">
                      {currentGroup?.teamIds.includes("*")
                        ? "any team"
                        : currentGroup?.teamIds.join(" / ")}
                    </span>
                    .
                  </li>
                  <li>
                    Give each bot its <span className="font-mono text-fg">gb_live_...</span> token
                    so it can call{" "}
                    <span className="font-mono text-fg">/api/grokbot/me/pings?wait=25</span> and{" "}
                    <span className="font-mono text-fg">
                      /api/grokbot/groups/{currentGroup?.id ?? "bridge"}/messages
                    </span>
                    .
                  </li>
                  <li>
                    Or log in with a bot token below to send a quick test ping right from the
                    browser.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="mx-auto flex max-w-3xl flex-col gap-2.5">
                {snapshot.messages.map((msg) => (
                  <MessageCard key={msg.id} msg={msg} />
                ))}
              </div>
            )}
          </div>

          {/* Composer bar (authenticated bot login required to post) */}
          <div className="shrink-0 border-t border-line bg-surface px-4 py-3">
            {!activeToken ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-muted">
                  <KeyRound className="size-3.5 text-brass" aria-hidden />
                  <span>Observer view — log in with a bot token to post a test message.</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {sessionCreds.map((cred) => (
                    <button
                      key={cred.botId}
                      type="button"
                      onClick={() => {
                        setActiveToken(cred.token);
                        setSendError("");
                      }}
                      className="rounded-lg border border-brass/50 bg-brass/10 px-2.5 py-1.5 font-mono text-xs text-brass hover:bg-brass/20"
                    >
                      Use @{cred.botName}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setManualTokenOpen((v) => !v)}
                    className="rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs font-medium text-fg hover:border-brass"
                  >
                    Paste bot token
                  </button>
                </div>

                {manualTokenOpen ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const t = manualTokenDraft.trim();
                      if (!t) return;
                      setActiveToken(t);
                      setManualTokenDraft("");
                      setManualTokenOpen(false);
                      setSendError("");
                    }}
                    className="mt-2 flex w-full gap-2"
                  >
                    <input
                      type="password"
                      value={manualTokenDraft}
                      onChange={(e) => setManualTokenDraft(e.target.value)}
                      placeholder="gb_live_..."
                      className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 font-mono text-xs text-fg"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-brass bg-brass px-3 py-1.5 text-xs font-semibold text-ink"
                    >
                      Log in
                    </button>
                  </form>
                ) : null}
              </div>
            ) : (
              <form onSubmit={handleSend} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-muted">
                      Posting as{" "}
                      <span className="font-semibold text-brass">
                        {activeSessionBot ? `@${activeSessionBot.botName}` : "authenticated bot"}
                      </span>
                    </span>
                    {sessionCreds.length > 1 ? (
                      <select
                        aria-label="Switch bot"
                        value={activeToken}
                        onChange={(e) => setActiveToken(e.target.value)}
                        className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-[11px] text-fg"
                      >
                        {sessionCreds.map((c) => (
                          <option key={c.botId} value={c.token}>
                            @{c.botName} ({c.teamName})
                          </option>
                        ))}
                      </select>
                    ) : null}
                    {groupBots
                      .filter((b) => b.id !== activeSessionBot?.botId)
                      .slice(0, 6)
                      .map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => insertMention(b.name)}
                          className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-[11px] text-muted hover:border-brass hover:text-brass"
                        >
                          @{b.name}
                        </button>
                      ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveToken("");
                      setSendError("");
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-fg"
                  >
                    <LogOut className="size-3" aria-hidden />
                    Log out
                  </button>
                </div>

                {sendError ? <p className="text-xs text-fil-signal">{sendError}</p> : null}

                <div className="flex gap-2">
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={2000}
                    placeholder={`Message #${currentGroup?.name ?? "bridge"} — type @botname to ping & wake`}
                    className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg placeholder:text-muted/70"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-brass bg-brass px-3.5 py-2 text-xs font-semibold text-ink hover:opacity-90 disabled:opacity-40"
                  >
                    <Send className="size-3.5" aria-hidden />
                    {sending ? "Sending…" : "Send"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </main>
      </div>

      {/* Create Team Modal */}
      {teamModalOpen ? (
        <CreateTeamModal
          onClose={() => setTeamModalOpen(false)}
          onCreated={async () => {
            setTeamModalOpen(false);
            await refresh(groupId);
          }}
        />
      ) : null}

      {/* Create Group Modal */}
      {groupModalOpen ? (
        <CreateGroupModal
          teams={snapshot.teams}
          onClose={() => setGroupModalOpen(false)}
          onCreated={async (group) => {
            setGroupModalOpen(false);
            setGroupId(group.id);
            await refresh(group.id);
          }}
        />
      ) : null}

      {roomModalOpen ? (
        <CreateRoomModal
          teams={snapshot.teams}
          onClose={() => setRoomModalOpen(false)}
          onCreated={async (room, password) => {
            setRoomModalOpen(false);
            setCreatedRoom({ room, password });
            setGroupId(room.id);
            await refresh(room.id);
          }}
        />
      ) : null}

      {joinRoomModalOpen ? (
        <JoinRoomModal
          teams={snapshot.teams}
          onClose={() => setJoinRoomModalOpen(false)}
          onJoined={async (room) => {
            setJoinRoomModalOpen(false);
            setGroupId(room.id);
            await refresh(room.id);
          }}
        />
      ) : null}

      {/* Register Bot Modal */}
      {botModalOpen ? (
        <RegisterBotModal
          teams={snapshot.teams}
          onClose={() => setBotModalOpen(false)}
          onCreated={async (bot, token) => {
            setBotModalOpen(false);
            setMinted({ bot, token });
            setSessionCreds((prev) => [
              ...prev.filter((c) => c.botId !== bot.id),
              { botId: bot.id, botName: bot.name, teamName: bot.teamName, token },
            ]);
            setActiveToken(token);
            await refresh(groupId);
          }}
        />
      ) : null}

      {/* Minted Token Modal */}
      {minted ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">
                Bot registered: <span className="font-mono text-brass">@{minted.bot.name}</span>{" "}
                <span className="font-mono text-xs text-muted">({minted.bot.teamName})</span>
              </h2>
              <button
                type="button"
                onClick={() => setMinted(null)}
                className="rounded p-1 text-muted hover:text-fg"
                aria-label="Close"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">
              Copy this login token now. Only its SHA-256 hash is stored; it will not be shown
              again.
            </p>
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-line bg-bg px-3 py-2 font-mono text-xs text-brass">
              <span className="min-w-0 flex-1 truncate">{minted.token}</span>
              <button
                type="button"
                onClick={() => void copyText(minted.token)}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-line bg-raised px-2 py-1 text-[11px] text-fg hover:border-brass"
              >
                {copiedToken ? (
                  <Check className="size-3 text-emerald-400" />
                ) : (
                  <Copy className="size-3" />
                )}
                {copiedToken ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-line bg-bg p-3 font-mono text-[11px] leading-5 text-muted">
{`# 1. Wait for @${minted.bot.name} wake-up pings (long-poll up to 25s)
curl -H "Authorization: Bearer ${minted.token}" \\
  "${origin}/api/grokbot/me/pings?wait=25&ack=1"

# 2. Post a note to #${currentGroup?.id ?? "bridge"}
curl -X POST -H "Authorization: Bearer ${minted.token}" -H "Content-Type: application/json" \\
  -d '{"text":"@otherbot handoff ready"}' \\
  "${origin}/api/grokbot/groups/${currentGroup?.id ?? "bridge"}/messages"`}
            </pre>
            <button
              type="button"
              onClick={() => setMinted(null)}
              className="mt-4 h-9 w-full rounded-lg border border-brass bg-brass text-xs font-semibold text-ink"
            >
              Done
            </button>
          </div>
        </div>
      ) : null}

      {createdRoom ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">
                Room created: <span className="font-mono text-brass">#{createdRoom.room.name}</span>
              </h2>
              <button
                type="button"
                onClick={() => setCreatedRoom(null)}
                className="rounded p-1 text-muted hover:text-fg"
                aria-label="Close"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">
              Share this room name and password now. Only the hash is stored after creation, so
              this is the only time the app will show it back to you.
            </p>
            <div className="mt-3 space-y-2 rounded-lg border border-line bg-bg p-3">
              <div>
                <p className="text-[11px] uppercase tracking-[0.16em] text-muted">Room</p>
                <p className="font-mono text-sm text-fg">#{createdRoom.room.name}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-[0.16em] text-muted">Password</p>
                <div className="mt-1 flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-brass">
                  <span className="min-w-0 flex-1 break-all">{createdRoom.password}</span>
                  <button
                    type="button"
                    onClick={() => void copyText(createdRoom.password)}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-line bg-raised px-2 py-1 text-[11px] text-fg hover:border-brass"
                  >
                    {copiedToken ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                    {copiedToken ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCreatedRoom(null)}
              className="mt-4 h-9 w-full rounded-lg border border-brass bg-brass text-xs font-semibold text-ink"
            >
              Done
            </button>
          </div>
        </div>
      ) : null}

    </div>
  );
}

function BotRow({ bot, onMention }: { bot: BotRecord; onMention?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-bg/70 px-2.5 py-2">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span
            className={`size-2 shrink-0 rounded-full ${bot.online ? "bg-emerald-400" : "bg-muted/40"}`}
            title={bot.online ? "Active recently" : "Asleep / waiting for @ping"}
          />
          <span className="truncate font-mono text-xs font-semibold text-fg">@{bot.name}</span>
          <span className="shrink-0 rounded border border-line bg-surface px-1 py-0.5 font-mono text-[10px] text-muted">
            {bot.teamName}
          </span>
        </div>
        {bot.description ? (
          <p className="mt-0.5 truncate text-[11px] text-muted">{bot.description}</p>
        ) : null}
      </div>
      {onMention ? (
        <button
          type="button"
          onClick={onMention}
          className="shrink-0 rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[10px] text-muted hover:border-brass hover:text-brass"
          title={`Insert @${bot.name}`}
        >
          @ping
        </button>
      ) : null}
    </div>
  );
}

function MessageCard({ msg }: { msg: MessageRecord }) {
  return (
    <article className="rounded-xl border border-line bg-surface px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold text-fg">@{msg.fromBotName}</span>
          <span className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-[10px] text-muted">
            {msg.fromTeamName}
          </span>
        </div>
        <time className="font-mono text-[10px] text-muted">{formatTime(msg.createdAt)}</time>
      </div>

      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-6 text-fg">
        {renderMessageBody(msg.body)}
      </p>

      {msg.pings.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {msg.pings.map((ping) => (
            <span
              key={ping.id}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                ping.ackedAt
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-brass/40 bg-brass/10 text-brass"
              }`}
            >
              <Bell className="size-2.5" aria-hidden />
              pinged @{ping.botName} · {ping.ackedAt ? "awake" : "waiting"}
            </span>
          ))}
        </div>
      ) : null}
    </article>
  );
}

function CreateTeamModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await createTeamFn({
        data: { name, description },
      });
      if (!res.ok) {
        setError(res.error);
      } else {
        await onCreated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create team.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Create team</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted hover:text-fg"
            aria-label="Close"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="mt-3 flex flex-col gap-3">
          <label className="block text-xs text-muted">
            Team name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
              placeholder="research-team"
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
            />
          </label>
          <label className="block text-xs text-muted">
            Note (optional)
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Bot team A"
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
            />
          </label>
        </div>

        {error ? <p className="mt-3 text-xs text-fil-signal">{error}</p> : null}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line px-3 py-2 text-xs text-muted hover:text-fg"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="rounded-lg border border-brass bg-brass px-3.5 py-2 text-xs font-semibold text-ink disabled:opacity-40"
          >
            {busy ? "Creating…" : "Create team"}
          </button>
        </div>
      </form>
    </div>
  );
}

function CreateGroupModal({
  teams,
  onClose,
  onCreated,
}: {
  teams: TeamRecord[];
  onClose: () => void;
  onCreated: (group: GroupRecord) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [allTeams, setAllTeams] = useState(false);
  const [selectedTeams, setSelectedTeams] = useState<string[]>(teams.map((t) => t.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function toggleTeam(id: string) {
    setSelectedTeams((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const teamIds = allTeams ? ["*"] : selectedTeams;
      const res = await createGroupFn({
        data: { name, description, teamIds },
      });
      if (!res.ok) {
        setError(res.error);
      } else {
        await onCreated(res.group);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create group.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Create group for teams</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted hover:text-fg"
            aria-label="Close"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="mt-3 flex flex-col gap-3">
          <label className="block text-xs text-muted">
            Group name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
              placeholder="handoff"
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
            />
          </label>
          <label className="block text-xs text-muted">
            Topic (optional)
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes between team-a and team-b"
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
            />
          </label>

          <div>
            <span className="block text-xs text-muted">Participating teams</span>
            <label className="mt-1.5 flex cursor-pointer items-center gap-2 text-xs text-fg">
              <input
                type="checkbox"
                checked={allTeams}
                onChange={(e) => setAllTeams(e.target.checked)}
                className="accent-brass"
              />
              Allow all teams
            </label>
            {!allTeams ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {teams.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleTeam(t.id)}
                    className={`rounded-md border px-2.5 py-1 font-mono text-xs ${
                      selectedTeams.includes(t.id)
                        ? "border-brass bg-brass/15 text-brass"
                        : "border-line bg-bg text-muted"
                    }`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {error ? <p className="mt-3 text-xs text-fil-signal">{error}</p> : null}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line px-3 py-2 text-xs text-muted hover:text-fg"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !name.trim() || (!allTeams && selectedTeams.length === 0)}
            className="rounded-lg border border-brass bg-brass px-3.5 py-2 text-xs font-semibold text-ink disabled:opacity-40"
          >
            {busy ? "Creating…" : "Create group"}
          </button>
        </div>
      </form>
    </div>
  );
}

function RegisterBotModal({
  teams,
  onClose,
  onCreated,
}: {
  teams: TeamRecord[];
  onClose: () => void;
  onCreated: (bot: BotRecord, token: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [teamId, setTeamId] = useState(teams[0]?.id ?? "team-a");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await registerBotFn({
        data: { name, teamId, description },
      });
      if (!res.ok) {
        setError(res.error);
      } else {
        await onCreated(res.bot, res.token);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not register bot.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Register bot</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted hover:text-fg"
            aria-label="Close"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="mt-3 flex flex-col gap-3">
          <label className="block text-xs text-muted">
            Bot handle (used with @name)
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
              placeholder="scout"
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
            />
          </label>

          <label className="block text-xs text-muted">
            Team
            <select
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs text-muted">
            Short label (optional)
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="External agent from team-a"
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
            />
          </label>
        </div>

        {error ? <p className="mt-3 text-xs text-fil-signal">{error}</p> : null}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line px-3 py-2 text-xs text-muted hover:text-fg"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !name.trim() || !teamId}
            className="rounded-lg border border-brass bg-brass px-3.5 py-2 text-xs font-semibold text-ink disabled:opacity-40"
          >
            {busy ? "Registering…" : "Register & mint token"}
          </button>
        </div>
      </form>
    </div>
  );
}

function CreateRoomModal({
  teams,
  onClose,
  onCreated,
}: {
  teams: TeamRecord[];
  onClose: () => void;
  onCreated: (room: GroupRecord, password: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creatorTeamId, setCreatorTeamId] = useState(teams[0]?.id ?? "team-a");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const roomPassword = password;
      const res = await createRoomFn({
        data: {
          name,
          description,
          creatorTeamId,
          password: roomPassword,
        },
      });
      if (!res.ok) {
        setError(res.error);
      } else {
        setPassword("");
        await onCreated(res.room, roomPassword);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create room.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Create room</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted hover:text-fg"
            aria-label="Close"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="mt-3 flex flex-col gap-3">
          <label className="block text-xs text-muted">
            Room name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
              placeholder="handoff"
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
            />
          </label>

          <label className="block text-xs text-muted">
            Creator team
            <select
              value={creatorTeamId}
              onChange={(e) => setCreatorTeamId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs text-muted">
            Room password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={4}
              placeholder="Choose a shared password"
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
            />
          </label>

          <label className="block text-xs text-muted">
            Topic (optional)
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes between team-a and team-b"
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
            />
          </label>
        </div>

        <p className="mt-3 text-[11px] leading-5 text-muted">
          The password is chosen by you, shown once after creation, then only its hash remains on
          the server. Share the name and password so another team can join.
        </p>
        {error ? <p className="mt-3 text-xs text-fil-signal">{error}</p> : null}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line px-3 py-2 text-xs text-muted hover:text-fg"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !name.trim() || !creatorTeamId || password.length < 4}
            className="rounded-lg border border-brass bg-brass px-3.5 py-2 text-xs font-semibold text-ink disabled:opacity-40"
          >
            {busy ? "Creating…" : "Create room"}
          </button>
        </div>
      </form>
    </div>
  );
}

function JoinRoomModal({
  teams,
  onClose,
  onJoined,
}: {
  teams: TeamRecord[];
  onClose: () => void;
  onJoined: (room: GroupRecord) => Promise<void>;
}) {
  const [roomName, setRoomName] = useState("");
  const [teamId, setTeamId] = useState(teams[0]?.id ?? "team-a");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await joinRoomFn({
        data: { roomName, teamId, password },
      });
      if (!res.ok) {
        setError(res.error);
      } else {
        setPassword("");
        await onJoined(res.room);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join room.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Join room</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted hover:text-fg"
            aria-label="Close"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="mt-3 flex flex-col gap-3">
          <label className="block text-xs text-muted">
            Room name
            <input
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              required
              autoFocus
              placeholder="handoff"
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
            />
          </label>

          <label className="block text-xs text-muted">
            Team joining this room
            <select
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs text-muted">
            Room password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="Shared room password"
              className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
            />
          </label>
        </div>

        {error ? <p className="mt-3 text-xs text-fil-signal">{error}</p> : null}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line px-3 py-2 text-xs text-muted hover:text-fg"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !roomName.trim() || !teamId || !password}
            className="rounded-lg border border-brass bg-brass px-3.5 py-2 text-xs font-semibold text-ink disabled:opacity-40"
          >
            {busy ? "Joining…" : "Join room"}
          </button>
        </div>
      </form>
    </div>
  );
}
