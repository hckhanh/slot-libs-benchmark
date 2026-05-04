import * as React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  asChild?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}

function mergeRefs<T>(...refs: Array<React.Ref<T> | undefined>): React.RefCallback<T> {
  return (value) => {
    for (const ref of refs) {
      if (typeof ref === 'function') ref(value);
      else if (ref) (ref as React.MutableRefObject<T | null>).current = value;
    }
  };
}

function mergeProps<T extends Record<string, unknown>>(slot: T, child: T): T {
  const out: Record<string, unknown> = { ...slot, ...child };
  for (const key of Object.keys(child)) {
    const slotVal = slot[key];
    const childVal = child[key];
    if (key.startsWith('on') && typeof slotVal === 'function' && typeof childVal === 'function') {
      out[key] = (...args: unknown[]) => {
        (childVal as (...a: unknown[]) => void)(...args);
        (slotVal as (...a: unknown[]) => void)(...args);
      };
    } else if (key === 'style') {
      out[key] = { ...(slotVal as object), ...(childVal as object) };
    } else if (key === 'className') {
      out[key] = [slotVal, childVal].filter(Boolean).join(' ');
    }
  }
  return out as T;
}

export function Button({ ref, asChild = false, className, children, ...props }: ButtonProps) {
  const merged = { className: `btn ${className ?? ''}`, ...props };
  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<Record<string, unknown>>;
    const childRef = (child as unknown as { ref?: React.Ref<HTMLButtonElement> }).ref;
    return React.cloneElement(child, {
      ...mergeProps(merged, child.props),
      ref: childRef ? mergeRefs(ref, childRef) : ref,
    } as Record<string, unknown>);
  }
  return <button ref={ref} {...merged}>{children}</button>;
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
