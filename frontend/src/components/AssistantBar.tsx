import { Send, Sparkles } from "lucide-react";
import { useState } from "react";

const suggestions = [
  "What if we add a GLP-1 agonist?",
  "Compare lifestyle vs medication only",
  "Show cardiovascular outcomes at 24 months",
];

interface Props {
  onSuggestion?: (s: string) => void;
}

export function AssistantBar({ onSuggestion }: Props) {
  const [value, setValue] = useState("");

  return (
    <div className="rounded-2xl border border-border bg-card p-3 shadow-soft">
      <div className="flex items-center gap-2 px-1 pb-2 text-xs text-muted-foreground">
        <Sparkles className="h-3.5 w-3.5 text-primary" />
        Ask the digital twin
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) {
            onSuggestion?.(value);
            setValue("");
          }
        }}
        className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 transition-smooth focus-within:border-primary/60 focus-within:shadow-glow"
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="e.g. What happens if we add semaglutide for 12 months?"
          className="flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        <button
          type="submit"
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-primary text-primary-foreground transition-smooth hover:opacity-90"
          aria-label="Send"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {suggestions.map((s) => (
          <button
            key={s}
            onClick={() => onSuggestion?.(s)}
            className="rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground transition-smooth hover:border-primary/40 hover:text-foreground"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
