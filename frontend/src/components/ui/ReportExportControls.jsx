import React, { useState, useRef, useEffect } from 'react';
import { FileText, FileSpreadsheet, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from './Button';

/**
 * Reusable PDF & Excel export action bar.
 * - Prevents duplicate concurrent export requests.
 * - Disables buttons when valid data is unavailable.
 * - Shows loading state and concise success/error feedback.
 */
export function ReportExportControls({
  onExportPdf,
  onExportExcel,
  disabled = false,
  disabledReason = '',
  size = 'sm',
  className = '',
}) {
  const [exportingType, setExportingType] = useState(null); // 'pdf' | 'excel' | null
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error', message: string }
  const isMountedRef = useRef(true);
  const timerRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const runExport = async (type, handler) => {
    if (disabled || exportingType || typeof handler !== 'function') return;
    if (timerRef.current) clearTimeout(timerRef.current);

    setExportingType(type);
    setFeedback(null);
    try {
      const filename = await handler();
      if (!isMountedRef.current) return;
      setFeedback({
        type: 'success',
        message: filename ? `Downloaded ${filename}` : `${type.toUpperCase()} report downloaded.`,
      });
      timerRef.current = setTimeout(() => {
        if (isMountedRef.current) setFeedback(null);
      }, 4500);
    } catch (err) {
      if (!isMountedRef.current) return;
      setFeedback({
        type: 'error',
        message: err?.message || `Failed to generate ${type.toUpperCase()} report.`,
      });
    } finally {
      if (isMountedRef.current) {
        setExportingType(null);
      }
    }
  };

  const isBusy = exportingType !== null;

  return (
    <div className={`flex flex-col items-start sm:items-end gap-1.5 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size={size}
          disabled={disabled || isBusy}
          title={disabled && disabledReason ? disabledReason : 'Download structured PDF report'}
          onClick={() => runExport('pdf', onExportPdf)}
          className="text-xs"
        >
          {exportingType === 'pdf' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" />
          ) : (
            <FileText className="h-3.5 w-3.5 text-rose-600" />
          )}
          <span>{exportingType === 'pdf' ? 'Generating PDF...' : 'Download PDF'}</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size={size}
          disabled={disabled || isBusy}
          title={disabled && disabledReason ? disabledReason : 'Download formatted Excel (.xlsx) workbook'}
          onClick={() => runExport('excel', onExportExcel)}
          className="text-xs"
        >
          {exportingType === 'excel' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" />
          ) : (
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
          )}
          <span>{exportingType === 'excel' ? 'Generating Excel...' : 'Download Excel'}</span>
        </Button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-1.5 text-[11px] font-medium ${
            feedback.type === 'error' ? 'text-rose-600' : 'text-emerald-700'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="max-w-xs truncate">{feedback.message}</span>
        </div>
      )}
    </div>
  );
}
