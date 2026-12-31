import React from 'react';

type SvgProps = {
  children?: React.ReactNode;
  width?: number | string;
  height?: number | string;
  viewBox?: string;
  fill?: string;
  stroke?: string;
  testID?: string;
  [key: string]: unknown;
};

const Svg = ({ children, width, height, viewBox, fill, stroke, testID }: SvgProps) => (
  <svg data-testid={testID} width={width} height={height} viewBox={viewBox} fill={fill} stroke={stroke}>
    {children}
  </svg>
);

export const Path = ({ d, fill, stroke, transform }: SvgProps & { d?: string; transform?: string }) => (
  <path d={d} fill={fill} stroke={stroke} transform={transform} />
);

export const Polyline = ({ points, fill, stroke }: SvgProps & { points?: string }) => (
  <polyline points={points} fill={fill} stroke={stroke} />
);

export const Circle = ({ cx, cy, r, fill, stroke }: React.ComponentProps<'circle'>) => (
  <circle cx={cx} cy={cy} r={r} fill={fill} stroke={stroke} />
);

export const SvgXml = ({ testID, width, height }: SvgProps) => <Svg testID={testID} width={width} height={height} />;

export default Svg;
