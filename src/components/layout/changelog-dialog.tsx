"use client";

import { History } from "lucide-react";
import { APP_VERSION, CHANGELOG_ENTRIES } from "@/lib/changelog";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ChangelogDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ChangelogDialog({ open, onOpenChange }: ChangelogDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-primary" />
            Changelog
            <Badge variant="outline" className="text-[11px] tabular-nums ml-1">
              Ver. {APP_VERSION}
            </Badge>
          </DialogTitle>
          <DialogDescription>
            Every release and update shipped to Vellum, newest first.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[65vh] overflow-y-auto pr-2 space-y-5 mt-1">
          {CHANGELOG_ENTRIES.map((entry, idx) => (
            <div
              key={entry.version}
              className="relative pl-5 border-l border-border pb-1 last:pb-0"
            >
              <span
                className={
                  idx === 0
                    ? "absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary ring-4 ring-background"
                    : "absolute -left-[4px] top-1.5 h-2 w-2 rounded-full bg-muted-foreground/50 ring-4 ring-background"
                }
              />

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  Ver. {entry.version}
                </span>
                {entry.badge ? (
                  <Badge
                    variant={entry.badge === "Latest" ? "default" : "secondary"}
                    className="text-[10px] px-1.5 py-0"
                  >
                    {entry.badge}
                  </Badge>
                ) : null}
                <span className="text-xs text-muted-foreground tabular-nums ml-auto">
                  {entry.date}
                </span>
              </div>

              <p className="text-sm font-medium text-foreground mt-1">{entry.title}</p>

              <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground list-disc pl-4 leading-relaxed">
                {entry.changes.map((change) => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
