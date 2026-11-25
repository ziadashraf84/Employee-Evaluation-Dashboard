import { useState } from 'react';
import { Download, FileText, Printer, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { downloadText } from '@/lib/perf';

type Props = { getCsv: () => string; fileName: string; periodLabel: string; disabled?: boolean };

export function ExportActions({ getCsv, fileName, periodLabel, disabled }: Props) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);

  const download = () => {
    downloadText(getCsv(), fileName);
    toast({ title: 'تم تنزيل ملف CSV', description: fileName });
  };

  const share = async () => {
    const file = new File([getCsv()], fileName, { type: 'text/csv' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: `تقرير الأداء — ${periodLabel}`, text: `تقرير الأداء الشهري: ${periodLabel}` });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    setOpen(true);
  };

  return (
    <div className="no-print flex flex-wrap gap-1.5">
      <Button variant="outline" size="sm" onClick={() => window.print()} disabled={disabled} data-testid="button-print">
        <Printer className="size-4" /> طباعة
      </Button>
      <Button variant="outline" size="sm" onClick={() => window.print()} disabled={disabled} data-testid="button-pdf" title="يفتح نافذة الطباعة، اختر «حفظ بصيغة PDF» كوجهة">
        <FileText className="size-4" /> PDF عبر الطباعة
      </Button>
      <Button variant="outline" size="sm" onClick={download} disabled={disabled} data-testid="button-csv">
        <Download className="size-4" /> CSV
      </Button>
      <Button size="sm" onClick={share} disabled={disabled} data-testid="button-share">
        <Share2 className="size-4" /> مشاركة
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent dir="rtl" className="text-right">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>مشاركة التقرير</DialogTitle>
            <DialogDescription>
              متصفحك لا يدعم مشاركة الملفات مباشرة. نزّل ملف التقرير ثم أرفقه في البريد أو المحادثة.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border bg-secondary px-3 py-2 text-sm">
            <div className="num font-medium" data-testid="text-share-filename">{fileName}</div>
            <div className="text-[12px] text-muted-foreground">الفترة: {periodLabel} · CSV بترميز UTF-8 يفتح في Excel</div>
          </div>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button onClick={() => { download(); setOpen(false); }} data-testid="button-share-download"><Download className="size-4" /> تنزيل الملف</Button>
            <Button variant="outline" onClick={() => setOpen(false)} data-testid="button-share-close">إغلاق</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
