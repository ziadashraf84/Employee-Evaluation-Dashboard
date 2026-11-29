import { useState } from 'react';
import { Download, FileText, Printer, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { downloadText } from '@/lib/perf';
import { requestPrint, trackEvent } from '@/lib/analytics';

type Props = { getCsv: () => string; fileName: string; periodLabel: string; disabled?: boolean; docLabel?: string; docTitle?: string };

export function ExportActions({ getCsv, fileName, periodLabel, disabled, docLabel = 'report', docTitle = 'Monthly performance report' }: Props) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const documentType = docLabel === 'schedule' ? 'schedule' : 'report';

  const download = () => {
    downloadText(getCsv(), fileName);
    trackEvent('export_requested', { document_type: documentType, format: 'csv' });
    toast({ title: 'CSV file downloaded', description: fileName });
  };

  const share = async () => {
    const file = new File([getCsv()], fileName, { type: 'text/csv' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: `${docTitle}: ${periodLabel}`, text: `${docTitle}: ${periodLabel}` });
        trackEvent('share_completed', { document_type: documentType, method: 'native' });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    setOpen(true);
    trackEvent('share_fallback_shown', { document_type: documentType });
  };

  return (
    <div className="no-print flex flex-wrap gap-1.5">
      <Button variant="outline" size="sm" onClick={() => requestPrint(documentType)} disabled={disabled} data-testid="button-print">
        <Printer className="size-4" /> Print
      </Button>
      <Button variant="outline" size="sm" onClick={() => requestPrint(documentType, 'pdf')} disabled={disabled} data-testid="button-pdf" title="Opens the print dialog. Choose Save as PDF as the destination.">
        <FileText className="size-4" /> PDF via print
      </Button>
      <Button variant="outline" size="sm" onClick={download} disabled={disabled} data-testid="button-csv">
        <Download className="size-4" /> CSV
      </Button>
      <Button size="sm" onClick={share} disabled={disabled} data-testid="button-share">
        <Share2 className="size-4" /> Share
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader >
            <DialogTitle>Share {docLabel}</DialogTitle>
            <DialogDescription>
              Your browser cannot share files directly. Download the {docLabel} file, then attach it to an email or chat.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border bg-secondary px-3 py-2 text-sm">
            <div className="num font-medium" data-testid="text-share-filename">{fileName}</div>
            <div className="text-[12px] text-muted-foreground">Period: {periodLabel} · UTF-8 CSV, opens in Excel</div>
          </div>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button onClick={() => { download(); setOpen(false); }} data-testid="button-share-download"><Download className="size-4" /> Download file</Button>
            <Button variant="outline" onClick={() => setOpen(false)} data-testid="button-share-close">Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
