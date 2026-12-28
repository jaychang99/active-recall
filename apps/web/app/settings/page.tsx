'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, EyeOff, Trash2, Upload } from 'lucide-react';
import { signOut, useSession } from 'next-auth/react';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { STUDY_SETTING_LIMITS } from '@recall/contracts';
import { API_URL, api, type Deck, type EssayAnswerView, type Settings, type SubjectSummary } from '@/lib/api';
import { DownloadButton } from '@/components/ui/download-button';
import { clearApiToken } from '@/lib/auth-token';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/input';
import { Switch } from '@/components/ui/checkbox';
import { ErrorState, PageHeader, Panel, LoadingState } from '@/components/ui/misc';
import { InstallAppButton, usePwa } from '@/components/layout/pwa';
import Link from '@/components/ui/navigation-link';
import { PromptOptionsForm } from '@/components/prompt/prompt-options-form';
import { PROMPT_DEFAULTS, changedKeys, resolvePromptOptions, toSavedDefaults } from '@/lib/prompt-options';
import { META_KEYS, META_LABEL, META_SETTING, allPatch } from '@/components/questions/meta-mask';
import { AiConnectionsPanel } from '@/components/settings/ai-connections-panel';
import { GlassSettings } from '@/components/settings/glass-settings';

function Row({ label, hint, children, id }: { label: string; hint?: string; children: React.ReactNode; id?: string }) {
  return (
    <div className="grid gap-2 border-b border-line py-3 last:border-0 sm:grid-cols-[1fr_auto] sm:items-center">
      <div><Label htmlFor={id}>{label}</Label>{hint ? <p className="text-[12px] text-ink-3">{hint}</p> : null}</div>
      <div className="sm:w-56">{children}</div>
    </div>
  );
}

function DeleteAccountPanel() {
  const { data } = useSession();
  const qc = useQueryClient();
  const email = data?.user?.email ?? '';
  const [typed, setTyped] = useState('');
  const remove = useMutation({
    mutationFn: () => api('/auth/me', { method: 'DELETE' }),
    onSuccess: async () => {
      clearApiToken();
      qc.clear();
      try { window.sessionStorage.clear(); } catch { /* storage unavailable */ }
      await signOut({ redirectTo: '/login' });
    },
    onError: (e: Error) => toast.error('계정 삭제 실패', { description: e.message }),
  });
  const matches = email.length > 0 && typed.trim().toLowerCase() === email.toLowerCase();
  return (
    <Panel id="delete-account" className="mt-6 scroll-mt-20 border-bad/40 px-5 py-4">
      <h2 className="text-[13px] font-semibold text-bad-ink">계정 삭제</h2>
      <p className="mt-1 text-[12px] text-ink-2">계정과 함께 덱·문항·복습 기록·메모·시험 기록·설정이 모두 즉시 영구 삭제되며 되돌릴 수 없습니다. 삭제 전에 위의 「전체 백업 (JSON)」을 받아 두면 나중에 다시 복원할 수 있습니다.</p>
      <div className="mt-3">
        <DownloadButton size="sm" path={'/exports/backup.json'} filename={'recall-studio-backup.json'}><Download className="h-4 w-4" /> 먼저 전체 백업 받기</DownloadButton>
      </div>
      <div className="mt-4 grid gap-2">
        <Label htmlFor="delete-account-email">확인을 위해 내 계정 이메일 <span className="font-semibold text-ink">{email}</span>을 입력하세요.</Label>
        <div className="flex flex-wrap gap-2">
          <Input id="delete-account-email" className="min-w-0 flex-1 sm:max-w-80" type="email" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={email} data-testid="delete-account-email" />
          <Button loading={remove.isPending} variant="danger" disabled={!matches || remove.isPending} onClick={() => remove.mutate()} data-testid="delete-account"><Trash2 className="h-4 w-4" /> {remove.isPending ? '삭제 중…' : '계정 영구 삭제'}</Button>
        </div>
      </div>
    </Panel>
  );
}

