'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { SessionProvider } from 'next-auth/react';
import { useState } from 'react';
import { Toaster } from 'sonner';
import { ShortcutProvider } from '@/lib/shortcuts/provider';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SettingsProvider } from '@/components/layout/settings-context';
import { PwaProvider } from '@/components/layout/pwa';
import { BrowserTheme } from '@/components/layout/browser-theme';
import { RequestFeedback } from '@/components/layout/request-feedback';
import { ZoomGuard } from '@/components/layout/zoom-guard';
import { GlassEngine } from '@/components/glass/glass-engine';

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5_000, refetchOnWindowFocus: false } } }));
  return (
    <SessionProvider refetchOnWindowFocus={false}>
      <QueryClientProvider client={client}>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
          <BrowserTheme />
          <GlassEngine />
          <ZoomGuard />
          <RequestFeedback />
          <SettingsProvider>
            <PwaProvider>
              <ShortcutGate>
                <TooltipProvider>{children}</TooltipProvider>
              </ShortcutGate>
            </PwaProvider>
          </SettingsProvider>
          <Toaster position="bottom-right" richColors closeButton />
        </ThemeProvider>
      </QueryClientProvider>
    </SessionProvider>
  );
}

function ShortcutGate({ children }: { children: React.ReactNode }) {
  // Settings are read lazily; shortcuts stay enabled until settings say otherwise.
  return <ShortcutProvider>{children}</ShortcutProvider>;
}
