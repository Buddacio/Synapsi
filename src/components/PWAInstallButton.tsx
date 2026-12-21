import React, { useState } from 'react';
import { Download, Monitor, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Suppress button automatically once running as an installed standalone desktop/mobile app
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className="w-full px-3 py-2 rounded-lg text-xs font-semibold border border-blue-200 dark:border-blue-900 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-950/70 transition-colors flex items-center justify-center gap-2"
        title="Installa Synapsi come applicazione desktop sul tuo PC o dispositivo"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        Installa App su PC
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {isIOS ? (
                  <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                ) : (
                  <Monitor className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                )}
                <h3
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {isIOS ? 'Installa su iPhone / iPad' : 'Installa Synapsi come App Desktop'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {isIOS ? (
                <>
                  <p>
                    1. Tocca il pulsante <strong>Condividi</strong> nella barra di Safari.
                  </p>
                  <p>
                    2. Scorri verso il basso e seleziona <strong>Aggiungi alla schermata Home</strong>.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    Per installare Synapsi sul tuo portatile con icona sul Desktop e finestra dedicata (come un programma nativo):
                  </p>
                  <ol className="list-decimal list-inside space-y-2 text-slate-700 dark:text-slate-200">
                    <li>
                      Apri l&apos;app direttamente in una scheda di <strong>Google Chrome</strong> o{' '}
                      <strong>Microsoft Edge</strong> (fuori dall&apos;anteprima integrata).
                    </li>
                    <li>
                      Clicca sull&apos;icona <strong>Installa Synapsi</strong> a destra nella barra degli indirizzi (oppure nel menu del browser: <em>App &rarr; Installa Synapsi</em>).
                    </li>
                    <li>
                      Conferma su <strong>Installa</strong>: troverai subito l&apos;icona sul Desktop e nel menu Start.
                    </li>
                  </ol>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                    I tuoi progetti e la lavagna restano salvati in locale sul PC e funzionano anche offline; le funzioni AI restano attive quando sei connesso.
                  </p>
                </>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity"
              >
                Ho capito
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Modalità Offline — Mappe e lavagne locali attive</span>
    </div>
  );
};
