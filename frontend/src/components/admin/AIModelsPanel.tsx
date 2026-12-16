import { useEffect, useState } from "react";
import { Brain, Cpu, Database, RefreshCw, RotateCcw, Save, ShieldCheck } from "lucide-react";
import { api } from "../../lib/api";
import type { AISettings, AISettingsValues } from "../../lib/types";
import { CustomSelect } from "../ui/FormControls";
import { useToast } from "../ui/Toast";
import { ModelPicker } from "./ModelPicker";

interface AIModelsPanelProps {
  data: AISettings | null;
  onChange: (data: AISettings) => void;
}

function StatusChip({ ok, on, off }: { ok: boolean; on: string; off: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border ${
        ok ? "bg-emerald-500/10 text-emerald-200 border-emerald-400/25" : "bg-white/[0.04] text-slate-400 border-white/[0.1]"
      }`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${ok ? "bg-emerald-400" : "bg-slate-500"}`} />
      {ok ? on : off}
    </span>
  );
}

export function AIModelsPanel({ data, onChange }: AIModelsPanelProps) {
  const toast = useToast();
  const [form, setForm] = useState<AISettingsValues | null>(data?.settings ?? null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setForm(data.settings);
  }, [data]);

  // While memories are being re-embedded, refresh progress every few seconds.
  const running = data?.status.reindex_running ?? false;
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(async () => {
      try {
        onChange(await api.adminAI());
      } catch {
        /* keep polling */
      }
    }, 3000);
    return () => window.clearInterval(id);
  }, [running]);

  if (!data || !form) {
    return <div className="surface-panel rounded-[28px] p-6 text-xs text-slate-400">Loading AI settings…</div>;
  }

  const { catalog, status, env_defaults: envDefaults } = data;
  const changed = (Object.keys(form) as (keyof AISettingsValues)[]).filter((k) => form[k] !== data.settings[k]);
  const set = (patch: Partial<AISettingsValues>) => setForm({ ...form, ...patch });

  const save = async () => {
    const body: Partial<AISettingsValues> = {};
    changed.forEach((k) => (body[k] = form[k]));
    setSaving(true);
    try {
      const res = await api.adminUpdateAI(body);
      onChange(res);
      toast.success(
        body.embedding_model
          ? "Saved. Memory search is being re-indexed for the new embedding model."
          : "AI model settings saved and live."
      );
    } catch (ex: any) {
      toast.error(ex.message || "Could not save AI settings");
    } finally {
      setSaving(false);
    }
  };

  const reindex = async () => {
    try {
      onChange(await api.adminReindexEmbeddings());
      toast.success("Re-indexing started");
    } catch (ex: any) {
      toast.error(ex.message || "Could not start re-indexing");
    }
  };

  const effortOptions = catalog.efforts.map((o) => ({ value: o.id, label: o.label, description: o.description }));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="surface-elevated rounded-[28px] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5 max-w-xl">
          <div className="text-xs text-amber-300 font-medium">AI Models</div>
          <h2 className="font-display text-xl font-bold text-white">Choose which AI powers every persona</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Changes apply instantly, with no restart. Switching models never changes stored memories. Only the search
            index is rebuilt when the embedding model changes.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <StatusChip ok={status.claude_enabled} on="Claude API connected" off="Claude key missing (demo replies)" />
            <StatusChip ok={status.voyage_enabled} on="Voyage connected" off="Voyage key missing (keyword search)" />
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setForm(envDefaults)}
            className="h-10 inline-flex items-center gap-2 px-4 rounded-full text-xs font-medium bg-white/[0.06] border border-white/[0.12] text-slate-200 hover:bg-white/[0.12] transition"
            title="Fill the form with the values from the server .env file"
          >
            <RotateCcw className="w-3.5 h-3.5" /> .env defaults
          </button>
          <button
            type="button"
            disabled={saving || changed.length === 0}
            onClick={save}
            className={`h-10 inline-flex items-center gap-2 px-5 rounded-full text-xs font-semibold transition ${
              changed.length > 0
                ? "btn-luminous text-white"
                : "bg-white/[0.08] border border-white/[0.14] text-slate-400 cursor-default"
            }`}
          >
            <Save className="w-3.5 h-3.5" /> {saving ? "Checking & saving…" : changed.length ? `Save ${changed.length} change${changed.length > 1 ? "s" : ""}` : "Saved"}
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-5 items-start">
        {/* Conversation */}
        <div className="surface-panel rounded-[28px] p-6 space-y-4 text-xs">
          <div className="flex items-center gap-2 text-white font-semibold text-sm">
            <Brain className="w-4 h-4 text-amber-300" /> Conversation
          </div>
          <ModelPicker
            label="Platform default chat model"
            value={form.default_model}
            options={catalog.claude_models}
            onChange={(v) => set({ default_model: v })}
          />
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Used by plans set to <span className="text-slate-300">Platform default</span>. Each plan can still pick its
            own model in <span className="text-slate-300">Plans &amp; Access</span>.
          </p>
          <CustomSelect
            label="Reply depth (effort)"
            value={form.chat_effort}
            options={effortOptions}
            onChange={(v) => set({ chat_effort: v })}
          />
        </div>

        {/* Background */}
        <div className="surface-panel rounded-[28px] p-6 space-y-4 text-xs">
          <div className="flex items-center gap-2 text-white font-semibold text-sm">
            <Cpu className="w-4 h-4 text-amber-300" /> Background tasks
          </div>
          <ModelPicker
            label="Fast model"
            value={form.fast_model}
            options={catalog.claude_models}
            onChange={(v) => set({ fast_model: v })}
          />
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Tags new memories, writes interview questions and summarizes long chats. A small, cheap model works well
            here.
          </p>
        </div>

        {/* Embeddings */}
        <div className="surface-panel rounded-[28px] p-6 space-y-4 text-xs">
          <div className="flex items-center gap-2 text-white font-semibold text-sm">
            <Database className="w-4 h-4 text-amber-300" /> Memory search
          </div>
          <ModelPicker
            label="Embedding model"
            value={form.embedding_model}
            options={catalog.embedding_models}
            onChange={(v) => set({ embedding_model: v })}
          />
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3 space-y-2">
            <div className="flex items-center gap-2 text-slate-300">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
              Memory text is never modified.
            </div>
            {status.voyage_enabled ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">
                  {status.reindex_running
                    ? `Re-indexing… ${status.memories_pending_embedding} left`
                    : status.memories_pending_embedding > 0
                    ? `${status.memories_pending_embedding} memories not indexed yet`
                    : "All memories indexed"}
                </span>
                <button
                  type="button"
                  disabled={status.reindex_running || status.memories_pending_embedding === 0}
                  onClick={reindex}
                  className="h-8 inline-flex items-center gap-1.5 px-3 rounded-full text-[11px] bg-white/[0.06] border border-white/[0.12] text-slate-200 hover:bg-white/[0.12] disabled:opacity-40 transition"
                >
                  <RefreshCw className={`w-3 h-3 ${status.reindex_running ? "animate-spin" : ""}`} /> Re-index
                </button>
              </div>
            ) : (
              <div className="text-slate-500">Add VOYAGE_API_KEY to enable semantic search; keyword search is used meanwhile.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
