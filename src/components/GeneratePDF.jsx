import { useState, useEffect, useRef } from "react";
import { useLayout } from "../context/LayoutProvider";
import ProgressBar from "../utils/ProgressBar";
import { useRefresh } from "../context/RefreshContext";
import Toast from "../utils/Toast";
import { split, calculatePerPage } from "../pdf/PDFDoc";
import { getQrPool, getRenderPool, getMergePool } from "../workers/pdfWorkers";

import { AnimatePresence, motion } from "framer-motion";

// COUPON GAPS (print units: points)

function computeAutoMargins(layout) {
  const {
    paperWidthPt,
    paperHeightPt,
    couponWidthPt,
    couponHeightPt,
  } = layout.values;

  if (!paperWidthPt || !paperHeightPt || !couponWidthPt || !couponHeightPt)
    return;

  const { gapXPt, gapYPt } = layout.values;

  const cols = Math.floor(
    (paperWidthPt + gapXPt) / (couponWidthPt + gapXPt)
  );

  const rows = Math.floor(
    (paperHeightPt + gapYPt) / (couponHeightPt + gapYPt)
  );

  const usedW =
    cols * couponWidthPt + Math.max(0, cols - 1) * gapXPt;

  const usedH =
    rows * couponHeightPt + Math.max(0, rows - 1) * gapYPt;


  let marginX = Math.max(0, (paperWidthPt - usedW) / 2);
  let marginY = Math.max(0, (paperHeightPt - usedH) / 2);

  marginX -= paperWidthPt * 0.00008;
  marginY -= paperHeightPt * 0.00008;

  if (!layout.values.userMarginOverride) {
    layout.set.setLeftMargin(marginX);
    layout.set.setRightMargin(marginX);
    layout.set.setTopMargin(marginY);
    layout.set.setBottomMargin(marginY);
  }
}

// How many QR codes to hand to a single worker in one message — keeps
// postMessage overhead low without making any one task too chunky.
const QR_BATCH_SIZE = 64;

// Debounce PDF (re)generation so rapid layout tweaks (e.g. holding a margin
// spinner, fast typing) don't kick off a full render+merge pass per change —
// only the pass following the last change in this window actually runs.
const GENERATION_DEBOUNCE_MS = 250;

