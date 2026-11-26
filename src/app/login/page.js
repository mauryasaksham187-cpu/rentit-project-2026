'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Mail,
  Lock,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  Sparkles,
  Loader2,
  Info,
} from 'lucide-react';
import Input from '@/components/ui/Input';
import { createClient } from '@/lib/supabase/client';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [status, setStatus] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const [isForgotSubmitting, setIsForgotSubmitting] = useState(false);

  // Check URL query parameters for callback or redirection notices
  useEffect(() => {
    const errorParam = searchParams.get('error');
    const errorDescription = searchParams.get('error_description');
    const messageParam = searchParams.get('message');
    const emailParam = searchParams.get('email');

    // Pre-fill email if passed via query (e.g. from duplicate registration redirect)
    if (emailParam && !email) {
      setEmail(emailParam.trim().toLowerCase());
    }

    if (errorParam || errorDescription) {
      let displayMessage = errorDescription;
      if (!displayMessage) {
        if (errorParam === 'otp_expired') {
          displayMessage = 'This verification link has expired. Please sign in or request a new verification email.';
        } else if (errorParam === 'code_exchange_failed' || errorParam === 'token_verification_failed') {
          displayMessage = 'Verification failed or link expired. Please sign in or request a new confirmation email.';
        } else if (errorParam === 'missing_verification_parameters') {
          displayMessage = 'Invalid verification link. Please check your email or sign in directly.';
        } else {
          displayMessage = 'Authentication session expired or verification link invalid. Please sign in.';
        }
      }
      setStatus({
        type: 'error',
        message: displayMessage,
      });
    } else if (messageParam === 'password_reset_sent') {
      setStatus({
        type: 'info',
        message: 'Password reset link sent! Check your inbox for recovery instructions.',
      });
    } else if (messageParam === 'registration_success') {
      setStatus({
        type: 'success',
        message: 'Account registered! Please sign in with your credentials.',
      });
    } else if (messageParam === 'verified') {
      setStatus({
        type: 'success',
        message: 'Email confirmed successfully! You can now sign in.',
      });
    }
  }, [searchParams]);

  const validate = () => {
    let isValid = true;
    setEmailError('');
    setPasswordError('');

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email.trim()) {
      setEmailError('Please enter your email address.');
      isValid = false;
    } else if (!emailRegex.test(email.trim())) {
      setEmailError('Please enter a valid email format (e.g. name@example.com).');
      isValid = false;
    }

    if (!password) {
      setPasswordError('Please enter your password.');
      isValid = false;
    } else if (password.length < 6) {
      setPasswordError('Password must be at least 6 characters.');
      isValid = false;
    }

    return isValid;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setIsSubmitting(true);
    setStatus(null);

    try {
      const supabase = createClient();
      const normalizedEmail = email.trim().toLowerCase();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });

      if (error) {
        setIsSubmitting(false);
        setStatus({
          type: 'error',
          message: error.message || 'Invalid email or password. Please try again.',
        });
        return;
      }

      setStatus({
        type: 'success',
        message: 'Signed in successfully! Redirecting...',
      });

      const redirectTo = searchParams.get('redirect') || '/products';
      setTimeout(() => {
        router.push(redirectTo);
        router.refresh();
      }, 600);
    } catch (err) {
      setIsSubmitting(false);
      setStatus({
        type: 'error',
        message: 'Connection to authentication service failed. Please check your network and try again.',
      });
    }
  };

  const handleQuickDemo = (type) => {
    setEmailError('');
    setPasswordError('');
    if (type === 'renter') {
      setEmail('rohit.student@rentit.in');
      setPassword('RentIt#2026');
    } else {
      setEmail('ananya.host@rentit.in');
      setPassword('Superhost#2026');
    }
    setStatus({
      type: 'info',
      message: `Demo credentials filled for ${type === 'renter' ? 'Student Renter' : 'Verified Superhost'}. Click "Sign In" below.`,
    });
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    if (!forgotEmail.trim()) return;

    setIsForgotSubmitting(true);
    try {
      const supabase = createClient();
      const normalizedForgotEmail = forgotEmail.trim().toLowerCase();
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedForgotEmail, {
        redirectTo: `${window.location.origin}/auth/callback?next=/account`,
      });

      if (error) {
        setStatus({
          type: 'error',
          message: error.message || 'Unable to send reset email. Please verify the address.',
        });
      } else {
        setForgotSent(true);
        setTimeout(() => {
          setShowForgotModal(false);
          setForgotSent(false);
          setStatus({
            type: 'info',
            message: `Password reset link sent to ${forgotEmail}. Check your inbox!`,
          });
        }, 1500);
      }
    } catch (err) {
      setStatus({
        type: 'error',
        message: 'Password reset request failed. Please try again later.',
      });
    } finally {
      setIsForgotSubmitting(false);
    }
  };

  return (
    <div className="min-h-[90vh] bg-[#FDF9F6] flex items-center justify-center p-4 sm:p-6 lg:p-10">
      <div className="w-full max-w-5xl overflow-hidden rounded-3xl border border-[#F4DDD0] bg-white shadow-xl grid grid-cols-1 lg:grid-cols-12">
        {/* ── Left Column: Clean Refined Form (7 cols on lg) ── */}
        <div className="p-8 sm:p-12 lg:col-span-7 flex flex-col justify-between">
          <div>
            {/* Brand Header */}
            <div className="flex items-center justify-between">
              <Link href="/" className="inline-flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E07A5F] text-white">
                  <span className="font-extrabold text-sm">R</span>
                </div>
                <span className="text-xl font-bold tracking-tight text-[#231C18]">
                  Rent<span className="text-[#E07A5F]">It</span>
                </span>
              </Link>

              <Link
                href="/"
                className="text-xs font-semibold text-[#5C4D44] hover:text-[#231C18] transition-colors"
              >
                ← Back to Home
              </Link>
            </div>

            {/* Form Headline */}
            <div className="mt-8">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF2EC] px-3 py-1 text-[11px] font-bold text-[#A44C34] border border-[#F4DDD0]">
                <Sparkles className="h-3 w-3 text-[#E07A5F]" />
                Gurugram Marketplace Login
              </div>
              <h1 className="mt-2 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#231C18]">
                Welcome Back
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm text-[#5C4D44] font-normal">
                Sign in to manage your active rentals, reservations, and host earnings.
              </p>
            </div>

            {/* Quick Demo Credentials Pill Bar for Easy Testing */}
            <div className="mt-5 rounded-2xl bg-[#FAF2EC] p-3 border border-[#F4DDD0]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#A44C34] flex items-center gap-1">
                  <Info className="h-3.5 w-3.5 text-[#E07A5F]" />
                  Instant Testing Accounts:
                </span>
                <span className="text-[10px] text-[#7E6C61]">Frontend Demo</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleQuickDemo('renter')}
                  className="rounded-xl bg-white border border-[#F4DDD0] py-1.5 px-3 text-xs font-semibold text-[#231C18] hover:border-[#E07A5F] hover:bg-[#FAF9F6] transition-all cursor-pointer shadow-2xs text-left truncate"
                >
                  ⚡ Student Renter
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickDemo('host')}
                  className="rounded-xl bg-white border border-[#F4DDD0] py-1.5 px-3 text-xs font-semibold text-[#231C18] hover:border-[#E07A5F] hover:bg-[#FAF9F6] transition-all cursor-pointer shadow-2xs text-left truncate"
                >
                  ⭐ Verified Host
                </button>
              </div>
            </div>

            {/* Email Form */}
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <Input
                label="Email Address"
                type="email"
                id="login-email"
                name="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailError) setEmailError('');
                }}
                error={emailError}
                placeholder="name@example.com"
                icon={Mail}
                autoComplete="email"
                required
              />

              <div>
                <div className="relative">
                  <Input
                    label="Password"
                    type={showPassword ? 'text' : 'password'}
                    id="login-password"
                    name="password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (passwordError) setPasswordError('');
                    }}
                    error={passwordError}
                    placeholder="Enter your password"
                    icon={Lock}
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3.5 top-8.5 text-[#8A776D] hover:text-[#231C18] p-1 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <label className="flex items-center gap-2 text-[#5C4D44] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded accent-[#E07A5F] cursor-pointer"
                  />
                  <span>Remember me</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowForgotModal(true)}
                  className="font-bold text-[#E07A5F] hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>

              {status && (
                <div
                  className={`rounded-2xl p-3 text-center text-xs font-semibold border ${
                    status.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : status.type === 'error'
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : 'bg-[#FAF2EC] text-[#A44C34] border-[#F4DDD0]'
                  }`}
                >
                  {status.message}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full mt-2 rounded-full bg-[#E07A5F] py-3.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-[#CC684E] active:scale-[0.98] transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Signing In...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          </div>

          <p className="mt-8 text-center text-xs text-[#5C4D44] font-medium">
            Don&apos;t have a RentIt account?{' '}
            <Link href="/register" className="font-bold text-[#E07A5F] hover:underline">
              Create an account
            </Link>
          </p>
        </div>

        {/* ── Right Column: Editorial Visual (5 cols on lg) ── */}
        <div className="hidden lg:relative lg:col-span-5 lg:flex flex-col justify-between bg-linear-to-br from-[#963E27] via-[#A44C34] to-[#7D2D1B] p-10 text-white overflow-hidden">
          {/* Subtle Ambient Glow */}
          <div className="pointer-events-none absolute -top-20 -right-20 h-64 w-64 rounded-full bg-[#F8DFD2]/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-20 h-64 w-64 rounded-full bg-[#E07A5F]/30 blur-3xl" />

          {/* Background image with overlay */}
          <div className="absolute inset-0 z-0 opacity-20">
            <Image
              src="https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1200&q=80"
              alt="Creative Gear"
              fill
              className="object-cover"
            />
          </div>

          <div className="relative z-10">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-[#F8DFD2] backdrop-blur-md">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Gurugram Community</span>
            </div>

            <h2 className="mt-6 text-2xl font-extrabold leading-tight text-white">
              &ldquo;RentIt made it possible for our production team to access ₹12L worth of camera gear on demand in Sector 29.&rdquo;
            </h2>

            <div className="mt-4 flex items-center gap-3">
              <div className="h-10 w-10 rounded-full overflow-hidden border border-white/40 relative">
                <Image
                  src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80"
                  alt="Ananya"
                  fill
                  className="object-cover"
                />
              </div>
              <div>
                <p className="text-xs font-bold text-white">Ananya Gupta</p>
                <p className="text-[11px] text-stone-200">Commercial Filmmaker & Verified Host</p>
              </div>
            </div>
          </div>

          {/* Bottom Security Highlights */}
          <div className="relative z-10 border-t border-white/15 pt-6 space-y-2.5 text-xs text-stone-200">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#F8DFD2] shrink-0" />
              <span>100% Verified Identities</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#F8DFD2] shrink-0" />
              <span>Digital Rental Contracts & Handover Receipts</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#F8DFD2] shrink-0" />
              <span>₹50,000 TrustShield Damage Protection</span>
            </div>
          </div>
        </div>
      </div>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-stone-900/50 backdrop-blur-xs"
            onClick={() => setShowForgotModal(false)}
          />
          <div className="relative w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl border border-[#F4DDD0] z-10 text-center animate-fade-in">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] mb-3">
              <Lock className="h-6 w-6" />
            </div>
            <h3 className="text-lg font-bold text-[#231C18]">Reset Password</h3>
            <p className="mt-1 text-xs text-[#5C4D44]">
              Enter your verified email to receive instant recovery instructions.
            </p>

            {forgotSent ? (
              <div className="mt-4 rounded-2xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800 border border-emerald-200">
                Recovery instructions sent!
              </div>
            ) : (
              <form onSubmit={handleForgotSubmit} className="mt-4 space-y-3">
                <Input
                  type="email"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="Enter your account email"
                  required
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="flex-1 rounded-full border border-stone-200 py-2.5 text-xs font-semibold text-stone-600 hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isForgotSubmitting}
                    className="flex-1 rounded-full bg-[#E07A5F] py-2.5 text-xs font-bold text-white hover:bg-[#CC684E] disabled:opacity-60 flex items-center justify-center gap-1.5"
                  >
                    {isForgotSubmitting && <Loader2 className="h-3 w-3 animate-spin" />}
                    <span>Send Link</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[90vh] flex items-center justify-center bg-[#FDF9F6]">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#E07A5F] border-t-transparent" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
