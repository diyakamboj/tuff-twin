import type { ResearchPaper } from "@/lib/mockData";
import { cn } from "@/lib/utils";
import { BookOpen, ExternalLink, Sparkles, TrendingUp } from "lucide-react";
import { useState } from "react";

interface Props {
  interventionId: string;
  interventionLabel: string;
}

export function ResearchPanel({ interventionId, interventionLabel }: Props) {
  const papers: ResearchPaper[] = [];
  const [expanded, setExpanded] = useState<string | null>(papers[0]?.id ?? null);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border p-4">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-primary text-primary-foreground">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold text-foreground">Research Agent</div>
            <div className="text-xs text-muted-foreground">
              Evidence for <span className="font-medium text-foreground">{interventionLabel}</span>
            </div>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-accent/40 p-2.5 text-xs">
          <BookOpen className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="text-muted-foreground">
            <span className="font-semibold text-foreground">{papers.length} papers</span> retrieved
            and ranked by relevance to current simulation.
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        <div className="space-y-2">
          {papers.map((p) => (
            <PaperCard
              key={p.id}
              paper={p}
              expanded={expanded === p.id}
              onToggle={() => setExpanded(expanded === p.id ? null : p.id)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function PaperCard({
  paper,
  expanded,
  onToggle,
}: {
  paper: ResearchPaper;
  expanded: boolean;
  onToggle: () => void;
}) {
  const tagColor = {
    Supporting: "bg-success/15 text-success",
    Caution: "bg-warning/20 text-warning-foreground",
    Contextual: "bg-muted text-muted-foreground",
  }[paper.tag];

  return (
    <button
      onClick={onToggle}
      className={cn(
        "w-full rounded-xl border p-3 text-left transition-smooth",
        expanded
          ? "border-primary/40 bg-card shadow-soft"
          : "border-border bg-card hover:border-primary/30"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", tagColor)}>
          {paper.tag}
        </span>
        <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <TrendingUp className="h-3 w-3" />
          {Math.round(paper.relevance * 100)}% match
        </div>
      </div>
      <h4 className="mt-2 text-sm font-semibold leading-snug text-foreground">
        {paper.title}
      </h4>
      <div className="mt-1 text-xs text-muted-foreground">
        {paper.authors} · <span className="italic">{paper.journal}</span> · {paper.year}
      </div>

      {expanded && (
        <div className="mt-3 space-y-2 border-t border-border/60 pt-3 animate-fade-in">
          <p className="text-xs leading-relaxed text-muted-foreground">{paper.summary}</p>
          <div className="rounded-lg bg-accent/30 p-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-primary">
              Key finding
            </div>
            <p className="mt-1 text-xs leading-relaxed text-foreground">{paper.finding}</p>
          </div>
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{paper.citations.toLocaleString()} citations</span>
            <span className="inline-flex items-center gap-1 font-medium text-primary">
              View full text <ExternalLink className="h-3 w-3" />
            </span>
          </div>
        </div>
      )}
    </button>
  );
}
