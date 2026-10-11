'use client';

import { useMemo } from 'react';
import { cn } from '@/lib/utils/cn';

interface PasswordStrengthProps {
  password: string;
  className?: string;
}

function getPasswordStrength(password: string): {
  score: number;
  label: string;
  color: string;
} {
  let score = 0;

  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^a-zA-Z0-9]/.test(password)) score++;

  if (score <= 1) return { score, label: 'Weak', color: 'var(--danger-ink)' };
  if (score <= 2) return { score, label: 'Fair', color: 'var(--warning-ink)' };
  if (score <= 3) return { score, label: 'Good', color: 'var(--info-ink)' };
  if (score <= 4) return { score, label: 'Strong', color: 'var(--success-ink)' };
  return { score, label: 'Very Strong', color: 'var(--primary-ink)' };
}

export default function PasswordStrength({ password, className }: PasswordStrengthProps) {
  const strength = useMemo(() => getPasswordStrength(password), [password]);

  if (!password) return null;

  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((level) => (
          <div
            key={level}
            className="h-1 flex-1 rounded-full transition-all duration-300"
            style={{
              backgroundColor:
                level <= strength.score
                  ? strength.color
                  : 'var(--surface-3)',
            }}
          />
        ))}
      </div>
      <p
        className="text-xs font-medium transition-colors duration-300"
        style={{ color: strength.color }}
      >
        {strength.label}
      </p>
    </div>
  );
}
