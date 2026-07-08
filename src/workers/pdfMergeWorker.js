// Merges the per-chunk PDF buffers and draws trim marks off the main thread.
// pdf-lib is pure JS with no DOM dependency, so this is safe in a worker.

import mergePDFBuffers from "../utils/mergePDFBuffers";
import { addTrimMarksToPDF } from "../utils/TrimMarksPDFLib";

self.onmessage = async (e) => {
  const { id, payload } = e.data;

  try {
    const { buffers, layoutValues } = payload;
    const merged = await mergePDFBuffers(buffers);
    const trimmed = await addTrimMarksToPDF(merged, layoutValues);

    // Uint8Array from pdf-lib may be a view into a larger buffer — slice to
    // get an exact, zero-offset ArrayBuffer before transferring it.
    const buffer = trimmed.buffer.slice(
      trimmed.byteOffset,
      trimmed.byteOffset + trimmed.byteLength
    );

    self.postMessage({ id, result: buffer }, [buffer]);
  } catch (err) {
    self.postMessage({ id, error: err.message || String(err) });
  }
};
