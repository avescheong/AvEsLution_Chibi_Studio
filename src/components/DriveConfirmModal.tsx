import { useEffect, useRef } from 'react';
import { CloudUpload, X } from 'lucide-react';
import { playUiClick } from '../utils/sfx';

export interface DriveConfirmPayload {
  title: string;
  description: string;
  targetPath: string;
  affectedItems: string[];
  confirmLabel: string;
  onConfirm: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

interface DriveConfirmModalProps {
  request: DriveConfirmPayload | null;
  onCancel: () => void;
}

/**
 * Explicit user confirmation dialog required before writing, updating, or
 * uploading studio episodes or renders to Google Drive.
 * Built on native top-layer `<dialog>` (`showModal()` + `closedby="any"`).
 */
export function DriveConfirmModal({ request, onCancel }: DriveConfirmModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (request) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
    return () => {
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [request]);

  if (!request) return null;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="drive-confirm-title"
      data-testid="drive-confirm-modal"
      onCancel={(e) => {
        e.preventDefault();
        playUiClick('soft');
        onCancel();
      }}
      onClose={() => {
        if (request) onCancel();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          playUiClick('soft');
          onCancel();
        }
      }}
      className="studio-dialog m-auto w-[min(28rem,calc(100vw-2rem))] overflow-visible"
    >
      <div className="w-full rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-slate-950 dark:text-slate-50">
            <CloudUpload className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            <h2 id="drive-confirm-title" className="font-display text-sm font-bold">
              {request.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onCancel();
            }}
            aria-label="Cancel Google Drive update"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300">
          <p className="leading-relaxed">{request.description}</p>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
            <div className="font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100">
              Destination: {request.targetPath}
            </div>
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400 list-disc pl-4">
              {request.affectedItems.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-slate-900/40 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onCancel();
            }}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancel
          </button>
          {request.secondaryLabel && request.onSecondary && (
            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                request.onSecondary?.();
              }}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer"
            >
              {request.secondaryLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              playUiClick('confirm');
              request.onConfirm();
            }}
            className="px-4 py-2 text-xs font-bold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 cursor-pointer"
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
