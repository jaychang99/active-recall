'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, KeyRound, LogIn, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { AI_STATUS_KEY, effectiveModel, startOpenRouterLogin, useAiModels, useAiStatus, type AiCredentialInfo, type AiProvider, type AiStatus } from '@/lib/ai';
import { formatDateTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Panel } from '@/components/ui/misc';

const KEY_PLACEHOLDER: Record<Exclude<AiProvider, 'openrouter'>, string> = { anthropic: 'sk-ant-…', openai: 'sk-…' };
const KEY_CONSOLE: Record<Exclude<AiProvider, 'openrouter'>, { href: string; label: string }> = {
  anthropic: { href: 'https://console.anthropic.com/settings/keys', label: 'Anthropic Console' },
  openai: { href: 'https://platform.openai.com/api-keys', label: 'OpenAI Platform' },
};

function useAiMutations() {
  const qc = useQueryClient();
  const done = (s: AiStatus) => qc.setQueryData(AI_STATUS_KEY, s);
  const fail = (title: string) => (e: Error) => toast.error(title, { description: e.message });
  return {
    save: useMutation({
      mutationFn: (v: { provider: AiProvider; apiKey: string; model?: string }) => api<AiStatus>(`/ai/credentials/${v.provider}`, { method: 'PUT', json: { apiKey: v.apiKey, model: v.model || null } }),
      onSuccess: (s) => { done(s); toast.success('키를 확인하고 저장했습니다'); },
      onError: fail('키 저장 실패'),
    }),
    update: useMutation({
      mutationFn: (v: { provider: AiProvider; model?: string | null; active?: boolean }) => api<AiStatus>(`/ai/credentials/${v.provider}`, { method: 'PATCH', json: { model: v.model, active: v.active } }),
      onSuccess: (s) => { done(s); toast.success('AI 설정을 저장했습니다'); },
      onError: fail('저장 실패'),
    }),
    remove: useMutation({
      mutationFn: (provider: AiProvider) => api<AiStatus>(`/ai/credentials/${provider}`, { method: 'DELETE' }),
      onSuccess: (s) => { done(s); toast.success('연결을 해제하고 저장된 키를 지웠습니다'); },
      onError: fail('연결 해제 실패'),
    }),
  };
}

function ConnectedRow({ cred, m }: { cred: AiCredentialInfo; m: ReturnType<typeof useAiMutations> }) {
  const [model, setModel] = useState(cred.model ?? '');
  // The list is fetched with this credential's own key the first time the field is focused.
  const [wantModels, setWantModels] = useState(false);
  const models = useAiModels(cred.provider, wantModels);
  const dirty = (model.trim() || null) !== (cred.model ?? null);
  const listId = `ai-models-${cred.provider}`;
  const known = models.data?.models.find((x) => x.id === model.trim());
  return (
    <div className="mt-2 space-y-2 rounded-md border border-line bg-muted/40 p-3" data-testid={`ai-connected-${cred.provider}`}>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="font-mono text-ink-2">{cred.keyHint}</span>
        {cred.active ? <span className="inline-flex items-center gap-1 rounded bg-ok/15 px-1.5 py-0.5 text-[12px] font-medium text-ok-ink"><Check className="h-3 w-3" /> 사용 중</span> : null}
        <span className="text-[12px] text-ink-3">{cred.lastUsedAt ? `마지막 사용 ${formatDateTime(cred.lastUsedAt)}` : '아직 사용 안 함'}</span>
        <div className="ml-auto flex gap-1.5">
          {!cred.active ? <Button size="sm" loading={m.update.isPending && m.update.variables?.provider === cred.provider && m.update.variables?.active === true} onClick={() => m.update.mutate({ provider: cred.provider, active: true })} data-testid={`ai-activate-${cred.provider}`}>이걸로 사용</Button> : null}
          <Button size="sm" variant="ghost" loading={m.remove.isPending && m.remove.variables === cred.provider} onClick={() => { if (confirm(`${cred.label} 연결을 해제할까요? 저장된 키가 지워집니다.`)) m.remove.mutate(cred.provider); }} data-testid={`ai-remove-${cred.provider}`}><Trash2 className="h-3.5 w-3.5" /> 연결 해제</Button>
        </div>
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => { e.preventDefault(); if (dirty) m.update.mutate({ provider: cred.provider, model: model.trim() || null }); }}
      >
        <Label htmlFor={`ai-model-${cred.provider}`} className="text-[12px] text-ink-3">모델</Label>
        <Input
          id={`ai-model-${cred.provider}`}
          list={listId}
          className="h-8 min-w-0 flex-1 font-mono text-[13px] sm:max-w-80"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          onFocus={() => setWantModels(true)}
          placeholder={`${cred.defaultModel ?? ''} (기본값)`}
          spellCheck={false}
          autoComplete="off"
          data-testid={`ai-model-${cred.provider}`}
        />
        <datalist id={listId}>{models.data?.models.map((x) => <option key={x.id} value={x.id}>{x.name !== x.id ? x.name : undefined}</option>)}</datalist>
        {dirty ? <Button size="sm" type="submit" loading={m.update.isPending && m.update.variables?.model !== undefined} data-testid={`ai-model-save-${cred.provider}`}>모델 저장</Button> : null}
        {!dirty && cred.model ? <Button size="sm" variant="ghost" onClick={() => { setModel(''); m.update.mutate({ provider: cred.provider, model: null }); }}>기본값으로</Button> : null}
      </form>
      <p className="text-[11px] text-ink-3">
        지금 쓰는 모델: <span className="font-mono">{effectiveModel(cred)}</span>
        {' · '}
        {models.isFetching ? '내 키로 쓸 수 있는 모델 목록을 불러오는 중…'
          : models.isError ? '모델 목록을 불러오지 못했습니다. 모델 이름을 직접 입력하세요.'
          : models.data ? `내 키로 쓸 수 있는 모델 ${models.data.models.length}개 — 입력해서 검색하세요.${model.trim() && !known ? ' (목록에 없는 이름)' : known && known.name !== known.id ? ` (${known.name})` : ''}`
          : '입력란을 누르면 내 키로 쓸 수 있는 모델 목록이 나옵니다.'}
      </p>
    </div>
  );
}

