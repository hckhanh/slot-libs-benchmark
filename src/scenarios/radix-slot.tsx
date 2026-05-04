import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  asChild?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}

export function Button({ ref, asChild = false, className, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : 'button';
  return <Comp ref={ref} className={`btn ${className ?? ''}`} {...props} />;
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
