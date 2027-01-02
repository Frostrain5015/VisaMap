// Canvas must use the same self-hosted Chinese faces as the DOM. Keep the
// small existing subset first, then lazily resolve missing glyphs from
// Traditional and Simplified Chinese regional subsets.
export const mapFontStack =
  '"AtlasSC","Noto Sans TC Variable","Noto Sans SC Variable",Voyage,sans-serif';
