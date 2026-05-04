import * as React from 'react';
import { useRender } from '@base-ui/react/use-render';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  render?: useRender.RenderProp;
  ref?: React.Ref<HTMLButtonElement>;
}

export function Button({ ref, render, className, ...props }: ButtonProps) {
  return useRender({
    render: render ?? <button />,
    ref,
    props: { className: `btn ${className ?? ''}`, ...props },
  });
}
