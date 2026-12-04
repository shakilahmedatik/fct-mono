"use client";

import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Label,
  Select,
  SelectOption,
} from "@repo/ui";
import { AlertCircle, Check, ClipboardCopy, Loader2, Sparkles, Zap } from "lucide-react";
import * as React from "react";
import { testAIConnection } from "../lib/api";

export function PromptWorkbench() {
  const [model, setModel] = React.useState("deepseek-flash");
  const [isRunning, setIsRunning] = React.useState(false);
  const [response, setResponse] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [latency, setLatency] = React.useState<number | null>(null);
  const [copied, setCopied] = React.useState(false);

  const handleRun = async () => {
    setIsRunning(true);
    setResponse(null);
    setLatency(null);
    setError(null);
    const start = performance.now();
    try {
      const res = await testAIConnection(undefined, model);
      const elapsed = Math.round(performance.now() - start);
      setLatency(res.latencyMs || elapsed);

      if (!res.success) {
        setError(res.message || "The model did not answer. The API reported a failure.");
        setResponse(null);
        return;
      }

      setResponse(
        [
          `Provider response (${model})`,
          "",
          res.message || "(The provider returned an empty message.)",
          "",
          `— reported latency: ${res.latencyMs}ms, round trip: ${elapsed}ms`,
        ].join("\n"),
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? `The API could not be reached: ${err.message}`
          : "The API could not be reached.",
      );
      setResponse(null);
    } finally {
      setIsRunning(false);
    }
  };

  const copyToClipboard = () => {
    if (!response) return;
    navigator.clipboard.writeText(response);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 space-y-4">
        <Card className="border-border/80 bg-card shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Zap className="h-4 w-4 text-amber-500" />
              <span>Active Model Probe</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Select a model to verify connectivity and latency against the active AI provider
              configured in the AI Config panel above.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="model-select">Intelligence Model</Label>
              <Select id="model-select" value={model} onChange={(e) => setModel(e.target.value)}>
                <SelectOption value="deepseek-flash">
                  DeepSeek Flash (Recommended / Cost-Optimal)
                </SelectOption>
                <SelectOption value="deepseek-reasoner">DeepSeek Reasoner (R1)</SelectOption>
                <SelectOption value="gemini-2.5-flash">Google Gemini 2.5 Flash</SelectOption>
                <SelectOption value="gpt-4o-mini">OpenAI GPT-4o Mini</SelectOption>
                <SelectOption value="claude-3-5-sonnet-20241022">
                  Anthropic Claude 3.5 Sonnet
                </SelectOption>
                <SelectOption value="meta-llama/llama-3.3-70b-instruct">
                  Llama 3.3 70B (OpenRouter)
                </SelectOption>
                <SelectOption value="ollama/qwen2.5-coder">
                  Qwen 2.5 Coder (Local Ollama)
                </SelectOption>
              </Select>
            </div>

            <Button
              variant="primary"
              size="sm"
              isLoading={isRunning}
              onClick={handleRun}
              className="w-full gap-1.5 cursor-pointer font-semibold"
            >
              {!isRunning && <Sparkles className="h-3.5 w-3.5" />}
              <span>Run Live Model Probe</span>
            </Button>
          </CardContent>
        </Card>
      </div>

      <div className="lg:col-span-7 space-y-4">
        <Card className="flex flex-col h-full border-border/80 bg-card shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent" />
              <span>Live Provider Output</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Sends a lightweight test probe through{" "}
              <code className="font-mono">POST /admin/playground/ai/test</code>. To run full
              curation and synthesis prompts, use the Pipeline Steps tab.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4 flex-1 flex flex-col">
            {error && (
              <Alert variant="destructive" role="alert">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Model Request Failed</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <div className="flex-1 flex flex-col space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted-foreground">Model Output:</span>
                <div className="flex items-center gap-2">
                  {latency && (
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {latency}ms
                    </Badge>
                  )}
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {model}
                  </Badge>
                  {response && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs gap-1 cursor-pointer"
                      onClick={copyToClipboard}
                    >
                      {copied ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <ClipboardCopy className="h-3 w-3" />
                      )}
                      <span>{copied ? "Copied" : "Copy"}</span>
                    </Button>
                  )}
                </div>
              </div>

              <div className="flex-1 min-h-[200px] rounded-xl border border-border/50 bg-muted/20 p-4 overflow-auto">
                {isRunning ? (
                  <div className="flex flex-col items-center justify-center h-48 space-y-2 text-muted-foreground">
                    <Loader2 className="h-6 w-6 animate-spin text-accent" />
                    <span className="text-xs">Querying {model}...</span>
                  </div>
                ) : response ? (
                  <pre className="text-xs font-mono whitespace-pre-wrap text-foreground leading-relaxed">
                    {response}
                  </pre>
                ) : (
                  <div className="flex items-center justify-center h-48 text-xs text-muted-foreground/60">
                    Click &quot;Run Live Model Probe&quot; to test the active provider.
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
