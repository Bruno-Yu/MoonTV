import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';

interface EmptyStateProps {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: { label: string; href: string };
  icon?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  eyebrow = 'No results',
  title,
  description,
  action,
  icon,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      data-testid='empty-state'
      className={`border border-dashed border-cinema-line px-6 py-20 text-center ${className}`}
    >
      {icon && (
        <div className='mb-4 flex justify-center text-cinema-accent'>
          {icon}
        </div>
      )}
      <p className='font-mono text-[10px] uppercase tracking-[0.24em] text-cinema-accent'>
        {eyebrow}
      </p>
      <h2 className='mt-2 font-display text-4xl font-bold text-cinema-text'>
        {title}
      </h2>
      {description && (
        <p className='mx-auto mt-3 max-w-xl text-sm leading-7 text-cinema-muted'>
          {description}
        </p>
      )}
      {action && (
        <Link
          href={action.href}
          className='mt-6 inline-flex bg-cinema-accent px-5 py-3 font-mono text-xs font-bold uppercase tracking-widest text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white'
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}

export function LoadingPanel({ label }: { label: string }) {
  return (
    <div
      role='status'
      className='flex min-h-64 flex-col items-center justify-center border border-cinema-line bg-cinema-surface'
    >
      <LoaderCircle className='h-8 w-8 animate-spin text-cinema-accent' />
      <p className='mt-5 font-mono text-xs uppercase tracking-widest text-cinema-muted'>
        {label}
      </p>
    </div>
  );
}
