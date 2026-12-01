import React from 'react';
const el = (tag) => ({ children, ...p }) => { const { strokeWidth, strokeLinecap, strokeLinejoin, viewBox, ...rest } = p; return React.createElement(tag, { ...rest, viewBox, strokeWidth, strokeLinecap, strokeLinejoin }, children); };
const Svg = el('svg');
export default Svg;
export const Path = el('path'); export const Circle = el('circle'); export const Rect = el('rect'); export const Line = el('line'); export const Polyline = el('polyline');
