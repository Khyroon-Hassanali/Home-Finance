"use client";

import { useTheme } from "next-themes";
import { Check, Monitor, Moon, Palette, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { COLOR_SCHEMES } from "@/lib/theme/palettes";
import { useThemeCustomization } from "./theme-provider";

export function ThemeToggle() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const { colorScheme, setColorScheme, persistThemeMode } = useThemeCustomization();

  function selectMode(mode: "light" | "dark" | "system") {
    setTheme(mode);
    void persistThemeMode(mode);
  }

  return (
    <div className="flex items-center gap-0.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Change color scheme" title="Color scheme">
            <Palette className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-xs text-muted-foreground">Color Scheme</DropdownMenuLabel>
          <div className="grid grid-cols-2 gap-1 p-1">
            {COLOR_SCHEMES.map((scheme) => {
              const active = colorScheme === scheme.id;
              return (
                <button
                  key={scheme.id}
                  type="button"
                  onClick={() => setColorScheme(scheme.id)}
                  className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-secondary ${
                    active ? "bg-accent text-accent-foreground font-medium" : "text-foreground"
                  }`}
                >
                  <span
                    className="h-3.5 w-3.5 rounded-full shrink-0 border border-black/10 flex items-center justify-center"
                    style={{
                      backgroundColor: resolvedTheme === "dark" ? scheme.darkSwatch : scheme.lightSwatch,
                    }}
                  >
                    {active ? <Check className="h-2.5 w-2.5 text-white" /> : null}
                  </span>
                  <span className="truncate">{scheme.name.split(" ")[0]}</span>
                </button>
              );
            })}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs text-muted-foreground">Display Mode</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => selectMode("light")} className="justify-between">
            <span className="flex items-center gap-2"><Sun className="h-3.5 w-3.5" /> Light</span>
            {theme === "light" ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => selectMode("dark")} className="justify-between">
            <span className="flex items-center gap-2"><Moon className="h-3.5 w-3.5" /> Dark</span>
            {theme === "dark" ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => selectMode("system")} className="justify-between">
            <span className="flex items-center gap-2"><Monitor className="h-3.5 w-3.5" /> System</span>
            {theme === "system" ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        variant="ghost"
        size="icon"
        aria-label="Toggle light or dark mode"
        title="Toggle light/dark mode"
        onClick={() => selectMode(resolvedTheme === "dark" ? "light" : "dark")}
      >
        <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
        <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
      </Button>
    </div>
  );
}
