import * as React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: React.Ref<HTMLButtonElement>;
}

export function Button({ ref, className, ...props }: ButtonProps) {
  return <button ref={ref} className={`btn ${className ?? ''}`} {...props} />;
}

const noop = () => {};

// `tick` changes every render. The N "stable" buttons receive props that don't depend on tick,
// so a smart memoizer (React Compiler) should skip re-rendering them entirely. Only the dynamic
// indicator and one tick-bound button should actually re-render.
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
