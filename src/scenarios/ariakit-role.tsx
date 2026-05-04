import * as React from 'react';
import { Role } from '@ariakit/react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  render?: React.ReactElement;
  ref?: React.Ref<HTMLButtonElement>;
}

export function Button({ ref, render, className, ...props }: ButtonProps) {
  return (
    <Role.button ref={ref} render={render} className={`btn ${className ?? ''}`} {...props} />
  );
}

const noop = () => {};

export const BenchApp: React.FC<{ tick: number; count: number }> = ({ tick, count }) => {
  return (
    <div>
      <div data-testid="tick">tick={tick}</div>
      {Array.from({ length: count }, (_, i) => (
        <Button key={i} onClick={noop}>stable-{i}</Button>
      ))}
      <Button data-tick={tick} onClick={noop}>dynamic</Button>
    </div>
  );
};