function KeyForm({ provider, label, m }: { provider: Exclude<AiProvider, 'openrouter'>; label: string; m: ReturnType<typeof useAiMutations> }) {
  const [key, setKey] = useState('');
  const pending = m.save.isPending && m.save.variables?.provider === provider;
  return (
    <form
      className="mt-2 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (key.trim()) m.save.mutate({ provider, apiKey: key.trim() }, { onSuccess: () => setKey('') });
      }}
    >
      <Input type="password" className="min-w-0 flex-1 font-mono sm:max-w-80" value={key} onChange={(e) => setKey(e.target.value)} placeholder={KEY_PLACEHOLDER[provider]} autoComplete="off" spellCheck={false} aria-label={`${label} API 키`} data-testid={`ai-key-${provider}`} />
      <Button type="submit" loading={pending} loadingLabel="키 확인 중…" disabled={!key.trim()}><KeyRound className="h-4 w-4" /> 확인 후 저장</Button>
    </form>
  );
}

/** Settings → AI 연결: the user's own OpenRouter login or API keys. Keys are write-only from the browser's side. */
export function AiConnectionsPanel() {
  const status = useAiStatus();
  const m = useAiMutations();
  const [redirecting, setRedirecting] = useState(false);
  const s = status.data;
  const byProvider = new Map((s?.credentials ?? []).map((c) => [c.provider, c]));
  return (
    <Panel id="ai" className="mb-6 scroll-mt-20 px-5 py-4" data-testid="ai-panel">
      <h2 className="text-[13px] font-semibold text-ink-2">AI 연결 (내 계정으로)</h2>
      <p className="mt-1 text-[12px] text-ink-3">연결하면 서술형 답안을 AI가 루브릭으로 채점해 점수를 제안하고, 모든 문항에서 AI에게 추가 해설을 물어볼 수 있습니다. 요금은 연결한 내 계정에서 나갑니다.</p>
      {status.isLoading ? <p className="mt-3 text-[13px] text-ink-3">불러오는 중…</p> : null}
      {status.isError ? <p className="mt-3 text-[13px] text-bad-ink">AI 연결 상태를 불러오지 못했습니다.</p> : null}
      {s && !s.available ? <p className="mt-3 rounded-md border border-line bg-muted/50 px-3 py-2 text-[13px] text-ink-2" data-testid="ai-unavailable">이 서버에는 AI 연결이 아직 켜져 있지 않습니다 (관리자가 AI_CREDENTIALS_KEY를 설정해야 합니다).</p> : null}
      {s?.available ? (
        <div className="mt-3 divide-y divide-line">
          <section className="pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium">OpenRouter <span className="ml-1 rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent-soft-ink">추천</span></h3>
                <p className="text-[12px] text-ink-3">OpenRouter에 로그인해 승인하면 내 계정 전용 키가 발급됩니다. Claude·GPT 등 여러 모델을 한 계정으로 쓸 수 있습니다.</p>
              </div>
              {!byProvider.has('openrouter') ? (
                <Button variant="primary" loading={redirecting} loadingLabel="OpenRouter로 이동 중…" onClick={() => { setRedirecting(true); void startOpenRouterLogin().catch((e: Error) => { setRedirecting(false); toast.error('OpenRouter 로그인을 시작하지 못했습니다', { description: e.message }); }); }} data-testid="ai-openrouter-login"><LogIn className="h-4 w-4" /> OpenRouter로 로그인</Button>
              ) : null}
            </div>
            {byProvider.get('openrouter') ? <ConnectedRow key={byProvider.get('openrouter')!.updatedAt} cred={byProvider.get('openrouter')!} m={m} /> : null}
          </section>
          {(['anthropic', 'openai'] as const).map((p) => {
            const cred = byProvider.get(p);
            const label = s.providers.find((x) => x.provider === p)?.label ?? p;
            return (
              <section key={p} className="py-4 last:pb-0">
                <h3 className="text-sm font-medium">{label} API 키</h3>
                <p className="text-[12px] text-ink-3"><a className="underline underline-offset-2" href={KEY_CONSOLE[p].href} target="_blank" rel="noreferrer">{KEY_CONSOLE[p].label}</a>에서 만든 키를 붙여 넣으세요. 저장 전에 키가 실제로 작동하는지 확인합니다.{cred ? ' 새 키를 넣으면 기존 키를 바꿉니다.' : ''}</p>
                {cred ? <ConnectedRow key={cred.updatedAt} cred={cred} m={m} /> : null}
                <KeyForm provider={p} label={label} m={m} />
              </section>
            );
          })}
          <p className="flex items-start gap-1.5 pt-4 text-[12px] text-ink-3"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" /> 키는 서버에서 암호화해 내 계정에만 저장되고, 내가 보낸 요청에만 쓰입니다. 화면에 다시 표시되지 않으며(끝 4자리만), 공유·백업·데이터 관리 화면에도 포함되지 않습니다. 연결 해제하면 즉시 지워집니다.</p>
        </div>
      ) : null}
    </Panel>
  );
}
