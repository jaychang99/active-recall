'use client';
import { useEffect, useState } from 'react';
import { Label } from '@/components/ui/input';
import { Switch } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { useGlassPrefs } from '@/lib/glass';
import { GLASS_DEFAULTS } from '@/lib/glass-prefs';

function Row({ label, hint, children, id }: { label: string; hint?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <div className="grid gap-2 border-b border-line py-3 last:border-0 sm:grid-cols-[1fr_auto] sm:items-center">
      <div><Label htmlFor={id}>{label}</Label>{hint ? <p className="text-[12px] text-ink-3">{hint}</p> : null}</div>
      <div className="sm:w-56">{children}</div>
    </div>
  );
}

/** Settings → 화면: glass mode rows. Applied at once and kept in this browser, like the theme (not part of the Save button). */
export function GlassSettings() {
  const [prefs, set] = useGlassPrefs();
  const [mounted, setMounted] = useState(false);
  const [lensSupported, setLensSupported] = useState(true);
  useEffect(() => {
    setMounted(true);
    const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands ?? [];
    setLensSupported(brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand)));
  }, []);
  const on = mounted && prefs.enabled;
  const levelText = prefs.level <= 15 ? '유리에 가까움' : prefs.level >= 85 ? '불투명에 가까움' : prefs.level === GLASS_DEFAULTS.level ? '기본 (가운데)' : `${prefs.level}%`;
  return (
    <>
      <Row
        label="글래스 모드 (Liquid Glass)"
        id="glassMode"
        hint="iOS 27의 Liquid Glass 디자인(유리 질감, 가장자리 굴절, 반사광, 움직이는 배경)을 입힙니다. 화면 모양만 바뀌고 기능은 그대로입니다. 바로 적용되며 이 브라우저에만 저장됩니다 (저장 버튼과 무관). 그래픽 연산이 많아 저사양 기기에서는 느려질 수 있습니다."
      >
        <Switch id="glassMode" checked={on} onCheckedChange={(v) => set({ enabled: v })} data-testid="settings-glass-mode" />
      </Row>
      {on ? (
        <>
          <Row label="유리 ↔ 불투명" id="glassLevel" hint="iOS 27 설정 › Liquid Glass 슬라이더와 같습니다. 왼쪽은 맑은 유리, 오른쪽은 뒤가 거의 비치지 않는 불투명한 유리입니다. 가운데가 Apple 기본값입니다.">
            <div className="grid gap-1">
              <input
                id="glassLevel"
                type="range"
                min={0}
                max={100}
                step={1}
                value={prefs.level}
                onChange={(e) => set({ level: Number(e.target.value) })}
                aria-valuetext={levelText}
                data-testid="settings-glass-level"
              />
              <div className="flex items-center justify-between text-[11px] text-ink-3">
                <span>유리</span>
                <span className="tabular">{levelText}</span>
                <span>불투명</span>
              </div>
              {prefs.level !== GLASS_DEFAULTS.level ? (
                <Button size="sm" variant="ghost" className="justify-self-center" onClick={() => set({ level: GLASS_DEFAULTS.level })}>기본값으로</Button>
              ) : null}
            </div>
          </Row>
          <Row
            label="렌즈 굴절"
            id="glassLensing"
            hint={lensSupported ? '유리 가장자리에서 뒤 화면이 렌즈처럼 휘고 색이 살짝 갈라집니다. 가장 무거운 효과입니다.' : '이 브라우저는 굴절 필터를 그리지 못해 반투명 유리로만 표시됩니다 (Chrome·Edge에서 동작).'}
          >
            <Switch id="glassLensing" checked={prefs.lensing} disabled={!lensSupported} onCheckedChange={(v) => set({ lensing: v })} data-testid="settings-glass-lensing" />
          </Row>
          <Row label="움직임 효과" id="glassMotion" hint="배경이 천천히 흐르고 반사광이 포인터(모바일은 기기 기울기)를 따라갑니다. 끄면 배경이 멈추고 빛은 왼쪽 위에 고정됩니다. 시스템의 '동작 줄이기'가 켜져 있으면 항상 멈춥니다.">
            <Switch id="glassMotion" checked={prefs.motion} onCheckedChange={(v) => set({ motion: v })} data-testid="settings-glass-motion" />
          </Row>
        </>
      ) : null}
    </>
  );
}
