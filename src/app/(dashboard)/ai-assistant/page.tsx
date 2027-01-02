"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Download, Send, Sparkles, TrendingUp } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader, Skeleton } from "@/components/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTranslation } from "@/hooks/use-translation";
import { toCSV } from "@/lib/csv";

interface AiResult {
  intent: string;
  denied?: boolean;
  answer: string;
  metrics: { label: string; value: string }[];
  columns?: string[];
  rows?: (string | number)[][];
}

const SAMPLE_PROMPTS = [
  "ما هي أكثر المنتجات ربحاً هذا الشهر؟",
  "توقّع الطلب والمخزون لـ 30 و60 يوماً القادمة",
  "ما هي المنتجات التي يجب إعادة شرائها؟",
  "ما هي المنتجات الراكدة؟",
  "كم تبلغ الديون المستحقة عند العملاء؟",
  "ما هي الدفعات المنتهية أو القريبة من انتهاء الصلاحية؟",
  "ما هي الأقساط المتأخرة والمستحقة؟",
  "كم قيمة عروض الأسعار المفتوحة حالياً؟",
  "لخّص الوضع المالي والأرباح والمصاريف",
];

export default function AiAssistantPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [prompt, setPrompt] = useState("");
  const [activeResult, setActiveResult] = useState<AiResult | null>(null);

  const insightsQ = useQuery({
    queryKey: ["ai-insights"],
    queryFn: async () => {
      const res = await fetch("/api/ai/ask");
      if (!res.ok) throw new Error("Failed");
      return (await res.json()) as {
        insights: {
          deadStock: AiResult;
          reorder: AiResult;
          anomalies: AiResult;
          financial: AiResult;
        };
        history: { id: string; prompt: string; intent: string; responseSummary?: string | null; createdAt: string }[];
      };
    },
  });

  const askMutation = useMutation({
    mutationFn: async (q: string) => {
      const res = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: q }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed");
      return d.result as AiResult;
    },
    onSuccess: (res) => {
      setActiveResult(res);
      qc.invalidateQueries({ queryKey: ["ai-insights"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  function submitQuery(q: string) {
    const clean = q.trim();
    if (!clean) return;
    setPrompt(clean);
    askMutation.mutate(clean);
  }

  function exportResultCsv() {
    if (!activeResult?.columns || !activeResult.rows?.length) return;
    const objects = activeResult.rows.map((r) => {
      const obj: Record<string, unknown> = {};
      activeResult.columns!.forEach((col, i) => {
        obj[col] = r[i] ?? "";
      });
      return obj;
    });
    const csv = toCSV(objects);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `smart-erp-ai-${activeResult.intent}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const insights = insightsQ.data?.insights;

  return (
    <div className="space-y-6">
      <PageHeader title={t("ai.title")} description={t("ai.subtitle")} />

      {/* Natural Language Prompt Bar */}
      <Card className="border-primary/25 bg-gradient-to-br from-primary/5 via-background to-background">
        <CardContent className="space-y-3 pt-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitQuery(prompt);
            }}
            className="flex gap-2"
          >
            <Input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t("ai.placeholder")}
              className="flex-1"
            />
            <Button type="submit" disabled={askMutation.isPending || !prompt.trim()}>
              <Send className="size-4 me-1.5" />
              {t("ai.ask")}
            </Button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => submitQuery(q)}
                className="rounded-full border bg-background px-3 py-1 text-xs hover:border-primary hover:text-primary transition-colors cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Active AI Answer */}
      {activeResult && (
        <Card className={activeResult.denied ? "border-amber-500/40" : "border-emerald-500/40"}>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="size-4 text-primary" />
                {activeResult.intent}
              </CardTitle>
              <CardDescription className="mt-1 text-foreground text-sm">{activeResult.answer}</CardDescription>
            </div>
            {activeResult.columns && activeResult.rows && activeResult.rows.length > 0 && (
              <Button size="sm" variant="outline" onClick={exportResultCsv}>
                <Download className="size-4 me-1" />
                CSV
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {activeResult.metrics.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {activeResult.metrics.map((m) => (
                  <div key={m.label} className="rounded-lg border bg-muted/20 p-3">
                    <p className="text-[11px] text-muted-foreground">{m.label}</p>
                    <p className="mt-0.5 text-lg font-bold">{m.value}</p>
                  </div>
                ))}
              </div>
            )}
            {activeResult.columns && activeResult.rows && activeResult.rows.length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow>
                    {activeResult.columns.map((c) => (
                      <TableHead key={c}>{c}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activeResult.rows.map((r, idx) => (
                    <TableRow key={idx}>
                      {r.map((cell, ci) => (
                        <TableCell key={ci} className="text-sm">
                          {String(cell)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {/* Proactive Smart ERP Intelligence Cards */}
      {insightsQ.isLoading ? (
        <Skeleton className="h-56" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {[
            { title: t("ai.reorderSuggestions"), res: insights?.reorder, icon: TrendingUp },
            { title: t("ai.deadStock"), res: insights?.deadStock, icon: Sparkles },
            { title: t("ai.anomalies"), res: insights?.anomalies, icon: AlertTriangle },
            { title: t("ai.financialBrief"), res: insights?.financial, icon: Sparkles },
          ].map(({ title, res, icon: Icon }) => (
            <Card key={title} className="cursor-pointer hover:border-primary/40 transition-colors" onClick={() => res && setActiveResult(res)}>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2">
                    <Icon className="size-4 text-primary" />
                    {title}
                  </span>
                  {res?.denied && <Badge variant="warning">RBAC</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <p className="text-xs text-muted-foreground">{res?.answer ?? "—"}</p>
                <div className="flex flex-wrap gap-2">
                  {(res?.metrics ?? []).slice(0, 3).map((m) => (
                    <Badge key={m.label} variant="secondary" className="text-[11px]">
                      {m.label}: {m.value}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