export default function SettingsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api<Settings>('/settings') });
  const decks = useQuery({ queryKey: ['decks'], queryFn: () => api<Deck[]>('/decks') });
  const subjects = useQuery({ queryKey: ['subjects'], queryFn: () => api<SubjectSummary[]>('/subjects') });
  const [form, setForm] = useState<Partial<Settings>>({});
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pwa = usePwa();
  useEffect(() => setMounted(true), []);
  useEffect(() => { if (q.data) setForm(q.data); }, [q.data]);
  const save = useMutation({
    mutationFn: (patch: Partial<Settings>) => api<Settings>('/settings', { method: 'PATCH', json: patch }),
    onSuccess: (s) => { qc.setQueryData(['settings'], s); setForm(s); toast.success('설정을 저장했습니다'); },
    onError: (e: Error) => toast.error('저장 실패', { description: e.message }),
  });
  const restore = useMutation({
    mutationFn: async (file: File) => api('/exports/restore?force=true', { method: 'POST', json: JSON.parse(await file.text()) }),
    onSuccess: () => { void qc.invalidateQueries(); toast.success('백업을 복원했습니다'); },
    onError: (e: Error) => toast.error('복원 실패', { description: e.message }),
  });
  if (q.isLoading) return <LoadingState label="설정을 불러오는 중…" className="min-h-64" />;
  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setForm((f) => ({ ...f, [k]: v }));
  const promptOpts = resolvePromptOptions(form.promptDefaults);
  const promptChanged = new Set(changedKeys(promptOpts, PROMPT_DEFAULTS));
  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => set(k, Number(e.target.value) as never);
  const submit = () => {
    for (const key of Object.keys(STUDY_SETTING_LIMITS)) {
      const input = document.getElementById(key);
      if (input instanceof HTMLInputElement && !input.reportValidity()) return;
    }
    const patch = { ...form } as Partial<Settings>;
    delete patch.updatedAt;
    save.mutate(patch);
  };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="설정" description="내 계정의 학습 설정입니다. 아래 값은 저장 버튼을 눌러야 반영됩니다." actions={<Button loading={save.isPending} variant="primary" onClick={submit} disabled={save.isPending} data-testid="save-settings">{save.isPending ? '저장 중…' : '저장'}</Button>} />
      <Panel className="mb-6 px-5 py-2">
        <h2 className="pt-3 text-[13px] font-semibold text-ink-2">화면</h2>
        <Row label="모바일 제출 버튼 위치" hint="학습 화면의 제출·정답 공개 버튼 좌우 순서를 바꿉니다." id="mobileSubmitOnRight">
          <Select id="mobileSubmitOnRight" className="w-full" value={form.mobileSubmitOnRight ? 'right' : 'left'} onChange={(e) => set('mobileSubmitOnRight', e.target.value === 'right')}>
            <option value="left">왼쪽: 제출 / 오른쪽: 정답 공개</option>
            <option value="right">왼쪽: 정답 공개 / 오른쪽: 제출</option>
          </Select>
        </Row>
        <Row label="테마" hint="바로 적용되고 이 브라우저에 저장됩니다 (저장 버튼과 무관)." id="theme">
          <Select id="theme" className="w-full" value={mounted ? (theme ?? 'light') : 'light'} onChange={(e) => setTheme(e.target.value)} aria-label="테마"><option value="light">라이트</option><option value="dark">다크</option><option value="system">시스템</option></Select>
        </Row>
        <GlassSettings />
        <Row label="키보드 단축키" hint="끄면 숫자·Space·Enter 단축키가 동작하지 않습니다." id="shortcutsEnabled"><Switch id="shortcutsEnabled" checked={form.shortcutsEnabled ?? true} onCheckedChange={(v) => set('shortcutsEnabled', v)} aria-label="단축키" /></Row>
        <Row label="평가 버튼에 다음 간격 표시" hint="Anki처럼 Again/Hard/Good/Easy 아래 예상 간격을 보여줍니다." id="showIntervalPreview"><Switch id="showIntervalPreview" checked={form.showIntervalPreview ?? true} onCheckedChange={(v) => set('showIntervalPreview', v)} /></Row>
        <Row label="PC: 평가 버튼을 화면 하단에 고정" hint="켜면 PC에서 답을 제출하거나 정답을 공개하는 즉시 회상 난이도 버튼이 화면 맨 아래에서 올라와 붙어 있습니다. 스크롤하지 않고 바로 평가할 수 있습니다. 모바일은 원래 하단에 고정됩니다." id="dockActionsDesktop"><Switch id="dockActionsDesktop" checked={form.dockActionsDesktop ?? false} onCheckedChange={(v) => set('dockActionsDesktop', v)} data-testid="settings-dock-actions" /></Row>
        <Row label="정답 빵빠레" hint="자동채점에서 정답을 맞히면 화면에 짧게 꽃가루가 터집니다 (소리 없음). 시스템의 '동작 줄이기'가 켜져 있으면 터지지 않습니다." id="celebrateCorrect"><Switch id="celebrateCorrect" checked={form.celebrateCorrect ?? true} onCheckedChange={(v) => set('celebrateCorrect', v)} data-testid="settings-celebrate" /></Row>
        <Row label="틀리면 '쉬움' 막기" hint="켜면 오답(부분 정답 포함)이거나 답을 내지 않고 정답을 공개한 카드에서 '쉬움' 평가를 누를 수 없습니다. 자동채점이 안 되는 서술형 등은 막지 않습니다." id="blockEasyWhenWrong"><Switch id="blockEasyWhenWrong" checked={form.blockEasyWhenWrong ?? false} onCheckedChange={(v) => set('blockEasyWhenWrong', v)} data-testid="settings-block-easy" /></Row>
        <Row label="평가 후 자동으로 다음 문제" hint="끄면 평가 후 N 키나 버튼으로 넘어갑니다." id="autoAdvanceAfterRating"><Switch id="autoAdvanceAfterRating" checked={form.autoAdvanceAfterRating ?? true} onCheckedChange={(v) => set('autoAdvanceAfterRating', v)} /></Row>
        <Row label="보기 순서 섞기" hint="선택지 ID는 바뀌지 않습니다." id="shuffleChoices"><Switch id="shuffleChoices" checked={form.shuffleChoices ?? true} onCheckedChange={(v) => set('shuffleChoices', v)} /></Row>
        <Row label="서술형 모범답안 보기" hint="문장별 배점 = 모범답안을 따라 읽으며 문장마다 몇 점인지 표시합니다 (배점 데이터가 있는 문항만, 없으면 기본 보기). 학습 중에도 모범답안 위 전환 버튼이나 B 키로 바꿀 수 있습니다." id="essayAnswerView">
          <Select id="essayAnswerView" className="w-full" value={form.essayAnswerView ?? 'plain'} onChange={(e) => set('essayAnswerView', e.target.value as EssayAnswerView)} data-testid="settings-essay-view"><option value="plain">기본 (모범답안 전문)</option><option value="scored">문장별 배점</option></Select>
        </Row>
      </Panel>
      <Panel id="study-meta-mask" className="mb-6 scroll-mt-20 px-5 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
          <h2 className="text-[13px] font-semibold text-ink-2">학습 중 메타데이터 가리기</h2>
          <div className="flex gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setForm((f) => ({ ...f, ...allPatch(true) }))} data-testid="settings-mask-all-on"><EyeOff className="h-3.5 w-3.5" /> 모두 가리기</Button>
            <Button size="sm" variant="ghost" onClick={() => setForm((f) => ({ ...f, ...allPatch(false) }))} data-testid="settings-mask-all-off"><Eye className="h-3.5 w-3.5" /> 모두 보이기</Button>
          </div>
        </div>
        <p className="mb-1 text-[12px] text-ink-3">정답 힌트가 될 수 있는 정보를 학습 화면에서 가린 표시(•••)로 바꿉니다. 학습 중에도 헤더의 눈 아이콘이나 <kbd className="kbd">V</kbd> 키로 실시간으로 바꿀 수 있고, 어디서 바꾸든 같은 설정입니다.</p>
        {META_KEYS.map((k) => (
          <Row key={k} label={META_LABEL[k].label} hint={META_LABEL[k].hint} id={META_SETTING[k]}>
            <Switch id={META_SETTING[k]} checked={form[META_SETTING[k]] ?? false} onCheckedChange={(v) => set(META_SETTING[k], v)} aria-label={`${META_LABEL[k].label} 가리기`} />
          </Row>
        ))}
        <Row label="정답 공개 시 모두 표시" hint="정답을 본 뒤에만 가린 항목을 잠시 보여주고, 다음 문제로 넘어가면 다시 가립니다. 위 가리기 설정은 그대로 유지됩니다." id="revealMetaOnAnswer">
          <Switch id="revealMetaOnAnswer" checked={form.revealMetaOnAnswer ?? false} onCheckedChange={(v) => set('revealMetaOnAnswer', v)} aria-label="정답 공개 시 모두 표시" />
        </Row>
      </Panel>
      <AiConnectionsPanel />
      <Panel className="mb-6 px-5 py-2">
        <h2 className="pt-3 text-[13px] font-semibold text-ink-2">학습량</h2>
        <Row label="하루 새 카드 상한" hint="최대 100,000개." id="newCardsPerDay"><Input id="newCardsPerDay" type="number" {...STUDY_SETTING_LIMITS.newCardsPerDay} value={form.newCardsPerDay ?? 20} onChange={num('newCardsPerDay')} /></Row>
        <Row label="하루 복습 상한" hint="최대 100,000개." id="reviewsPerDay"><Input id="reviewsPerDay" type="number" {...STUDY_SETTING_LIMITS.reviewsPerDay} value={form.reviewsPerDay ?? 200} onChange={num('reviewsPerDay')} /></Row>
        <Row label="하루 복습 목표" hint="대시보드 진행도에 표시됩니다. 최대 100,000개." id="dailyReviewGoal"><Input id="dailyReviewGoal" type="number" {...STUDY_SETTING_LIMITS.dailyReviewGoal} value={form.dailyReviewGoal ?? 50} onChange={num('dailyReviewGoal')} /></Row>
        <Row label="새 카드 순서" id="newCardOrder"><Select id="newCardOrder" className="w-full" value={form.newCardOrder ?? 'deck'} onChange={(e) => set('newCardOrder', e.target.value)}><option value="deck">덱 순서</option><option value="random">무작위</option></Select></Row>
        <Row label="리치(leech) 기준 실패 횟수" id="leechThreshold"><Input id="leechThreshold" type="number" {...STUDY_SETTING_LIMITS.leechThreshold} value={form.leechThreshold ?? 8} onChange={num('leechThreshold')} /></Row>
        <Row label="시간대" hint="하루 경계(새 카드 상한, 통계)에 사용됩니다. IANA 이름." id="timezone"><Input id="timezone" value={form.timezone ?? ''} onChange={(e) => set('timezone', e.target.value)} placeholder="Asia/Seoul" /></Row>
      </Panel>
      <Panel className="mb-6 px-5 py-2">
        <h2 className="pt-3 text-[13px] font-semibold text-ink-2">FSRS 스케줄러 (ts-fsrs)</h2>
        <Row label="목표 기억률 (request retention)" hint="0.70–0.98. 높을수록 복습이 잦아집니다." id="requestRetention"><Input id="requestRetention" type="number" step={0.01} min={0.7} max={0.98} value={form.requestRetention ?? 0.9} onChange={num('requestRetention')} /></Row>
        <Row label="최대 간격 (일)" id="maximumInterval"><Input id="maximumInterval" type="number" {...STUDY_SETTING_LIMITS.maximumInterval} value={form.maximumInterval ?? 36500} onChange={num('maximumInterval')} /></Row>
        <Row label="간격 퍼지(fuzz)" hint="같은 날 몰리지 않도록 간격을 약간 흔듭니다." id="enableFuzz"><Switch id="enableFuzz" checked={form.enableFuzz ?? false} onCheckedChange={(v) => set('enableFuzz', v)} /></Row>
      </Panel>
      <Panel className="mb-6 px-5 py-4">
        <h2 className="text-[13px] font-semibold text-ink-2">데스크톱 앱 (PWA)</h2>
        <p className="mt-1 text-[12px] text-ink-3">Chrome·Edge에서 주소창의 설치 아이콘 또는 아래 버튼으로 독립 창 앱으로 설치할 수 있습니다. 설치 후에도 데이터는 로컬 API(포트 4000)에서 옵니다. {pwa.installed ? '지금 앱 창에서 실행 중입니다.' : pwa.canInstall ? '' : '설치 버튼이 보이지 않으면 프로덕션 빌드(pnpm build && pnpm --filter @recall/web start)에서 열거나 브라우저 메뉴의 "앱 설치"를 사용하세요.'}</p>
        <div className="mt-3"><InstallAppButton /></div>
      </Panel>
      <Panel id="prompt-defaults" className="mb-6 scroll-mt-20 px-5 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
          <h2 className="text-[13px] font-semibold text-ink-2">LLM 프롬프트 기본값</h2>
          <Link href="/prompt/history" className="text-[13px] text-accent underline-offset-4 hover:underline">복사 이력·프리셋 관리 →</Link>
        </div>
        <p className="mb-1 text-[12px] text-ink-3">상단 「LLM 프롬프트」 버튼으로 복사할 때 쓰이는 CONFIG 값입니다. 프롬프트 문서의 값과 다른 항목만 저장되며, 저장 버튼으로 반영됩니다.</p>
        <PromptOptionsForm value={promptOpts} onChange={(next) => set('promptDefaults', toSavedDefaults(next))} base={PROMPT_DEFAULTS} decks={decks.data} subjects={subjects.data} />
        {promptChanged.size ? <div className="py-3"><Button size="sm" variant="ghost" onClick={() => set('promptDefaults', null)}>문서 원본 값으로 되돌리기</Button></div> : null}
      </Panel>
      <Panel className="px-5 py-4">
        <h2 className="text-[13px] font-semibold text-ink-2">데이터</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <DownloadButton path={'/exports/backup.json'} filename={'recall-studio-backup.json'}><Download className="h-4 w-4" /> 전체 백업 (JSON)</DownloadButton>
          <DownloadButton path={'/exports/reviews.csv'} filename={'reviews.csv'}><Download className="h-4 w-4" /> 복습 기록 CSV</DownloadButton>
          <Button loading={restore.isPending} loadingLabel="백업 복원 중…" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /> 백업 복원</Button>
          <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f && confirm('백업을 복원하면 내 계정의 기존 데이터가 모두 백업 내용으로 교체됩니다. 계속할까요?')) restore.mutate(f); e.target.value = ''; }} />
          <a href={`${API_URL}/docs`} target="_blank" rel="noreferrer"><Button variant="ghost">API 문서 (Swagger)</Button></a>
        </div>
        <p className="mt-2 text-[12px] text-ink-3">백업에는 내 계정의 덱·문항·복습 기록·메모·설정이 모두 담깁니다. 예전(단일 사용자) 백업 파일도 복원됩니다.</p>
      </Panel>
      <DeleteAccountPanel />
    </div>
  );
}
