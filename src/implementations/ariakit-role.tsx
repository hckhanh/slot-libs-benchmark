import * as React from 'react';
import { Role } from '@ariakit/react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  render?: React.ReactElement;
  ref?: React.Ref<HTMLButtonElement>;
}

export function Button({ ref, render, className, ...props }: ButtonProps) {
  return (
    <Role.button
      ref={ref}
      render={render}
      className={`btn ${className ?? ''}`}
      {...props}
    />
  );
}
