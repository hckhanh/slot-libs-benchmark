/**
 * custom-slot — a slot library distilled from what won and lost in the bench:
 *
 *  - Hook-based (no extra reconciliation node like Radix's <Slot>).
 *  - Render-prop API (no React.Children walking).
 *  - Fast no-op path: when `render` is absent, we skip ALL slot logic.
 *  - Compiler-clean ref merging: a chained callback ref that never reads
 *    `ref.current` during render — passes babel-plugin-react-compiler.
 *  - Minimal core: no state→data-attribute mapping, no wrapElement, no
 *    Slottable. Compose those as separate hooks if needed.
 *
 * Total surface: one hook (`useSlot`) and one merge helper. Self-contained.
 */
import * as React from 'react';

type AnyProps = Record<string, unknown>;

interface UseSlotParams<E extends Element> {
  /** A React element to render in place of the default tag. */
  render?: React.ReactElement<AnyProps>;
  /** External ref forwarded to the rendered element. */
  ref?: React.Ref<E>;
  /** Props supplied by the slot's owner — merged into `render.props`. */
  props: AnyProps;
  /** Element type used when `render` is absent. */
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
      key.charCodeAt(0) === 111 /* 'o' */ &&
      key.charCodeAt(1) === 110 /* 'n' */ &&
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
  // Fast path — when not slotting, skip every byte of merge logic.
  if (!render) {
    return React.createElement(defaultTag as string, { ...props, ref });
  }
  const childProps = render.props as AnyProps;
  const childRef = (childProps as { ref?: React.Ref<E> }).ref;
  const merged = mergeSlotProps(props, childProps);
  merged.ref = chainRefs(ref, childRef);
  return React.cloneElement(render, merged);
}

// --- Button surface (matches the other benchmark implementations) -----------

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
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
