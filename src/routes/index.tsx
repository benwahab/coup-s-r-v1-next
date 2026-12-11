import { createFileRoute } from "@tanstack/react-router";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ShieldCheck,
  Smartphone,
  Zap,
  Radio,
  Clock,
  CalendarDays,
  Trophy,
  Users,
  Goal,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";

import { supabase } from "@/integrations/supabase/client";
import { formatFcfa, formatHour } from "@/lib/utils";
import { nextDailyEvent, nextWeeklyEvent, diffParts, drawNameForDate, nigerDateLabel, scheduleForNigerDay, type WeeklyGameSchedule } from "@/lib/schedule";
import heroBackground from "@/assets/coup-sur-celebration.webp.asset.json";
import heroBackgroundMobile from "@/assets/coup-sur-celebration-mobile.webp.asset.json";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Coup Sûr — Jouez en ligne au Niger" },
      {
        name: "description",
        content:
          "Jouez au PMU, Loto Balsa et Pari Foot depuis votre téléphone. Paiement mobile, reçu QR Code, notification de gain par SMS.",
      },
      { property: "og:title", content: "Coup Sûr — Jouez en ligne au Niger" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      {
        property: "og:description",
        content: "PMU, Loto Balsa, Pari Foot. Jouez en 3 clics depuis Niamey ou partout au Niger.",
      },
    ],
    links: [
      // Keep route head runtime-safe in Lovable Preview. The hero remains rendered
      // normally by the page; no generated asset manifest is evaluated during route bootstrap.
    ],
  }),
  component: Index,
});

const gameLinks = { pmu: "/pmu", loto: "/loto-balsa", foot: "/pari-foot" } as const;

function useCountdown(target: Date) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  // Client-only : rien tant que l'horloge n'est pas montée côté navigateur,
  // et rien non plus pour une cible invalide (évite tout flash SSR/hydration).
  if (now === null) return null;
  if (!target || Number.isNaN(target.getTime()) || target.getTime() <= 0) return null;
  return diffParts(target, new Date(now));
}

/**
 * Recompute the "stage" (openAt / closesIn / drawIn) client-side to avoid
 * SSR hydration mismatch: the server may render one stage and the client
 * another because minutes pass between renders.
 */
function useLiveStage(openHour: number, closeHour: number, drawHour: number, drawMinute = 0, weekly?: WeeklyGameSchedule) {
  const [stage, setStage] = useState<ReturnType<typeof nextDailyEvent> | null>(null);
  useEffect(() => {
    const compute = () =>
      setStage(weekly?.length === 7 ? nextWeeklyEvent(weekly) : nextDailyEvent(openHour, closeHour, drawHour, new Date(), drawMinute));
    compute();
    const id = setInterval(compute, 1000);
    return () => clearInterval(id);
  }, [openHour, closeHour, drawHour, drawMinute, weekly]);
  return stage;
}

function Index() {
  const { authed, authChecked } = useAuth();

  // Keep the protected route out of SSR and the first client render until the
  // session check completes. The content lives in a child component so its
  // hooks are never conditionally skipped when authentication resolves.
  if (!authChecked || !authed) {
    return null;
  }

  return <HomeContent />;
}

