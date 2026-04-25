import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  GitCompare,
  HelpCircle,
  Loader2,
  Notebook,
  Pause,
  Pill,
  Play,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  BookOpen,
  ExternalLink,
  TrendingUp,
  X,
} from "lucide-react";
import {
  interventions,
  simulate,
  simulateCombo,
  type SimulationPoint,
} from "@/lib/mockData";
import { METRICS, useAppStore } from "@/lib/store";
import { SimulationChart, type ChartSeries } from "@/components/SimulationChart";
import { MetricCard } from "@/components/MetricCard";
import { buildAssistantResponse, parseInterventions, whyChanged, type ChatMsg } from "@/lib/agent";
import {
  ResizablePanel,
  ResizablePanelGroup,
  ResizableHandle,
} from "@/components/ui/resizable";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Dashboard — Helix" },
      {
        name: "description",
        content: "TNBC digital twin: chat with the Twin and Research agents, stack interventions, and watch trajectories with linked evidence.",
      },
    ],
  }),
  component: Dashboard,
});

const DURATION_OPTIONS = [6, 12, 18, 24] as const;

function Dashboard() {
  const {
    patient,
    stack,
    setStack,
    toggleStack,
    activeMetric,
    setActiveMetric,
    runScenario,
    scenarios,
    addFinding,
    months,
    setMonths,
  } = useAppStore();

  const [messages, setMessages] = useState<ChatMsg[]>(() => seedMessages(patient.name, patient.stage));
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState<null | "twin" | "research">(null);
  const chatScroll = useRef<HTMLDivElement>(null);

  const [tab, setTab] = useState<"sim" | "research" | "notebook">("sim");
  // month = scrubber position; months = selected simulation duration (from store)
  const [month, setMonth] = useState(months);
  const [playing, setPlaying] = useState(false);
  const rafRef = useRef<number | null>(null);
  const [whyOpen, setWhyOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);

  // When duration changes, move scrubber to the new end so cards show meaningful values
  useEffect(() => {
    setMonth(months);
  }, [months]);

  // Clamp scrubber if duration shrinks
  const clampedMonth = Math.min(month, months);

  const baseline = useMemo<SimulationPoint[]>(() => simulate(patient, "baseline", months), [patient, months]);
  const combo = useMemo<SimulationPoint[]>(() => simulateCombo(patient, stack, months), [patient, stack, months]);

  const stackLabel =
    stack.map((id) => interventions.find((i) => i.id === id)?.label ?? id).join(" + ") ||
    "Standard of Care";

  const series: ChartSeries[] = useMemo(() => {
    const arr: ChartSeries[] = [
      { id: "baseline", label: "Standard of Care", data: baseline, color: "var(--chart-baseline)", dashed: true },
      { id: "combo", label: stackLabel, data: combo, color: "var(--chart-intervention)" },
    ];
    if (compareOpen) {
      const others = scenarios
        .filter((s) => s.patientId === patient.id)
        .slice(0, 3)
        .map((s, i) => ({
          id: s.id,
          label: s.interventionIds.map((id) => interventions.find((iv) => iv.id === id)?.label ?? id).join(" + "),
          data: s.data,
          color: i === 0 ? "var(--chart-alternate)" : i === 1 ? "oklch(0.6 0.15 320)" : "oklch(0.65 0.14 140)",
        }));
      arr.push(...others);
    }
    return arr;
  }, [baseline, combo, stackLabel, compareOpen, scenarios, patient.id]);

  const activeMetricDef = METRICS.find((m) => m.key === activeMetric) ?? METRICS[0];
  const currentB = baseline[clampedMonth];
  const currentC = combo[clampedMonth];

  // Playback — plays up to months
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const tick = (now: number) => {
      if (now - last > 180) {
        last = now;
        setMonth((m) => {
          if (m >= months) {
            setPlaying(false);
            return months;
          }
          return m + 1;
        });
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [playing, months]);

  useEffect(() => {
    chatScroll.current?.scrollTo({ top: chatScroll.current.scrollHeight, behavior: "smooth" });
  }, [messages, thinking]);

  // Reset messages when patient changes; show end-of-simulation values immediately
  useEffect(() => {
    setMessages(seedMessages(patient.name, patient.stage));
    setMonth(months);
  }, [patient.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(text: string) {
    if (!text.trim() || thinking) return;
    const userMsg: ChatMsg = { id: `u_${Date.now()}`, role: "user", createdAt: Date.now(), text };
    setMessages((m) => [...m, userMsg]);
    setInput("");

    const parsed = parseInterventions(text);
    const nextStack = parsed.length ? parsed : stack;
    if (parsed.length) setStack(parsed);

    setThinking("twin");
    await new Promise((r) => setTimeout(r, 600));
    const built = await buildAssistantResponse(patient, nextStack, text, months);
    const assistantId = `a_${Date.now()}`;
    setMessages((m) => [...m, { id: assistantId, role: "assistant", createdAt: Date.now(), twin: built.twin, suggestions: built.suggestions }]);

    setThinking("research");
    await new Promise((r) => setTimeout(r, 700));
    setMessages((m) => m.map((msg) => msg.id === assistantId ? { ...msg, research: built.research } : msg));
    setThinking(null);
  }

  async function runAndSave() {
    const s = await runScenario(stack);
    setMessages((m) => [
      ...m,
      {
        id: `run_${s.id}`,
        role: "assistant",
        createdAt: Date.now(),
        twin: {
          summary: `Scenario saved to Notebook. Compare it on the chart using the Compare button.`,
          reasoning: [`Scenario ID ${s.id.slice(-6)} stored with ${months}-month TNBC trajectory.`, `Auto-finding extracted to your Notebook.`],
          deltas: { ca153: "—", tumorBurden: "—", dfs: "—" },
          interventionIds: s.interventionIds,
        },
      },
    ]);
  }

  return (
    <div className="h-[calc(100vh-110px)]">
      <ResizablePanelGroup orientation="horizontal" className="rounded-2xl border border-border bg-card shadow-soft">
        {/* LEFT — chat */}
        <ResizablePanel defaultSize={42} minSize={30}>
          <div className="flex h-full flex-col">
            {/* Patient header */}
            <div className="border-b border-border bg-gradient-hero px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-primary text-sm font-semibold text-primary-foreground shadow-soft">
                  {patient.avatar}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold">
                    {patient.name}, {patient.age}
                    <span className="text-muted-foreground"> · {patient.condition}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {patient.brca1Mutation && (
                      <span className="rounded-full bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">BRCA1+</span>
                    )}
                    {patient.brca2Mutation && (
                      <span className="rounded-full bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">BRCA2+</span>
                    )}
                    {patient.pdl1Cps !== undefined && (
                      <span className={cn(
                        "rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                        patient.pdl1Cps >= 10 ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"
                      )}>
                        PD-L1 CPS {patient.pdl1Cps}
                      </span>
                    )}
                    <span className="rounded-full bg-card/80 px-1.5 py-0.5 text-[10px] text-muted-foreground">Ki-67 {patient.ki67Percent}%</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Active stack + all interventions */}
            <div className="border-b border-border px-4 py-2">
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                <Activity className="h-3 w-3" />
                Active stack
              </div>
              {stack.length === 0 && (
                <p className="mt-1 text-[11px] text-muted-foreground">No intervention stacked. Toggle below to add.</p>
              )}
              {stack.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {stack.map((id) => {
                    const i = interventions.find((iv) => iv.id === id);
                    if (!i) return null;
                    return (
                      <span key={id} className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-accent/40 px-2 py-0.5 text-[11px] font-medium">
                        <Pill className="h-3 w-3 text-primary" />
                        {i.label}
                        <button onClick={() => toggleStack(id)} className="ml-0.5 rounded-full p-0.5 text-muted-foreground hover:text-destructive">
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    );
                  })}
                  <button
                    onClick={runAndSave}
                    className="ml-auto inline-flex items-center gap-1 rounded-full bg-gradient-primary px-2.5 py-0.5 text-[11px] font-semibold text-primary-foreground shadow-soft transition-smooth hover:opacity-90"
                  >
                    <Plus className="h-3 w-3" /> Save run
                  </button>
                </div>
              )}
              {/* All 5 interventions as toggleable chips */}
              <div className="mt-2 flex flex-wrap gap-1">
                {interventions.map((i) => {
                  const active = stack.includes(i.id);
                  return (
                    <button
                      key={i.id}
                      onClick={() => toggleStack(i.id)}
                      title={i.description}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-smooth",
                        active
                          ? "border-primary/60 bg-accent/50 text-foreground"
                          : "border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground"
                      )}
                    >
                      <Pill className={cn("h-2.5 w-2.5", active ? "text-primary" : "text-muted-foreground")} />
                      {i.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Messages */}
            <div ref={chatScroll} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="flex justify-end">
                    <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-gradient-primary px-3.5 py-2 text-sm text-primary-foreground shadow-soft">
                      {m.text}
                    </div>
                  </div>
                ) : (
                  <AssistantBubble key={m.id} msg={m} onSuggest={(id) => toggleStack(id)} />
                )
              )}
              {thinking && (
                <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {thinking === "twin" ? "Twin agent simulating…" : "Research agent retrieving evidence…"}
                </div>
              )}
            </div>

            {/* Composer */}
            <div className="border-t border-border bg-card p-3">
              <form
                onSubmit={(e) => { e.preventDefault(); send(input); }}
                className="flex items-center gap-2 rounded-2xl border border-border bg-background px-3 py-2 transition-smooth focus-within:border-primary/60 focus-within:shadow-glow"
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask the Twin: e.g. 'What if we add pembrolizumab?'"
                  className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
                <button
                  type="submit"
                  disabled={!input.trim() || !!thinking}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-primary text-primary-foreground transition-smooth hover:opacity-90 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
              <div className="mt-2 flex flex-wrap gap-1">
                {[
                  "Add pembrolizumab + chemo",
                  "What if BRCA1+ and PARP inhibitor?",
                  "Compare sacituzumab vs AC-T",
                ].map((s) => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    className="rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-muted-foreground transition-smooth hover:border-primary/40 hover:text-foreground"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        {/* RIGHT — tabs */}
        <ResizablePanel defaultSize={58} minSize={35}>
          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="flex h-full flex-col">
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <TabsList className="bg-transparent p-0">
                <TabsTrigger value="sim" className="gap-1.5">
                  <Activity className="h-3.5 w-3.5" /> Simulation
                </TabsTrigger>
                <TabsTrigger value="research" className="gap-1.5">
                  <BookOpen className="h-3.5 w-3.5" /> Research
                </TabsTrigger>
                <TabsTrigger value="notebook" className="gap-1.5">
                  <Notebook className="h-3.5 w-3.5" /> Notebook
                </TabsTrigger>
              </TabsList>
              {tab === "sim" && (
                <div className="flex items-center gap-1.5">
                  {/* Duration selector — only sets simulation duration, does NOT move scrubber */}
                  <div className="flex rounded-lg border border-border overflow-hidden">
                    {DURATION_OPTIONS.map((d) => (
                      <button
                        key={d}
                        onClick={() => setMonths(d)}
                        className={cn(
                          "px-2 py-1 text-[11px] font-medium transition-smooth",
                          months === d
                            ? "bg-primary text-primary-foreground"
                            : "bg-card text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {d}mo
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => setCompareOpen((v) => !v)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-smooth",
                      compareOpen ? "border-primary/60 bg-accent/40 text-foreground" : "border-border bg-card text-muted-foreground hover:border-primary/30"
                    )}
                  >
                    <GitCompare className="h-3.5 w-3.5" /> Compare
                  </button>
                  <button
                    onClick={() => setMonth(0)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card hover:border-primary/40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      if (clampedMonth >= months) setMonth(0);
                      setPlaying((p) => !p);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-primary px-3 text-xs font-semibold text-primary-foreground shadow-soft hover:opacity-90"
                  >
                    {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    {playing ? "Pause" : "Play"}
                  </button>
                </div>
              )}
            </div>

            <TabsContent value="sim" className="m-0 flex-1 overflow-y-auto p-4">
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2">
                  {METRICS.map((m) => (
                    <MetricCard
                      key={m.key}
                      label={m.label}
                      unit={m.unit}
                      baseline={(currentB?.[m.key] as number) ?? 0}
                      intervention={(currentC?.[m.key] as number) ?? 0}
                      betterDirection={m.betterDirection}
                      active={activeMetric === m.key}
                      onClick={() => setActiveMetric(m.key)}
                    />
                  ))}
                </div>

                <div className="rounded-2xl border border-border bg-card p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold">{activeMetricDef.label} trajectory</div>
                      <div className="text-[11px] text-muted-foreground">
                        {stackLabel} vs Standard of Care · month {clampedMonth}/{months}
                      </div>
                    </div>
                    <button
                      onClick={() => setWhyOpen((v) => !v)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-card px-2 text-[11px] font-medium text-foreground hover:border-primary/40"
                    >
                      <HelpCircle className="h-3 w-3 text-primary" />
                      Why did this change?
                    </button>
                  </div>

                  <SimulationChart metric={activeMetricDef} series={series} currentMonth={clampedMonth} height={260} />

                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Month 0</span>
                      <span className="font-semibold tabular-nums text-foreground">{clampedMonth}/{months}</span>
                      <span>Month {months}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={months}
                      value={clampedMonth}
                      onChange={(e) => setMonth(parseInt(e.target.value))}
                      className="mt-1 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted accent-[var(--primary)]"
                    />
                  </div>

                  {whyOpen && currentB && currentC && (
                    <WhyChangedPanel
                      metric={activeMetric}
                      base={currentB}
                      comp={currentC}
                      stack={stack}
                      onClose={() => setWhyOpen(false)}
                      onSave={(title, body) =>
                        addFinding({
                          patientId: patient.id,
                          patientName: patient.name,
                          title,
                          body,
                          labels: ["why", activeMetric, ...stack],
                          kind: "auto",
                        })
                      }
                    />
                  )}
                </div>
              </div>
            </TabsContent>

            <TabsContent value="research" className="m-0 flex-1 overflow-y-auto p-4">
              <ResearchPanel stack={stack} patient={patient} />
            </TabsContent>

            <TabsContent value="notebook" className="m-0 flex-1 overflow-y-auto p-4">
              <NotebookTab />
            </TabsContent>
          </Tabs>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

function seedMessages(name: string, stage: string): ChatMsg[] {
  return [
    {
      id: "seed",
      role: "assistant",
      createdAt: Date.now(),
      twin: {
        summary: `Digital twin loaded for ${name} (Stage ${stage} TNBC). Toggle interventions in the left panel or describe a scenario in chat. I'll project biomarker trajectories using published TNBC trial data.`,
        reasoning: [
          "Twin uses TNBC-specific patient priors: stage, BRCA status, PD-L1 CPS, Ki-67, and CA 15-3 baseline.",
          "Intervention effects are anchored to KEYNOTE-522, OlympiAD, ASCENT, and CREATE-X trial data.",
        ],
        deltas: { ca153: "—", tumorBurden: "—", dfs: "—" },
        interventionIds: [],
      },
      suggestions: [
        { id: "pembrolizumab_chemo", label: "Pembrolizumab + Chemo", reason: "KEYNOTE-522 first-line regimen" },
        { id: "parp_inhibitor", label: "PARP Inhibitor", reason: "if BRCA1/2 mutated" },
        { id: "sacituzumab", label: "Sacituzumab Govitecan", reason: "Trop-2 directed ADC" },
      ],
    },
  ];
}

function AssistantBubble({ msg, onSuggest }: { msg: ChatMsg; onSuggest: (id: string) => void }) {
  const [reasoningOpen, setReasoningOpen] = useState(false);
  return (
    <div className="flex gap-2">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-primary text-primary-foreground">
        <Sparkles className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        {msg.twin && (
          <div className="rounded-2xl rounded-tl-sm border border-border bg-background/80 p-3">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
              <Activity className="h-3 w-3" /> Twin agent
            </div>
            <p className="text-sm leading-relaxed text-foreground">{msg.twin.summary}</p>
            {msg.twin.deltas.ca153 !== "—" && (
              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                <DeltaPill label="CA 15-3" value={msg.twin.deltas.ca153 + " U/mL"} />
                <DeltaPill label="Tumor Burden" value={msg.twin.deltas.tumorBurden} />
                <DeltaPill label="DFS" value={msg.twin.deltas.dfs + "%"} />
              </div>
            )}
            {msg.twin.reasoning.length > 0 && (
              <button
                onClick={() => setReasoningOpen((v) => !v)}
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
              >
                {reasoningOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                Reasoning
              </button>
            )}
            {reasoningOpen && (
              <ul className="mt-2 space-y-1.5 border-t border-border/60 pt-2">
                {msg.twin.reasoning.map((b, i) => (
                  <li key={i} className="flex gap-2 text-[12px] leading-relaxed text-muted-foreground">
                    <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-primary" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {msg.research && (
          <div className="rounded-2xl border border-border bg-card p-3 animate-fade-in">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-warning-foreground">
              <BookOpen className="h-3 w-3" /> Research agent
            </div>
            {msg.research.synthesis && (
              <div className="mb-2 rounded-lg border border-primary/20 bg-accent/20 p-2">
                <p className="text-xs leading-relaxed text-foreground">{msg.research.synthesis}</p>
              </div>
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">{msg.research.summary}</p>
            {msg.research.papers.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {msg.research.papers.slice(0, 3).map((p) => (
                  <li key={p.id} className="flex items-start gap-2 rounded-lg bg-muted/30 p-2 text-[11px] leading-snug">
                    <TrendingUp className="mt-0.5 h-3 w-3 shrink-0 text-primary" />
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground">{p.title}</div>
                      <div className="text-muted-foreground">
                        {p.authors} · {p.journal} {p.year}
                        {p.url && (
                          <a href={p.url} target="_blank" rel="noopener noreferrer" className="ml-1 inline-flex items-center gap-0.5 text-primary hover:underline">
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {msg.suggestions && msg.suggestions.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {msg.suggestions.map((s) => (
              <button
                key={s.id}
                onClick={() => onSuggest(s.id)}
                className="group inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground transition-smooth hover:border-primary/40 hover:shadow-soft"
                title={s.reason}
              >
                <Pill className="h-3 w-3 text-primary" />
                + {s.label}
                <span className="text-muted-foreground">· {s.reason}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function DeltaPill({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-accent/40 px-2 py-0.5 text-[10px] font-medium text-accent-foreground">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold tabular-nums text-foreground">{value}</span>
    </span>
  );
}

function WhyChangedPanel({
  metric,
  base,
  comp,
  stack,
  onClose,
  onSave,
}: {
  metric: "ca153" | "tumorBurdenScore" | "dfsProbability";
  base: SimulationPoint;
  comp: SimulationPoint;
  stack: string[];
  onClose: () => void;
  onSave: (title: string, body: string) => void;
}) {
  const why = whyChanged(metric, base, comp, stack);
  const metricLabel = METRICS.find((m) => m.key === metric)?.label ?? metric;
  return (
    <div className="mt-3 rounded-xl border border-primary/30 bg-accent/20 p-3 animate-fade-in">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
          <HelpCircle className="h-3.5 w-3.5" /> Why {metricLabel} changed
        </div>
        <button onClick={onClose} className="rounded p-1 text-muted-foreground hover:text-foreground">
          <X className="h-3 w-3" />
        </button>
      </div>
      <div className="mt-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Biological mechanism</div>
        <p className="mt-0.5 text-xs leading-relaxed text-foreground">{why.biological}</p>
      </div>
      {why.evidence.length > 0 && (
        <div className="mt-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Supporting evidence</div>
          <ul className="mt-1 space-y-1">
            {why.evidence.map((e, i) => (
              <li key={i} className="flex gap-1.5 text-[11px] text-muted-foreground">
                <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-primary" />
                <span>{e}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-2 flex justify-end">
        <button
          onClick={() => onSave(`Why ${metricLabel} changed under ${stack.join(" + ") || "baseline"}`, why.biological)}
          className="text-[11px] font-medium text-primary hover:underline"
        >
          Save to notebook →
        </button>
      </div>
    </div>
  );
}

function ResearchPanel({ stack, patient }: { stack: string[]; patient: ReturnType<typeof useAppStore>["patient"] }) {
  const [messages, setMessages] = useState<{ id: string; role: "user" | "assistant"; text?: string; summary?: string; synthesis?: string; papers?: { id: string; title: string; authors: string; journal: string; year: number; relevance: number; url?: string }[]; }[]>(() => [{
    id: "m0",
    role: "assistant",
    summary: `Research agent ready. Ask about TNBC treatments, trial results, or biomarker evidence for ${patient.name}.`,
  }]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  async function ask(q: string) {
    if (!q.trim() || loading) return;
    setMessages((m) => [...m, { id: `u_${Date.now()}`, role: "user", text: q }]);
    setText("");
    setLoading(true);

    try {
      const { fetchResearchSearch } = await import("@/lib/api");
      const result = await fetchResearchSearch({ query: q, patient });
      if (result) {
        setMessages((m) => [...m, {
          id: `a_${Date.now()}`,
          role: "assistant",
          summary: result.summary,
          synthesis: result.synthesis,
          papers: result.papers.slice(0, 4).map((p) => ({
            id: p.id, title: p.title, authors: p.authors, journal: p.journal,
            year: p.year, relevance: p.relevance, url: p.url,
          })),
        }]);
      } else {
        setMessages((m) => [...m, { id: `a_${Date.now()}`, role: "assistant", summary: "Research search unavailable. Please check your API connection." }]);
      }
    } catch {
      setMessages((m) => [...m, { id: `a_${Date.now()}`, role: "assistant", summary: "Research search failed. Please try again." }]);
    }
    setLoading(false);
  }

  const suggestions = [
    "KEYNOTE-522 pembrolizumab neoadjuvant TNBC",
    `PARP inhibitor ${patient.brca1Mutation || patient.brca2Mutation ? "BRCA mutated" : "TNBC"} outcomes`,
    "Sacituzumab govitecan ASCENT metastatic",
    "CA 15-3 biomarker TNBC treatment response",
  ];

  return (
    <div className="flex h-full flex-col gap-3">
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto">
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="flex justify-end">
              <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-gradient-primary px-3.5 py-2 text-sm text-primary-foreground shadow-soft">
                {m.text}
              </div>
            </div>
          ) : (
            <div key={m.id} className="flex gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-primary text-primary-foreground">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                {m.synthesis && (
                  <div className="rounded-xl border border-primary/20 bg-accent/20 p-3">
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-primary">Evidence synthesis</div>
                    <p className="text-xs leading-relaxed text-foreground">{m.synthesis}</p>
                  </div>
                )}
                {m.summary && <div className="rounded-2xl rounded-tl-sm border border-border bg-background/80 p-3 text-sm text-foreground">{m.summary}</div>}
                {m.papers && m.papers.length > 0 && (
                  <div className="space-y-2">
                    {m.papers.map((p) => (
                      <article key={p.id} className="rounded-xl border border-border bg-card p-3">
                        <h4 className="text-sm font-semibold leading-snug">{p.title}</h4>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">{p.authors} · {p.journal} · {p.year}</div>
                        {p.url && (
                          <a href={p.url} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline">
                            Open paper <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        )}
        {loading && (
          <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Research agent retrieving…
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1">
        {suggestions.map((s) => (
          <button key={s} onClick={() => ask(s)} className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] text-muted-foreground transition-smooth hover:border-primary/40 hover:text-foreground">
            {s}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); ask(text); }}
        className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 transition-smooth focus-within:border-primary/60"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search TNBC literature…"
          className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        <button type="submit" disabled={!text.trim() || loading} className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-primary text-primary-foreground disabled:opacity-50">
          <Send className="h-3 w-3" />
        </button>
      </form>
    </div>
  );
}

function NotebookTab() {
  const { findings, removeFinding, generateSummary, scenarios } = useAppStore();
  const [generating, setGenerating] = useState(false);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-xs text-muted-foreground">{findings.length} entries · {scenarios.length} runs</div>
        <button
          onClick={async () => {
            setGenerating(true);
            await generateSummary();
            setGenerating(false);
          }}
          disabled={generating || scenarios.length === 0}
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-card px-2 text-[11px] font-medium hover:border-primary/40 disabled:opacity-50"
        >
          {generating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3 text-primary" />}
          Analyze experiments
        </button>
      </div>
      {findings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center text-xs text-muted-foreground">
          <AlertCircle className="mx-auto mb-2 h-5 w-5 opacity-40" />
          No findings yet. Save runs from chat to populate the notebook.
        </div>
      ) : (
        findings.slice(0, 8).map((f) => (
          <article key={f.id} className="group rounded-xl border border-border bg-card p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {f.kind} · {new Date(f.createdAt).toLocaleTimeString()}
              </div>
              <button onClick={() => removeFinding(f.id)} className="rounded p-1 text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100">
                <X className="h-3 w-3" />
              </button>
            </div>
            <div className="mt-1 text-sm font-semibold">{f.title}</div>
            <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{f.body}</p>
          </article>
        ))
      )}
    </div>
  );
}
