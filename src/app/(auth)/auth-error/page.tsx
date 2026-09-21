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
    <div className="w-full max-w-md p-8 glass-card rounded-2xl border border-white/10 shadow-2xl relative overflow-hidden">
      {/* Decorative gradient blur inside card */}
      <div className="absolute top-0 right-0 -mr-16 -mt-16 w-32 h-32 bg-[#FF6B6B] rounded-full blur-[80px] opacity-20 pointer-events-none" />
      
      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="w-16 h-16 bg-red-500/10 rounded-full flex items-center justify-center mb-6 border border-red-500/20 shadow-[0_0_15px_rgba(239,68,68,0.2)]">
          <AlertCircle className="w-8 h-8 text-red-400" />
        </div>
        
        <h1 className="text-2xl font-bold text-white mb-2 font-heading tracking-tight">
          {title}
        </h1>
        
        <p className="text-slate-300 mb-8 leading-relaxed">
          {message}
        </p>

        <div className="flex flex-col w-full gap-4">
          <Link
            href="/login"
            className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-xl font-medium transition-all duration-300 bg-white/5 hover:bg-white/10 text-white border border-white/10 hover:border-white/20"
          >
            <RefreshCcw className="w-4 h-4" />
            Try Again
          </Link>
          
          <Link
            href="/login"
            className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-xl font-medium transition-all duration-300 bg-transparent hover:bg-white/5 text-slate-300 hover:text-white"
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
    <div className="min-h-screen bg-[#0A0A1A] flex items-center justify-center p-4 relative overflow-hidden font-sans">
      {/* Background gradients matching auth pages */}
      <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-[#6C63FF] rounded-full blur-[120px] opacity-20 pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-[#00D4FF] rounded-full blur-[120px] opacity-20 pointer-events-none" />
      
      <Suspense fallback={
        <div className="w-full max-w-md p-8 glass-card rounded-2xl border border-white/10 flex flex-col items-center justify-center h-64 gap-4">
          <div className="w-8 h-8 border-t-2 border-primary rounded-full animate-spin"></div>
          <p className="text-slate-400 text-sm">Loading...</p>
        </div>
      }>
        <AuthErrorContent />
      </Suspense>
    </div>
  );
}
