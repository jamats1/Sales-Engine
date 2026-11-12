"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getTheme, setTheme } from "@/components/theme-switcher";
import { Sun, Moon, Monitor } from "lucide-react";
import { cn } from "@/lib/utils";

type Theme = "light" | "dark" | "system";

const OPTIONS = [
  { value: "light" as const, Icon: Sun, label: "Light" },
  { value: "dark" as const, Icon: Moon, label: "Dark" },
  { value: "system" as const, Icon: Monitor, label: "System" },
];

/** Settings-page copy of the Light/Dark/System control. Must stay a Client
 * Component — getTheme()/setTheme() touch localStorage and are not callable
 * during server rendering, which previously crashed this entire page. */
export function AppearanceCard() {
  const [current, setCurrent] = useState<Theme>("system");

  useEffect(() => {
    setCurrent(getTheme());
  }, []);

  return (
    <Card>
      <CardHeader className="border-b px-5 py-3">
        <CardTitle className="text-sm font-semibold">Appearance</CardTitle>
        <CardDescription>Applies across every page on this device</CardDescription>
      </CardHeader>
      <CardContent className="p-5">
        <div className="inline-flex gap-1.5">
          {OPTIONS.map(({ value, Icon, label }) => (
            <button
              key={value}
              type="button"
              title={label}
              aria-label={`${label} theme`}
              onClick={() => {
                setCurrent(value);
                setTheme(value);
              }}
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-md border transition-colors",
                current === value
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
