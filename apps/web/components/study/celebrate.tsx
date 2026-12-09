'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import { toast } from 'sonner';
import { api, type Settings } from '@/lib/api';
import { burstConfetti } from '@/lib/confetti';
import { useSettings } from '@/components/layout/settings-context';

/**
 * 정답 빵빠레: a silent confetti burst when an auto-graded answer comes back correct
 * (Settings → 화면 → 정답 빵빠레, on by default). The very first burst on an account also asks once
 * whether to keep it, and says it can be changed in Settings at any time.
 */
export function useCelebrateCorrect() {
  const { settings, loaded } = useSettings();
  const qc = useQueryClient();
  const introShown = useRef(false);

  const patch = useCallback(async (p: Partial<Settings>) => {
    const next = await api<Settings>('/settings', { method: 'PATCH', json: p });
    qc.setQueryData(['settings'], next);
    return next;
  }, [qc]);

  return useCallback(() => {
    if (!settings.celebrateCorrect) return;
    if (!burstConfetti()) return;
    if (!loaded || settings.celebrateIntroSeen || introShown.current) return;
    introShown.current = true;
    // Mark it seen as soon as it is shown: ignoring the prompt keeps the default (on) and it never asks again.
    patch({ celebrateIntroSeen: true }).catch(() => { introShown.current = false; });
    toast('정답이면 빵빠레가 터져요', {
      id: 'celebrate-intro',
      description: '계속 켜둘까요? 설정 → 화면 → 「정답 빵빠레」에서 언제든 바꿀 수 있습니다.',
      duration: 20_000,
      action: { label: '계속 켜두기', onClick: () => toast.success('빵빠레를 계속 켜둡니다') },
      cancel: {
        label: '끄기',
        onClick: () => {
          patch({ celebrateCorrect: false, celebrateIntroSeen: true })
            .then(() => toast('빵빠레를 껐습니다', { description: '설정 → 화면에서 다시 켤 수 있습니다.' }))
            .catch((e: Error) => toast.error('설정 저장 실패', { description: e.message }));
        },
      },
    });
  }, [settings.celebrateCorrect, settings.celebrateIntroSeen, loaded, patch]);
}
