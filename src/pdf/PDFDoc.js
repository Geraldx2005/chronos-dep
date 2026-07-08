// src/pdf/PDFDoc.js
//
// Written with React.createElement instead of JSX on purpose — this module
// runs inside the PDF render Web Worker, and Vite/OXC's dev-mode Fast Refresh
// transform injects window-referencing boilerplate into JSX files, which
// throws in a worker (no `window` global). See TokenTemplate.js for the same
// note.
import { createElement as h } from "react";
import { Document, Page, View, Text } from "@react-pdf/renderer";
import TokenTemplate from "./TokenTemplate";

export const split = (arr, size) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

export const calculatePerPage = (values) => {
  const {
    paperWidthPt,
    paperHeightPt,
    couponWidthPt,
    couponHeightPt,
    leftMargin,
    rightMargin,
    topMargin,
    bottomMargin,
    gapXPt,
    gapYPt,
  } = values;

  const usableW = paperWidthPt - leftMargin - rightMargin;
  const usableH = paperHeightPt - topMargin - bottomMargin;

  const cols = Math.floor((usableW + gapXPt) / (couponWidthPt + gapXPt));
  const rows = Math.floor((usableH + gapYPt) / (couponHeightPt + gapYPt));

  return cols * rows;
};

const headerText = (lot, code, totalLabels, job, sheetNumber, totalSheets) => [
  "Lot: ",
  lot,
  " | ",
  code,
  " | Qty: ",
  totalLabels,
  " | SKU No: ",
  job,
  " | Sheet ",
  sheetNumber,
  "/",
  totalSheets,
];

const PDFDoc = ({
  coupons,
  qrList,
  values,
  pageOffset,
  totalSheets,
  totalLabels,
  code,
  lot,
  job,
}) => {
  const {
    paperWidthPt,
    paperHeightPt,
    couponWidthPt,
    couponHeightPt,
    leftMargin,
    rightMargin,
    topMargin,
    bottomMargin,
    fontScale,
    gapXPt,
    gapYPt,
  } = values;

  const usableW = paperWidthPt - leftMargin - rightMargin;
  const usableH = paperHeightPt - topMargin - bottomMargin;

  const columns = Math.max(
    1,
    Math.floor((usableW + gapXPt) / (couponWidthPt + gapXPt))
  );

  const rows = Math.max(
    1,
    Math.floor((usableH + gapYPt) / (couponHeightPt + gapYPt))
  );

  const perPage = columns * rows;

  const pages = [];
  for (let i = 0; i < coupons.length; i += perPage) {
    pages.push(coupons.slice(i, i + perPage));
  }

  return h(
    Document,
    null,
    pages.map((pageCoupons, pIndex) => {
      const sheetNumber = pageOffset + pIndex + 1;

      return h(
        Page,
        {
          key: pIndex,
          size: { width: paperWidthPt, height: paperHeightPt },
          style: { position: "relative" },
        },
        h(
          View,
          {
            style: {
              position: "absolute",

              // container = full top margin band
              top: 0,
              height: topMargin,

              // anchored to paper edge
              right: rightMargin,

              width: paperWidthPt,

              display: "flex",
              justifyContent: "center",
              alignItems: "flex-end",
            },
          },
          h(
            Text,
            {
              style: {
                fontSize: 18,
                color: "#000",
                textAlign: "right",
                fontWeight: 700,
                paddingBottom: 4,
              },
            },
            ...headerText(lot, code, totalLabels, job, sheetNumber, totalSheets)
          )
        ),
        h(
          View,
          {
            style: {
              position: "absolute",

              // container = full top margin band
              bottom: 0,
              height: bottomMargin,

              // anchored to paper edge
              left: leftMargin,

              width: paperWidthPt,

              display: "flex",
              justifyContent: "center",
              alignItems: "flex-start",
            },
          },
          h(
            Text,
            {
              style: {
                fontSize: 18,
                color: "#000",
                textAlign: "left",
                fontWeight: 700,
                paddingTop: 4,
              },
            },
            ...headerText(lot, code, totalLabels, job, sheetNumber, totalSheets)
          )
        ),
        pageCoupons.map((coupon, i) => {
          const globalIndex = pIndex * perPage + i;
          const row = Math.floor(i / columns);
          const col = i % columns;

          const x = leftMargin + col * (couponWidthPt + gapXPt);
          const y = topMargin + row * (couponHeightPt + gapYPt);

          const qrObj = qrList[globalIndex] || {};

          return h(
            View,
            {
              key: i,
              style: {
                position: "absolute",
                left: x,
                top: y,
                width: couponWidthPt,
                height: couponHeightPt,
              },
            },
            h(TokenTemplate, {
              coupon,
              qrCode: qrObj.mainQr,
              internalQr: qrObj.internalQr,
              couponWidthPt,
              couponHeightPt,
              fontSize: 5 * fontScale,
            })
          );
        })
      );
    })
  );
};

export default PDFDoc;
