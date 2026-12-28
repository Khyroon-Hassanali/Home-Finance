"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, Home, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { FIAT_CURRENCY_CODES, CURRENCIES } from "@/lib/finance/money";

const schema = z.object({
  name: z.string().trim().min(2, "Enter your household name"),
  baseCurrency: z.string().min(2),
  budgetStartDay: z.coerce.number().int().min(1).max(28),
  expectedSalaryDay: z.coerce.number().int().min(1).max(31),
});

type Values = z.infer<typeof schema>;

export default function OnboardingPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      baseCurrency: "TZS",
      budgetStartDay: 1,
      expectedSalaryDay: 25,
    },
  });

  async function onSubmit(values: Values) {
    setError(null);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      await engine.createHousehold({
        name: values.name,
        baseCurrency: values.baseCurrency,
        budgetStartDay: values.budgetStartDay,
        expectedSalaryDay: values.expectedSalaryDay,
      });
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create household.");
    }
  }

  return (
    <Card className="shadow-md">
      <CardHeader className="space-y-2">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
          <Home className="h-5 w-5" />
        </div>
        <CardTitle className="text-xl">Set up your household</CardTitle>
        <CardDescription>
          Creates your isolated household workspace, Monthly Cash Pool, and first active budget
          period.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">Household name</Label>
            <Input id="name" placeholder="The Juma Household" {...form.register("name")} />
            {form.formState.errors.name ? (
              <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label>Base currency</Label>
            <Select
              value={form.watch("baseCurrency")}
              onValueChange={(val) => form.setValue("baseCurrency", val)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FIAT_CURRENCY_CODES.map((code) => (
                  <SelectItem key={code} value={code}>
                    {code} — {CURRENCIES[code]?.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="budgetStartDay">Budget start day</Label>
              <Input
                id="budgetStartDay"
                type="number"
                min={1}
                max={28}
                {...form.register("budgetStartDay")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expectedSalaryDay">Expected salary day</Label>
              <Input
                id="expectedSalaryDay"
                type="number"
                min={1}
                max={31}
                {...form.register("expectedSalaryDay")}
              />
            </div>
          </div>

          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Create household
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
