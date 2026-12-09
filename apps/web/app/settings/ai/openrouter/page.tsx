'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { AI_STATUS_KEY, takeCodeVerifier, type AiStatus } from '@/lib/ai';
import { Button } from '@/components/ui/button';
import { LoadingState, Panel } from '@/components/ui/misc';
import Link from '@/components/ui/navigation-link';

/** OpenRouter sends the user back here with ?code=; the API trades it (with our PKCE verifier) for their key. */
function Callback() {
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = params.get('code');
    const verifier = takeCodeVerifier();
    if (!code || !verifier) {
      setError(!code ? 'OpenRouter가 승인 코드를 돌려주지 않았습니다 (승인을 취소했을 수 있습니다).' : '로그인을 시작한 브라우저 탭에서 다시 시도하세요.');
      return;
    }
    api<AiStatus>('/ai/openrouter/exchange', { method: 'POST', json: { code, codeVerifier: verifier } })
      .then((s) => {
        qc.setQueryData(AI_STATUS_KEY, s);
        toast.success('OpenRouter를 연결했습니다');
        router.replace('/settings#ai');
      })
      .catch((e: Error) => setError(e.message));
  }, [params, qc, router]);
  if (!error) return <LoadingState label="OpenRouter 연결 중…" className="min-h-64" />;
  return (
    <Panel className="mx-auto mt-10 max-w-lg px-5 py-4" data-testid="openrouter-callback-error">
      <h1 className="text-sm font-semibold">OpenRouter 연결 실패</h1>
      <p className="mt-1 text-[13px] text-ink-2">{error}</p>
      <div className="mt-3"><Link href="/settings#ai"><Button>설정으로 돌아가기</Button></Link></div>
    </Panel>
  );
}

export default function OpenRouterCallbackPage() {
  return <Suspense fallback={<LoadingState label="OpenRouter 연결 중…" className="min-h-64" />}><Callback /></Suspense>;
}
