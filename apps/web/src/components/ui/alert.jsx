import { forwardRef } from 'react';

import { cn } from '@/lib/utils.js';

export const Alert = forwardRef(
  /**
   * Message d'état d'un formulaire (erreur serveur, confirmation).
   * @param {{ variant?: 'error' | 'success' | 'info', className?: string, children: React.ReactNode, tabIndex?: number }} props
   * @param {React.Ref<HTMLDivElement>} ref
   */
  function Alert({ variant = 'error', className, children, tabIndex }, ref) {
    const variants = {
      error: 'border-danger/40 bg-[#faeded] text-danger-ink',
      success: 'border-success/40 bg-[#ecf5f0] text-success-ink',
      info: 'border-info/40 bg-[#edf4fb] text-info-ink',
    };
    return (
      <div
        ref={ref}
        role={variant === 'error' ? 'alert' : 'status'}
        tabIndex={tabIndex}
        className={cn(
          'rounded-lg border px-4 py-3 font-sans text-sm',
          variants[variant],
          className
        )}
      >
        {children}
      </div>
    );
  }
);
