'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, ArrowLeft, RefreshCcw } from 'lucide-react';

function AuthErrorContent() {
  const searchParams = useSearchParams();
  const error = searchParams.get('error');
  const errorDescription = searchParams.get('error_description');

  let title = 'Authentication Error';
  let message = errorDescription || 'An unexpected error occurred during authentication. Please try again.';

  if (error === 'access_denied') {
    title = 'Access Denied';
    message = 'You do not have permission to access this resource.';
  } else if (error === 'server_error') {
    title = 'Server Error';
    message = 'There was a problem on our end. Please try again later.';
  } else if (errorDescription?.includes('expired') || errorDescription?.includes('invalid token')) {
    title = 'Link Expired';
    message = 'The link you followed has expired or is invalid. Please request a new one.';
  }

  return (
    <div className="w-full max-w-md p-8 glass-card rounded-2xl border border-border shadow-2xl relative overflow-hidden">
      {/* Decorative gradient blur inside card */}
      <div className="absolute top-0 right-0 -mr-16 -mt-16 w-32 h-32 bg-accent rounded-full blur-[80px] opacity-20 pointer-events-none" />
      
      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="w-16 h-16 bg-danger/10 rounded-full flex items-center justify-center mb-6 border border-danger/20 ">
          <AlertCircle className="w-8 h-8 text-danger-ink" />
        </div>
        
        <h1 className="text-2xl font-bold text-fg mb-2 font-heading tracking-tight">
          {title}
        </h1>
        
        <p className="text-fg-soft mb-8 leading-relaxed">
          {message}
        </p>

        <div className="flex flex-col w-full gap-4">
          <Link
            href="/login"
            className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-xl font-medium transition-all duration-300 bg-surface hover:bg-surface-3 text-fg border border-border hover:border-border-strong"
          >
            <RefreshCcw className="w-4 h-4" />
            Try Again
          </Link>
          
          <Link
            href="/login"
            className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-xl font-medium transition-all duration-300 bg-transparent hover:bg-surface-2 text-fg-soft hover:text-fg"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Login
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function AuthErrorPage() {
  return (
    <div className="min-h-screen bg-bg flex items-center justify-center p-4 relative overflow-hidden font-sans">
      {/* Background gradients matching auth pages */}
      <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-primary rounded-full blur-[120px] opacity-20 pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-primary rounded-full blur-[120px] opacity-20 pointer-events-none" />
      
      <Suspense fallback={
        <div className="w-full max-w-md p-8 glass-card rounded-2xl border border-border flex flex-col items-center justify-center h-64 gap-4">
          <div className="w-8 h-8 border-t-2 border-primary rounded-full animate-spin"></div>
          <p className="text-muted text-sm">Loading...</p>
        </div>
      }>
        <AuthErrorContent />
      </Suspense>
    </div>
  );
}
