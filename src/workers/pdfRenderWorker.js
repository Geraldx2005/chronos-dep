// Renders one page-chunk of coupons to PDF bytes off the main thread.
// @react-pdf/renderer's browser build decodes images/fonts via fetch and pure-JS
// parsers (no canvas/DOM), so it runs fine inside a Web Worker.
//
// Uses React.createElement instead of JSX — see PDFDoc.js for why.

import { Buffer } from "buffer";
self.Buffer = self.Buffer || Buffer;

import { createElement as h } from "react";
import { pdf } from "@react-pdf/renderer";
import PDFDoc from "../pdf/PDFDoc.js";

self.onmessage = async (e) => {
  const { id, payload } = e.data;

  try {
    const {
      coupons,
      qrList,
      layoutValues,
      pageOffset,
      totalSheets,
      totalLabels,
      code,
      lot,
      job,
    } = payload;

    const blob = await pdf(
      h(PDFDoc, {
        coupons,
        qrList,
        values: layoutValues,
        pageOffset,
        totalSheets,
        totalLabels,
        code,
        lot,
        job,
      })
    ).toBlob();

    const buffer = await blob.arrayBuffer();
    self.postMessage({ id, result: buffer }, [buffer]);
  } catch (err) {
    self.postMessage({ id, error: err.message || String(err) });
  }
};
