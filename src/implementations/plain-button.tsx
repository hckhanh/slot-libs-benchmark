import * as React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: React.Ref<HTMLButtonElement>;
}

export function Button({ ref, className, ...props }: ButtonProps) {
  return <button ref={ref} className={`btn ${className ?? ''}`} {...props} />;
}
