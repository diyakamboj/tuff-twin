import { useEffect, useState } from "react";
import { ChevronDown, LogOut, Mail, Moon, Shield, ShieldCheck, Sun } from "lucide-react";
import { CURRENT_CLINICIAN } from "@/lib/mockData";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function useDarkMode() {
  const [dark, setDark] = useState(() => {
    if (typeof window === "undefined") return false;
    const stored = localStorage.getItem("helix-theme");
    if (stored) return stored === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(() => {
    document.documentElement.classList[dark ? "add" : "remove"]("dark");
    localStorage.setItem("helix-theme", dark ? "dark" : "light");
  }, [dark]);

  return [dark, setDark] as const;
}

export function UserMenu() {
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useDarkMode();
  const c = CURRENT_CLINICIAN;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center gap-2 rounded-full border border-border bg-card px-2 py-1 text-xs text-muted-foreground transition-smooth hover:border-primary/40">
          <span className="hidden sm:inline">{c.name}</span>
          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-primary text-xs font-semibold text-primary-foreground">
            {c.initials}
          </div>
          <ChevronDown className="h-3 w-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0">
        <div className="bg-gradient-hero p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-primary text-base font-semibold text-primary-foreground shadow-soft">
              {c.initials}
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-foreground">{c.name}</div>
              <div className="truncate text-[11px] text-muted-foreground">{c.title}</div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-1">
            {c.credentials.map((cr) => (
              <span
                key={cr}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-semibold text-foreground"
              >
                <ShieldCheck className="h-2.5 w-2.5 text-primary" />
                {cr}
              </span>
            ))}
          </div>
        </div>

        <DropdownMenuLabel className="px-4 pt-3 text-[10px] uppercase tracking-wider text-muted-foreground">
          Credentials
        </DropdownMenuLabel>
        <div className="space-y-2 px-4 pb-3 text-xs">
          <Row icon={<Shield className="h-3 w-3" />} label="NPI" value={c.npi} />
          <Row icon={<Mail className="h-3 w-3" />} label="Email" value={c.email} />
          <div>
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Affiliation</div>
            <div className="text-foreground">{c.affiliation}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Specialties</div>
            <div className="mt-1 flex flex-wrap gap-1">
              {c.specialties.map((s) => (
                <span key={s} className="rounded-full bg-accent/40 px-2 py-0.5 text-[10px] text-accent-foreground">
                  {s}
                </span>
              ))}
            </div>
          </div>
        </div>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          onClick={(e) => { e.preventDefault(); setDark((d) => !d); }}
          className="cursor-pointer text-xs"
        >
          {dark ? <Sun className="mr-2 h-3.5 w-3.5" /> : <Moon className="mr-2 h-3.5 w-3.5" />}
          {dark ? "Light mode" : "Dark mode"}
        </DropdownMenuItem>

        <DropdownMenuItem className="text-xs text-muted-foreground">
          <LogOut className="mr-2 h-3 w-3" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Row({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        {icon}
        {label}
      </span>
      <span className="truncate font-mono text-foreground">{value}</span>
    </div>
  );
}
