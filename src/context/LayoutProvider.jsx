// src/context/LayoutProvider.jsx
import { createContext, useContext, useState, useMemo } from "react";

const LayoutContext = createContext();

export const LayoutProvider = ({ children }) => {
  // Units
  const [paperUnit, setPaperUnit] = useState("mm");
  const [couponUnit, setCouponUnit] = useState("mm");

  // Papers
  const [paperWidthPt, setPaperWidthPt] = useState(0);
  const [paperHeightPt, setPaperHeightPt] = useState(0);

  // Coupons
  const [couponWidthPt, setCouponWidthPt] = useState(0);
  const [couponHeightPt, setCouponHeightPt] = useState(0);

  // Orientation
  const [orientation, setOrientation] = useState("portrait");

  // Font scaling
  const [fontScale, setFontScale] = useState(1);

  // Margins
  const [rightMargin, setRightMargin] = useState(0);
  const [leftMargin, setLeftMargin] = useState(0);
  const [topMargin, setTopMargin] = useState(0);
  const [bottomMargin, setBottomMargin] = useState(0);

  // Gaps
  const MM_TO_PT = 2.834645669;

  const [gapXPt, setGapXPt] = useState(0 * MM_TO_PT);
  const [gapYPt, setGapYPt] = useState(0 * MM_TO_PT);

  const [userMarginOverride, setUserMarginOverride] = useState(false);

  // Tells SizeConfigPanel that a preset updated sizes
  const [presetUpdate, setPresetUpdate] = useState(false);

  // Memoized so consumers only re-render when a value they actually read
  // changes, instead of on every state update anywhere in this provider
  // (setState setters are stable across renders, so `set` only needs to
  // be built once).
  const values = useMemo(
    () => ({
      paperUnit,
      couponUnit,
      paperWidthPt,
      paperHeightPt,
      couponWidthPt,
      couponHeightPt,
      orientation,
      fontScale,
      rightMargin,
      leftMargin,
      topMargin,
      bottomMargin,
      userMarginOverride,
      presetUpdate,
      gapXPt,
      gapYPt,
    }),
    [
      paperUnit,
      couponUnit,
      paperWidthPt,
      paperHeightPt,
      couponWidthPt,
      couponHeightPt,
      orientation,
      fontScale,
      rightMargin,
      leftMargin,
      topMargin,
      bottomMargin,
      userMarginOverride,
      presetUpdate,
      gapXPt,
      gapYPt,
    ]
  );

  const set = useMemo(
    () => ({
      setPaperUnit,
      setCouponUnit,
      setPaperWidthPt,
      setPaperHeightPt,
      setCouponWidthPt,
      setCouponHeightPt,
      setOrientation,
      setFontScale,
      setRightMargin,
      setLeftMargin,
      setTopMargin,
      setBottomMargin,
      setUserMarginOverride,
      setPresetUpdate,
      setGapXPt,
      setGapYPt,
    }),
    []
  );

  const layout = useMemo(() => ({ values, set }), [values, set]);

  return (
    <LayoutContext.Provider value={layout}>
      {children}
    </LayoutContext.Provider>
  );
};

export const useLayout = () => useContext(LayoutContext);
