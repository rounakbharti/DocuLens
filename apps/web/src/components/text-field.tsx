import type { ComponentProps, ReactNode } from 'react';

interface TextFieldProps extends Omit<ComponentProps<'input'>, 'id'> {
  name: string;
  label: string;
  hint?: string;
  error?: string;
  /** Shown inside the right edge of the input. */
  action?: ReactNode;
}

export function TextField({ name, label, hint, error, action, ...input }: TextFieldProps) {
  const messageId = `${name}-message`;
  const message = error ?? hint;

  return (
    <div>
      <label htmlFor={name} className="text-sm font-medium">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          {...input}
          id={name}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? messageId : undefined}
          className={`block w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 focus:border-stone-900 focus:outline-1 focus:outline-stone-900 aria-invalid:border-red-600 aria-invalid:focus:outline-red-600 ${action ? 'pr-16' : ''}`}
        />
        {action}
      </div>
      {message && (
        <p id={messageId} className={`mt-1.5 text-sm ${error ? 'text-red-700' : 'text-stone-500'}`}>
          {message}
        </p>
      )}
    </div>
  );
}
