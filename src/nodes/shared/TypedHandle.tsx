import { Handle, Position } from '@xyflow/react';
import type { CSSProperties } from 'react';
import { TYPE_COLORS } from '../../engine/types';
import type { ValueType } from '../../engine/types';

type TypedHandleProps = {
  kind: 'source' | 'target';
  id: string;
  types: ValueType[];
  style?: CSSProperties;
};

/** A color-coded connection handle; multi-type handles get a gradient. */
export function TypedHandle({ kind, id, types, style }: TypedHandleProps) {
  const colors = types.map((t) => TYPE_COLORS[t]);
  const background =
    colors.length === 1 ? colors[0] : `linear-gradient(135deg, ${colors.join(', ')})`;
  return (
    <Handle
      type={kind}
      id={id}
      position={kind === 'source' ? Position.Right : Position.Left}
      title={types.join(' | ')}
      style={{ background, ...style }}
    />
  );
}