function HomeContent() {
  const { t, lang } = useI18n();
  const [schedules, setSchedules] = useState<
    Partial<
      Record<
        "pmu" | "loto",
        {
          open_hour: number;
          open_minute?: number;
          close_hour: number;
          close_minute?: number;
          draw_hour: number;
          draw_minute: number;
          enabled: boolean;
          day_schedules?: WeeklyGameSchedule;
          daily_stats_date: string;
          today_winners_count: number | null;
          today_paid_fcfa: number | null;
        }
      >
    >
  >({});
  useEffect(() => {
    let cancelled = false;
    const loadSchedules = async () => {
      try {
        const { data, error } = await supabase
          .from("game_schedules")
          .select("game_id,open_hour,close_hour,draw_hour,draw_minute,enabled,day_schedules,daily_stats_date,today_winners_count,today_paid_fcfa")
          .in("game_id", ["pmu", "loto"]);
        if (error) throw error;
        if (cancelled) return;
        const next: typeof schedules = {};
        for (const row of data ?? [])
          if (row.game_id === "pmu" || row.game_id === "loto") next[row.game_id] = row as unknown as NonNullable<typeof next["pmu"]>;
        setSchedules(next);
      } catch (error) {
        console.error("[home] schedule load failed", error);
        if (!cancelled) setSchedules({});
      }
    };
    void loadSchedules();
    const channel = supabase
      .channel("home-game-schedules")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "game_schedules" }, () => void loadSchedules())
      .subscribe();
    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, []);
  const pmuRow = schedules.pmu;
  const lotoRow = schedules.loto;
  // Home cards must show today's weekday schedule, not the legacy top-level Monday values.
  const pmuSchedule = pmuRow
    ? { ...pmuRow, ...(pmuRow.day_schedules?.length === 7 ? scheduleForNigerDay(pmuRow.day_schedules) ?? {} : {}) }
    : undefined;
  const lotoSchedule = lotoRow
    ? { ...lotoRow, ...(lotoRow.day_schedules?.length === 7 ? scheduleForNigerDay(lotoRow.day_schedules) ?? {} : {}) }
    : undefined;
  const pmuEvtRaw = useLiveStage(
    pmuSchedule?.open_hour ?? 0,
    pmuSchedule?.close_hour ?? 0,
    pmuSchedule?.draw_hour ?? 0,
    pmuSchedule?.draw_minute ?? 0,
    pmuSchedule?.day_schedules,
  );
  const pmuEvt = pmuSchedule ? pmuEvtRaw : null;
  const [lastPmu, setLastPmu] = useState<{ date: string; horses: number[] } | null>(null);
  const [lastLoto, setLastLoto] = useState<{ date: string; numbers: number[] } | null>(null);
  const [footHighlights, setFootHighlights] = useState<
    Array<{
      id: string;
      league: string;
      kickoffAt: string;
      home: string;
      away: string;
      odds: { home: number; draw: number; away: number };
    }>
  >([]);
  useEffect(() => {
    let cancelled = false;
    const loadResults = async () => {
      try {
        const [{ data: pmuRows }, { data: lotoRows }] = await Promise.all([
          supabase
            .from("draw_results")
            .select("draw_date,result")
            .eq("game_id", "pmu")
            .eq("status", "published")
            .order("draw_date", { ascending: false })
            .limit(1),
          supabase
            .from("draw_results")
            .select("draw_date,result")
            .eq("game_id", "loto")
            .eq("status", "published")
            .order("draw_date", { ascending: false })
            .limit(1),
        ]);
        if (cancelled) return;
        const pmu = pmuRows?.[0];
        const loto = lotoRows?.[0];
        const pr = pmu?.result as Record<string, unknown> | null | undefined;
        const lr = loto?.result as Record<string, unknown> | null | undefined;
        setLastPmu(
          pmu && Array.isArray(pr?.horses)
            ? {
                date: pmu.draw_date,
                horses: pr.horses.filter((n): n is number => typeof n === "number"),
              }
            : null,
        );
        setLastLoto(
          loto && Array.isArray(lr?.numbers)
            ? {
                date: loto.draw_date,
                numbers: lr.numbers.filter((n): n is number => typeof n === "number"),
              }
            : null,
        );
      } catch (error) {
        console.error("[home] results load failed", error);
      }
    };
    void loadResults();
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const loadFootHighlights = async () => {
      try {
        const now = new Date().toISOString();
        const { data } = await supabase
          .from("foot_fixtures")
          .select("id,league_name,kickoff_at,home_team,away_team,odds_home,odds_draw,odds_away")
          .eq("status", "scheduled")
          .gte("kickoff_at", now)
          .order("kickoff_at", { ascending: true })
          .limit(100);
        if (cancelled) return;

        const rows = (data ?? [])
          .filter(
            (m) =>
              m.odds_home != null &&
              m.odds_draw != null &&
              m.odds_away != null &&
              Number(m.odds_home) > 0 &&
              Number(m.odds_draw) > 0 &&
              Number(m.odds_away) > 0,
          )
          .map((m) => ({
            id: m.id,
            league: m.league_name,
            kickoffAt: m.kickoff_at,
            home: m.home_team,
            away: m.away_team,
            odds: {
              home: Number(m.odds_home),
              draw: Number(m.odds_draw),
              away: Number(m.odds_away),
            },
          }));

        const majorCompetition = (league: string) =>
          /champions|ligue des champions|premier league|la liga|laliga|serie a|bundesliga|ligue 1|europa|conference league|coupe du monde|world cup|can|afcon/i.test(
            league,
          );

        const score = (m: (typeof rows)[number]) => {
          const maxOdd = Math.max(m.odds.home, m.odds.draw, m.odds.away);
          return (majorCompetition(m.league) ? 100 : 0) + maxOdd + (m.league ? 1 : 0);
        };

        setFootHighlights([...rows].sort((a, b) => score(b) - score(a)).slice(0, 3));
      } catch (error) {
        console.error("[home] football highlights load failed", error);
      }
    };

    void loadFootHighlights();
    return () => {
      cancelled = true;
    };
  }, []);

  const lotoEvtRaw = useLiveStage(
    lotoSchedule?.open_hour ?? 0,
    lotoSchedule?.close_hour ?? 0,
    lotoSchedule?.draw_hour ?? 0,
    lotoSchedule?.draw_minute ?? 0,
    lotoSchedule?.day_schedules,
  );
  const lotoEvt = lotoSchedule ? lotoEvtRaw : null;
  const pmuCd = useCountdown(pmuEvt?.target ?? new Date(0));
  const lotoCd = useCountdown(lotoEvt?.target ?? new Date(0));
  const lotoDrawName = drawNameForDate();

  const todayLabel = nigerDateLabel();
  const todayDate = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Niamey" });
  const pmuDailyStats =
    pmuSchedule?.daily_stats_date === todayDate
      ? { winners: pmuSchedule.today_winners_count, paid: pmuSchedule.today_paid_fcfa }
      : { winners: null, paid: null };
  const lotoDailyStats =
    lotoSchedule?.daily_stats_date === todayDate
      ? { winners: lotoSchedule.today_winners_count, paid: lotoSchedule.today_paid_fcfa }
      : { winners: null, paid: null };
  const todayWinnersCount = lotoDailyStats.winners;
  const todayPaid = lotoDailyStats.paid;

  return (
    <div>
      {/* Hero */}
      <section className="home-hero relative overflow-hidden text-white">
        <picture className="home-hero-photo pointer-events-none" aria-hidden="true">
          <source media="(max-width: 639px)" srcSet={heroBackgroundMobile.url} />
          <img
            src={heroBackground.url}
            alt=""
            width={1280}
            height={853}
            fetchPriority="high"
            decoding="async"
          />
        </picture>
        <div className="home-hero-scrim pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto max-w-6xl px-4 py-10 sm:py-14">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-widest backdrop-blur">
              🇳🇪 {t("tagline")}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/15 px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-primary">
              <Radio className="h-3 w-3 animate-pulse" /> {t("liveNow")}
            </span>
          </div>

          <h1 className="mt-4 font-display text-4xl sm:text-6xl font-extrabold leading-[1.05]">
            {t("home.heroLead")}{" "}
            <span className="bg-gradient-to-r from-[oklch(0.82_0.20_150)] to-[oklch(0.86_0.16_88)] bg-clip-text text-transparent">
              {t("home.heroAccent")}
            </span>
          </h1>
          <p className="mt-4 max-w-xl text-base sm:text-lg text-white/75">
            {t("home.heroDescription")}
          </p>

          {/* Jackpot principal — PMU */}
          <div className="mt-6 grid gap-3 lg:grid-cols-3 items-stretch">
            <div className="group relative overflow-hidden rounded-3xl border border-teal-400/30 bg-gradient-to-br from-teal-400/10 via-white/[0.03] to-transparent p-5 backdrop-blur transition-all duration-300 hover:-translate-y-0.5 hover:border-teal-300/50 hover:shadow-[0_12px_40px_-18px_rgba(45,212,191,0.45)]">
              <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-teal-400/10 blur-3xl transition-opacity duration-300 group-hover:bg-teal-300/15" aria-hidden />
              <div className="pointer-events-none absolute -bottom-20 -left-10 h-32 w-32 rounded-full bg-primary/10 blur-3xl" aria-hidden />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-teal-300">
                  <Trophy className="h-3.5 w-3.5" />
                  {t("jackpot")} — {t("dailyQuinte")}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-400/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-teal-200">
                  <CalendarDays className="h-3 w-3" /> {todayLabel}
                </span>
              </div>
              <div className="mt-2 font-display text-4xl sm:text-5xl font-extrabold tabular-nums text-white">
                — <span className="text-lg font-semibold text-white/70">{t("fcfa")}</span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-white/60">
                    <Users className="h-3 w-3" /> {t("todayWinners")}
                  </div>
                  <div className="mt-0.5 font-display text-2xl font-extrabold tabular-nums text-teal-200">
                    {pmuDailyStats.winners ?? "—"}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-white/60">
                    <Trophy className="h-3 w-3" /> {t("totalPaidToday")}
                  </div>
                  <div className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-teal-200">
                    {pmuDailyStats.paid === null ? "—" : formatFcfa(pmuDailyStats.paid)}{" "}
                    <span className="text-[10px] font-semibold text-white/70">{t("fcfa")}</span>
                  </div>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
                {[
                  { l: t("closeAt"), v: pmuSchedule ? formatHour(pmuSchedule.close_hour, pmuSchedule.close_minute ?? 0) : "—" },
                  {
                    l: t("drawAt"),
                    v: pmuSchedule
                      ? formatHour(pmuSchedule.draw_hour, pmuSchedule.draw_minute)
                      : "—",
                  },
                  { l: t("openAt"), v: pmuSchedule ? formatHour(pmuSchedule.open_hour, pmuSchedule.open_minute ?? 0) : "—" },
                ].map((b, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-center"
                  >
                    <div className="text-[9px] uppercase tracking-widest text-white/55">{b.l}</div>
                    <div className="font-display text-sm font-bold tabular-nums text-white">
                      {b.v}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                <div className="text-[10px] font-bold uppercase tracking-widest text-white/60 min-h-4">
                  {pmuEvt
                    ? pmuEvt.stage === "openAt"
                      ? `${t("openAt")} ${pmuSchedule ? formatHour(pmuSchedule.open_hour, pmuSchedule.open_minute ?? 0) : "—"}`
                      : t(pmuEvt.stage)
                    : "\u00A0"}
                </div>
                {pmuEvt && pmuCd ? (
                  <div className="mt-1.5 grid grid-cols-4 gap-1.5 tabular-nums">
                    {[
                      { v: pmuCd.d, l: t("days") },
                      { v: pmuCd.h, l: t("hours") },
                      { v: pmuCd.m, l: t("minutes") },
                      { v: pmuCd.s, l: t("seconds") },
                    ].map((b, i) => (
                      <div key={i} className="rounded-lg bg-white/5 px-1 py-1.5 text-center">
                        <div className="font-display text-xl font-extrabold text-white">
                          {String(b.v).padStart(2, "0")}
                        </div>
                        <div className="text-[9px] uppercase tracking-widest text-white/60">
                          {b.l}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-1.5 h-[52px] animate-pulse rounded-lg bg-white/5" />
                )}
              </div>

              <Link
                to="/pmu"
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-gold-gradient px-5 py-2.5 font-bold text-[var(--gold-foreground)] shadow-gold transition hover:brightness-110"
              >
                {t("playNow")} <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            {/* Loto Balsa — secondary card (quotidien, sans jackpot affiché) */}
            <div className="group relative overflow-hidden rounded-3xl border border-teal-400/30 bg-gradient-to-br from-teal-400/10 via-white/[0.03] to-transparent p-5 backdrop-blur transition-all duration-300 hover:-translate-y-0.5 hover:border-teal-300/50 hover:shadow-[0_12px_40px_-18px_rgba(45,212,191,0.45)]">
              <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-teal-400/10 blur-3xl transition-opacity duration-300 group-hover:bg-teal-300/15" aria-hidden />
              <div className="pointer-events-none absolute -bottom-20 -left-10 h-32 w-32 rounded-full bg-teal-400/10 blur-3xl" aria-hidden />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-teal-300">
                  <Trophy className="h-3.5 w-3.5" />
                  {t("loto")}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-400/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-teal-200">
                  <Clock className="h-3 w-3" /> {t("today")} {todayLabel}
                </span>
              </div>

              {/* Nom du tirage du jour */}
              <div className="mt-1 font-display text-lg font-extrabold text-teal-200 leading-tight">
                {lotoDrawName}
              </div>

              {/* Bloc gagnants du jour à la place du jackpot */}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-white/60">
                    <Users className="h-3 w-3" /> {t("todayWinners")}
                  </div>
                  <div className="mt-0.5 font-display text-2xl font-extrabold tabular-nums text-teal-200">
                    {todayWinnersCount ?? "—"}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-white/60">
                    <Trophy className="h-3 w-3" /> {t("totalPaidToday")}
                  </div>
                  <div className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-teal-200">
                    {todayPaid === null ? "—" : formatFcfa(todayPaid)}{" "}
                    <span className="text-[10px] font-semibold text-white/70">{t("fcfa")}</span>
                  </div>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-1.5 text-[11px]">
                {[
                  { l: t("closeAt"), v: lotoSchedule ? formatHour(lotoSchedule.close_hour, lotoSchedule.close_minute ?? 0) : "—" },
                  {
                    l: t("drawAt"),
                    v: lotoSchedule
                      ? formatHour(lotoSchedule.draw_hour, lotoSchedule.draw_minute)
                      : "—",
                  },
                  { l: t("openAt"), v: lotoSchedule ? formatHour(lotoSchedule.open_hour, lotoSchedule.open_minute ?? 0) : "—" },
                ].map((b, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-center"
                  >
                    <div className="text-[9px] uppercase tracking-widest text-white/55">{b.l}</div>
                    <div className="font-display text-xs font-bold tabular-nums text-white">
                      {b.v}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-3 text-[10px] font-bold uppercase tracking-widest text-white/60 min-h-4">
                {lotoEvt
                  ? lotoEvt.stage === "openAt"
                    ? `${t("openAt")} ${lotoSchedule ? formatHour(lotoSchedule.open_hour, lotoSchedule.open_minute ?? 0) : "—"}`
                    : t(lotoEvt.stage)
                  : "\u00A0"}
              </div>
              {lotoEvt && lotoCd ? (
                <div className="mt-1 grid grid-cols-4 gap-1.5 tabular-nums">
                  {[
                    { v: lotoCd.d, l: t("days") },
                    { v: lotoCd.h, l: t("hours") },
                    { v: lotoCd.m, l: t("minutes") },
                    { v: lotoCd.s, l: t("seconds") },
                  ].map((b, i) => (
                    <div key={i} className="rounded-lg bg-white/5 px-1 py-1.5 text-center">
                      <div className="font-display text-base font-extrabold text-white">
                        {String(b.v).padStart(2, "0")}
                      </div>
                      <div className="text-[9px] uppercase tracking-widest text-white/60">
                        {b.l}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-1.5 h-[44px] animate-pulse rounded-lg bg-white/5" />
              )}
              <div className="mt-2 text-[11px] text-white/60">
                {t("home.statsDescription")}
              </div>
              <Link
                to="/loto-balsa"
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-gold-gradient px-5 py-2.5 font-bold text-[var(--gold-foreground)] shadow-gold transition hover:brightness-110"
              >
                {t("playNow")} <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          {/* Pari Foot — affiches importantes, classiques et meilleures cotes */}
          <div className="group relative overflow-hidden rounded-3xl border border-teal-400/30 bg-gradient-to-br from-teal-400/10 via-white/[0.03] to-transparent p-5 backdrop-blur transition-all duration-300 hover:-translate-y-0.5 hover:border-teal-300/50 hover:shadow-[0_12px_40px_-18px_rgba(45,212,191,0.45)]">
            <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-teal-400/10 blur-3xl transition-opacity duration-300 group-hover:bg-teal-300/15" aria-hidden />
            <div className="pointer-events-none absolute -bottom-20 -left-10 h-32 w-32 rounded-full bg-primary/10 blur-3xl" aria-hidden />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-teal-300">
                <Goal className="h-3.5 w-3.5" /> Pari Foot
              </span>
              <span className="rounded-full bg-teal-400/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-teal-200">
                {t("home.footComing")}
              </span>
            </div>

            <div className="mt-3">
              <div className="text-[10px] font-bold uppercase tracking-widest text-white/55">
                {t("home.footFeatured")}
              </div>
              {footHighlights.length > 0 ? (
                <div className="mt-2 space-y-2">
                  {footHighlights.map((m) => {
                    const maxOdd = Math.max(m.odds.home, m.odds.draw, m.odds.away);
                    return (
                      <div key={m.id} className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
                        <div className="flex items-center justify-between gap-2 text-[9px] text-white/55">
                          <span className="truncate">{m.league}</span>
                          <span className="shrink-0">
                            {new Date(m.kickoffAt).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR", {
                              day: "2-digit",
                              month: "2-digit",
                              timeZone: "Africa/Niamey",
                            })}{" "}
                            ·{" "}
                            {new Date(m.kickoffAt).toLocaleTimeString(lang === "en" ? "en-GB" : "fr-FR", {
                              hour: "2-digit",
                              minute: "2-digit",
                              hour12: false,
                              timeZone: "Africa/Niamey",
                            })}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] font-bold">
                          <span className="min-w-0 truncate">{m.home}</span>
                          <span className="text-white/40">–</span>
                          <span className="min-w-0 truncate text-right">{m.away}</span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[9px]">
                          <span className="text-white/50">{t("home.bestOdds")}</span>
                          <span className="font-bold tabular-nums text-teal-200">×{maxOdd.toFixed(2)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-4 text-center text-[10px] text-white/55">
                  {t("home.noMatches")}
                </div>
              )}
            </div>

            <Link
              to="/pari-foot"
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-gold-gradient px-5 py-2.5 font-bold text-[var(--gold-foreground)] shadow-gold transition hover:brightness-110"
            >
              {t("home.viewMatches")} <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          </div>

          <div className="mt-6 grid grid-cols-3 gap-2 max-w-xl">
            {[
              { icon: Zap, label: t("home.threeClicks") },
              { icon: Smartphone, label: t("home.mobileMoney") },
              { icon: ShieldCheck, label: t("home.secureQr") },
            ].map((b) => (
              <div
                key={b.label}
                className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 backdrop-blur"
              >
                <b.icon className="h-4 w-4 text-primary" />
                <div className="text-xs font-semibold text-white/85">{b.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-10">
        <Link
          to="/resultats"
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-border bg-card px-4 py-2.5 text-sm font-bold text-primary hover:border-primary/40"
        >
          {t("home.viewLatestResults")} <ArrowRight className="h-4 w-4" />
        </Link>
      </section>

      <p className="mx-auto max-w-6xl px-4 pb-10 text-center text-xs text-muted-foreground">
        {t("secured")}
      </p>
    </div>
  );
}
