import { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          compact
            ? 'min-h-[40px] px-3 py-1.5 rounded-lg bg-[#C5A059] text-[#0B0B0D] text-xs font-semibold flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap'
            : 'w-full min-h-[42px] px-3.5 py-2 rounded-lg bg-[#C5A059] text-[#0B0B0D] text-xs font-semibold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Instalar aplicativo</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'min-h-[40px] px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap'
              : 'w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-neutral-700 text-neutral-200 text-xs font-medium flex items-center justify-center gap-2 hover:border-[#C5A059] cursor-pointer whitespace-nowrap'
          }
        >
          <Smartphone className="w-4 h-4 text-[#C5A059] shrink-0" />
          <span>Instalar no iPhone</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 p-6 space-y-4 text-neutral-950 dark:text-white">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xl font-semibold">Instalar CAPELLI no iOS</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fechar"
                  className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="text-sm text-neutral-600 dark:text-neutral-300 space-y-2 list-decimal pl-4">
                <li>
                  Toque no botão <strong>Compartilhar</strong> na barra do Safari.
                </li>
                <li>
                  Role as opções e toque em <strong>Adicionar à Tela de Início</strong>.
                </li>
                <li>
                  Confirme tocando em <strong>Adicionar</strong>.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-10 rounded-lg bg-[#0B0B0D] dark:bg-[#C5A059] text-white dark:text-[#0B0B0D] text-sm font-medium cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-5 left-4 z-50 flex items-center gap-2 rounded-lg bg-[#0B0B0D] border border-[#C5A059]/60 px-3.5 py-2 text-xs font-medium text-[#D6B87A] shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Modo offline — usando dados salvos no dispositivo</span>
    </div>
  );
}
