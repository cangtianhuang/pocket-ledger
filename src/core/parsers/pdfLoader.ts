export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
}

let workerInitialized = false;

export async function extractPdfPages(buffer: ArrayBuffer): Promise<PdfTextItem[][]> {
  const nodeProc = (globalThis as { process?: { versions?: { node?: string } } }).process;
  const isNodeEnv = Boolean(nodeProc?.versions?.node) && typeof window === 'undefined';

  let pdfjsLib: typeof import('pdfjs-dist');
  if (isNodeEnv) {
    const legacyId = 'pdfjs-dist/legacy/build/pdf.mjs';
    pdfjsLib = (await import(/* @vite-ignore */ legacyId)) as unknown as typeof import('pdfjs-dist');
  } else {
    pdfjsLib = await import('pdfjs-dist');
    if (!workerInitialized) {
      try {
        if (import.meta.env.VITE_STANDALONE === 'true') {
          const { default: StandalonePdfWorker } = await import(
            'pdfjs-dist/build/pdf.worker.min.mjs?worker&inline'
          );
          pdfjsLib.GlobalWorkerOptions.workerPort = new StandalonePdfWorker();
        } else {
          const { default: PdfWorker } = await import('pdfjs-dist/build/pdf.worker.min.mjs?worker');
          pdfjsLib.GlobalWorkerOptions.workerPort = new PdfWorker();
        }
      } catch {
        // Fallback to main-thread fake worker if Blob/module worker is blocked (e.g. file:// origin)
      }
      workerInitialized = true;
    }
  }

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    verbosity: 0,
  });

  const doc = await loadingTask.promise;
  const pages: PdfTextItem[][] = [];

  try {
    for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
      const page = await doc.getPage(pageNo);
      const content = await page.getTextContent();
      const items: PdfTextItem[] = [];
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const text = item.str;
        if (!text || !text.trim()) continue;
        items.push({
          str: text,
          x: item.transform[4],
          y: item.transform[5],
          width: item.width ?? 0,
        });
      }
      pages.push(items);
    }
  } finally {
    await (doc as { destroy?: () => Promise<void> }).destroy?.();
    await (loadingTask as { destroy?: () => Promise<void> }).destroy?.();
  }

  return pages;
}
