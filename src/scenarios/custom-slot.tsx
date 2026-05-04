import * as React from 'react';

type AnyProps = Record<string, unknown>;

interface UseSlotParams<E extends Element> {
  render?: React.ReactElement<AnyProps>;
  ref?: React.Ref<E>;
  props: AnyProps;
  defaultTag?: keyof React.JSX.IntrinsicElements;
}

function chainRefs<E>(
  a: React.Ref<E> | undefined,
  b: React.Ref<E> | undefined,
): React.Ref<E> | undefined {
  if (!a) return b;
  if (!b) return a;
  return (value: E | null) => {
    if (typeof a === 'function') a(value);
    else (a as { current: E | null }).current = value;
    if (typeof b === 'function') b(value);
    else (b as { current: E | null }).current = value;
  };
}

function mergeSlotProps(slot: AnyProps, child: AnyProps): AnyProps {
  const out: AnyProps = { ...slot, ...child };
  for (const key in slot) {
    const sv = slot[key];
    const cv = child[key];
    if (sv == null || cv == null) continue;
    if (key === 'className') {
      out[key] = `${sv as string} ${cv as string}`;
    } else if (key === 'style') {
      out[key] = { ...(sv as object), ...(cv as object) };
    } else if (
      key.charCodeAt(0) === 111 &&
      key.charCodeAt(1) === 110 &&
      typeof sv === 'function' &&
      typeof cv === 'function'
    ) {
      const fc = cv as (...args: unknown[]) => void;
      const fs = sv as (...args: unknown[]) => void;
      out[key] = (...args: unknown[]) => {
        fc(...args);
        fs(...args);
      };
    }
  }
  return out;
}

export function useSlot<E extends Element>({
  render,
  ref,
  props,
  defaultTag = 'div' as keyof React.JSX.IntrinsicElements,
}: UseSlotParams<E>): React.ReactElement {
  if (!render) {
    return React.createElement(defaultTag as string, { ...props, ref });
  }
  const childProps = render.props as AnyProps;
  const childRef = (childProps as { ref?: React.Ref<E> }).ref;
  const merged = mergeSlotProps(props, childProps);
  merged.ref = chainRefs(ref, childRef);
  return React.cloneElement(render, merged);
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  render?: React.ReactElement;
  ref?: React.Ref<HTMLButtonElement>;
}

export function Button({ ref, render, className, ...props }: ButtonProps) {
  return useSlot<HTMLButtonElement>({
    render,
    ref,
    props: { className: `btn ${className ?? ''}`, ...props },
    defaultTag: 'button',
  });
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