export default function GeneratePDF({ coupons, jobMeta, error }) {
  const { resetSignal } = useRefresh();

  const qrListRef = useRef([]);
  // [{ mainQr, internalQr }]
  const [pdfBlob, setPdfBlob] = useState(null);

  const [isReady, setIsReady] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);

  const [phase, setPhase] = useState("qr");

  const [showToast, setShowToast] = useState(false);
  const [toastMsg, setToastMsg] = useState("");

  const layout = useLayout();

  // Each async pipeline gets its own staleness token. They must be separate:
  // the QR effect and the PDF effect both list `coupons` as a dependency, so
  // uploading a file fires both in the same commit — sharing one counter
  // would let the PDF effect's incidental re-fire invalidate the QR effect's
  // in-flight run before its worker even responds.
  const qrRunIdRef = useRef(0);
  const genRunIdRef = useRef(0);

  useEffect(() => {
    qrRunIdRef.current++;
    genRunIdRef.current++;
    setProgress(0);
    setPhase("qr");
    setPdfBlob(null);
    qrListRef.current = []; // reset
    setIsReady(false);
    setIsGenerating(false);
  }, [resetSignal]);

  useEffect(() => {
    computeAutoMargins(layout);
  }, [
    layout.values.paperWidthPt,
    layout.values.paperHeightPt,
    layout.values.couponWidthPt,
    layout.values.couponHeightPt,
    layout.values.gapXPt,
    layout.values.gapYPt,
    layout.values.userMarginOverride,
  ]);

  // QR GENERATION — parallelized across a pool of Web Workers instead of
  // one sequential await-per-coupon loop on the main thread.
  useEffect(() => {
    const runId = ++qrRunIdRef.current;

    const run = async () => {
      if (!coupons.length) return;

      setProgress(0);
      setPhase("qr");

      const pool = getQrPool();
      const total = coupons.length;
      const results = new Array(total);
      let completed = 0;

      const items = coupons.map((coupon, index) => {
        const qrValue =
          coupon.qrCode !== undefined ? coupon.qrCode : coupon["Code URL"];

        const mainValue =
          qrValue !== undefined && qrValue !== null && qrValue !== ""
            ? qrValue.toString()
            : null;

        const internalValue = coupon["Internal Code"]
          ? coupon["Internal Code"].toString()
          : null;

        return { index, mainValue, internalValue };
      });

      const batches = split(items, QR_BATCH_SIZE);

      await Promise.all(
        batches.map((batchItems) =>
          pool.run({ items: batchItems }).then((batchResults) => {
            if (qrRunIdRef.current !== runId) return;

            for (const { index, mainQr, internalQr } of batchResults) {
              results[index] = { mainQr, internalQr };
            }

            completed += batchResults.length;
            setProgress(Math.round((completed / total) * 50));
          })
        )
      );

      if (qrRunIdRef.current !== runId) return;

      qrListRef.current = results;
      setProgress(50);
      setIsReady(true);
    };

    run();
  }, [coupons]);

  // PAGE GENERATION + MERGING — each page-chunk is rendered to PDF bytes in
  // its own worker (parallel), then merged + trim-marked in a dedicated
  // worker, keeping the main thread free the whole time.
  useEffect(() => {
    const runId = ++genRunIdRef.current;

    const run = async () => {
      if (!isReady || qrListRef.current.length !== coupons.length) return;

      setIsGenerating(true);
      setPhase("pdf");

      const values = layout.values;
      const perPage = calculatePerPage(values);
      const couponPages = split(coupons, perPage);
      const qrPages = split(qrListRef.current, perPage);
      const totalSheets = couponPages.length;

      const renderPool = getRenderPool();
      const buffers = new Array(couponPages.length);
      let completed = 0;

      let globalPageOffset = 0;
      const pageOffsets = couponPages.map((chunk) => {
        const offset = globalPageOffset;
        globalPageOffset += Math.ceil(chunk.length / perPage);
        return offset;
      });

      await Promise.all(
        couponPages.map((chunkCoupons, i) =>
          renderPool
            .run({
              coupons: chunkCoupons,
              qrList: qrPages[i],
              layoutValues: values,
              pageOffset: pageOffsets[i],
              totalSheets,
              totalLabels: coupons.length,
              code: jobMeta.code,
              lot: jobMeta.lot,
              job: jobMeta.job,
            })
            .then((buffer) => {
              if (genRunIdRef.current !== runId) return;

              buffers[i] = buffer;
              completed += 1;
              setProgress(50 + Math.round((completed / couponPages.length) * 40));
            })
        )
      );

      if (genRunIdRef.current !== runId) return;

      setPhase("merge");
      setProgress(95);

      const mergedBuffer = await getMergePool().run({
        buffers,
        layoutValues: values,
      });

      if (genRunIdRef.current !== runId) return;

      setPdfBlob(new Blob([mergedBuffer], { type: "application/pdf" }));

      setProgress(100);
      setIsGenerating(false);

      setToastMsg("PDF Generated!");
      setShowToast(true);
    };

    const timer = setTimeout(run, GENERATION_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [isReady, coupons, layout.values]);

  if (!coupons.length || error) return null;

  const getOutputFileName = () => {
    const code = jobMeta?.code || "OUTPUT";
    const count = coupons.length;

    const lot = jobMeta?.lot ? `Lot ${jobMeta.lot}` : null;
    const job = jobMeta?.job ? `Job ${jobMeta.job}` : null;

    const extra =
      lot || job
        ? ` ( ${[lot, job].filter(Boolean).join(", ")} )`
        : "";

    return `${code} (${count})${extra}.pdf`;
  };


  return (
    <div className="w-full flex flex-col items-center gap-4 bg-nero-800 p-2.5">
      <AnimatePresence mode="wait">
        {(phase === "qr" || phase === "pdf" || phase === "merge") && (
          <ProgressBar progress={progress} phase={phase} />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {pdfBlob && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <button
              className="w-48 h-8 flex items-center justify-center px-4 py-2 text-sm font-medium rounded-md text-white bg-denim-600 hover:bg-denim-700 active:scale-95 transition-all"
              onClick={() => {
                const url = URL.createObjectURL(pdfBlob);
                const a = document.createElement("a");
                a.href = url;
                a.download = getOutputFileName();
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              Download
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <Toast
        message={toastMsg}
        show={showToast}
        onClose={() => setShowToast(false)}
      />
    </div>
  );
}
